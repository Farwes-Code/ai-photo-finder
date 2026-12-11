import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import sharp from 'sharp';
import type {
  PaginatedPeopleResponse,
  PersonDto,
  PersonPhotoIdsResponse,
  PersonPhotosResponse,
  PhotoDto,
  UserDto,
} from '@ai-photo-finder/shared';
import { EventsService } from '../events/events.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

export type PeopleSort = 'faces' | 'photos' | 'name' | 'newest';

export const MAX_PERSON_PHOTO_IDS = 10_000;

interface PersonRow {
  id: string;
  event_id: string;
  display_name: string;
  representative_face_id: string | null;
  created_at: Date;
  face_count: number;
  photo_count: number;
}

interface BoundingBoxJson {
  x: number;
  y: number;
  width: number;
  height: number;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/**
 * Read-side logic for the people gallery, person-filtered photos and face crops.
 * Embeddings are never selected here, so they cannot appear in any response.
 */
@Injectable()
export class PeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsService: EventsService,
    private readonly storage: StorageService,
  ) {}

  async listEventPeople(
    eventId: string,
    user: UserDto,
    query: { page: number; limit: number; search?: string; sort?: PeopleSort },
  ): Promise<PaginatedPeopleResponse> {
    await this.eventsService.findOne(eventId, user);
    const { page, limit } = this.normalizePaging(query.page, query.limit);
    const search = query.search?.trim();
    const searchFilter = search
      ? Prisma.sql`AND pe.display_name ILIKE ${`%${escapeLike(search)}%`}`
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<PersonRow[]>`
      SELECT pe.id, pe.event_id, pe.display_name, pe.representative_face_id, pe.created_at,
             COUNT(f.id)::int AS face_count,
             COUNT(DISTINCT f.photo_id)::int AS photo_count
      FROM people pe
      LEFT JOIN detected_faces f ON f.person_id = pe.id
      WHERE pe.event_id = ${eventId}::uuid ${searchFilter}
      GROUP BY pe.id
      ORDER BY ${this.orderBy(query.sort)}
      LIMIT ${limit} OFFSET ${(page - 1) * limit}`;

    const [{ total }] = await this.prisma.$queryRaw<{ total: number }[]>`
      SELECT COUNT(*)::int AS total
      FROM people pe
      WHERE pe.event_id = ${eventId}::uuid ${searchFilter}`;

    return {
      items: rows.map((row) => this.toPersonDto(row)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getPerson(personId: string, user: UserDto): Promise<PersonDto> {
    const row = await this.loadPersonRow(personId);
    await this.eventsService.findOne(row.event_id, user);
    return this.toPersonDto(row);
  }

  async listPersonPhotos(
    personId: string,
    user: UserDto,
    query: { page: number; limit: number; sort?: string; order?: string },
  ): Promise<PersonPhotosResponse> {
    const person = await this.requirePerson(personId, user);
    const { page, limit } = this.normalizePaging(query.page, query.limit);
    const direction: Prisma.SortOrder = query.order === 'asc' ? 'asc' : 'desc';
    const orderBy: Prisma.PhotoOrderByWithRelationInput =
      query.sort === 'fileName' ? { fileName: direction } : { createdAt: direction };

    const where: Prisma.PhotoWhereInput = {
      eventId: person.eventId,
      faces: { some: { personId } },
    };

    const [photos, total] = await Promise.all([
      this.prisma.photo.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: { _count: { select: { faces: true } } },
      }),
      this.prisma.photo.count({ where }),
    ]);

    return {
      personId,
      items: photos.map((photo) => ({ ...this.toPhotoDto(photo), faceCount: photo._count.faces })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  /**
   * All photo ids that match a person, used for "Select all matching photos"
   * across pagination. Bounded so the response stays small.
   */
  async listPersonPhotoIds(personId: string, user: UserDto): Promise<PersonPhotoIdsResponse> {
    const person = await this.requirePerson(personId, user);
    const total = await this.prisma.photo.count({
      where: { eventId: person.eventId, faces: { some: { personId } } },
    });
    if (total > MAX_PERSON_PHOTO_IDS) {
      throw new BadRequestException(
        `This person appears in ${total} photos; the limit for select-all is ${MAX_PERSON_PHOTO_IDS}`,
      );
    }

    const photos = await this.prisma.photo.findMany({
      where: { eventId: person.eventId, faces: { some: { personId } } },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
    });
    return { personId, total, photoIds: photos.map((p) => p.id) };
  }

  /**
   * Square face thumbnail cropped from the original photo. Generated on demand from
   * the real detection box, never from a placeholder image.
   */
  async getFaceCrop(faceId: string, user: UserDto): Promise<Buffer> {
    const face = await this.prisma.detectedFace.findUnique({
      where: { id: faceId },
      select: {
        boundingBox: true,
        photo: { select: { eventId: true, storageKey: true } },
      },
    });
    if (!face) throw new NotFoundException(`Face ${faceId} not found`);
    await this.eventsService.findOne(face.photo.eventId, user);

    const box = face.boundingBox as unknown as BoundingBoxJson;
    const original = await this.storage.getObjectBuffer(face.photo.storageKey);
    // Apply EXIF orientation first so the box matches the detection coordinates.
    const upright = await sharp(original).rotate().toBuffer();
    const meta = await sharp(upright).metadata();
    const imgW = meta.width ?? 0;
    const imgH = meta.height ?? 0;

    const pad = Math.round(Math.max(box.width, box.height) * 0.3);
    const left = Math.max(0, box.x - pad);
    const top = Math.max(0, box.y - pad);
    const width = Math.max(1, Math.min(imgW - left, box.width + pad * 2));
    const height = Math.max(1, Math.min(imgH - top, box.height + pad * 2));

    return sharp(upright)
      .extract({ left, top, width, height })
      .resize(256, 256, { fit: 'cover' })
      .webp({ quality: 85 })
      .toBuffer();
  }

  // ----------------------------------------------------------------- helpers

  /**
   * Face ids of one person with their photo ids. Used by the UI to exclude a
   * photo from a person (PATCH /faces/:id/person with personId null).
   */
  async listPersonFaces(
    personId: string,
    user: UserDto,
  ): Promise<{ personId: string; faces: Array<{ faceId: string; photoId: string }> }> {
    await this.requirePerson(personId, user);
    const faces = await this.prisma.detectedFace.findMany({
      where: { personId },
      select: { id: true, photoId: true },
      orderBy: { detectionConfidence: 'desc' },
      take: 10_000,
    });
    return {
      personId,
      faces: faces.map((face) => ({ faceId: face.id, photoId: face.photoId })),
    };
  }

  private async requirePerson(personId: string, user: UserDto): Promise<{ eventId: string }> {
    const row = await this.loadPersonRow(personId);
    await this.eventsService.findOne(row.event_id, user);
    return { eventId: row.event_id };
  }

  private async loadPersonRow(personId: string): Promise<PersonRow> {
    const rows = await this.prisma.$queryRaw<PersonRow[]>`
      SELECT pe.id, pe.event_id, pe.display_name, pe.representative_face_id, pe.created_at,
             COUNT(f.id)::int AS face_count,
             COUNT(DISTINCT f.photo_id)::int AS photo_count
      FROM people pe
      LEFT JOIN detected_faces f ON f.person_id = pe.id
      WHERE pe.id = ${personId}::uuid
      GROUP BY pe.id`;
    if (rows.length === 0) {
      throw new NotFoundException(`Person ${personId} not found`);
    }
    return rows[0];
  }

  private orderBy(sort?: PeopleSort): Prisma.Sql {
    switch (sort) {
      case 'photos':
        return Prisma.sql`photo_count DESC, pe.display_name ASC`;
      case 'name':
        return Prisma.sql`pe.display_name ASC`;
      case 'newest':
        return Prisma.sql`pe.created_at DESC`;
      default:
        return Prisma.sql`face_count DESC, pe.display_name ASC`;
    }
  }

  private normalizePaging(page: number, limit: number): { page: number; limit: number } {
    return {
      page: Math.max(1, Math.floor(page) || 1),
      limit: Math.min(100, Math.max(1, Math.floor(limit) || 24)),
    };
  }

  private toPersonDto(row: PersonRow): PersonDto {
    return {
      id: row.id,
      eventId: row.event_id,
      displayName: row.display_name,
      representativeFaceId: row.representative_face_id,
      faceCount: row.face_count,
      photoCount: row.photo_count,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  private toPhotoDto(photo: {
    id: string;
    eventId: string;
    fileName: string;
    fileSize: bigint;
    width: number;
    height: number;
    processingStatus: string;
    createdAt: Date;
  }): PhotoDto {
    return {
      id: photo.id,
      eventId: photo.eventId,
      fileName: photo.fileName,
      fileSize: Number(photo.fileSize),
      width: photo.width,
      height: photo.height,
      processingStatus: photo.processingStatus as PhotoDto['processingStatus'],
      createdAt: photo.createdAt.toISOString(),
    };
  }
}

