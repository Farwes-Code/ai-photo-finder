import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import type { Readable } from 'node:stream';
import sharp from 'sharp';
import type {
  PaginatedPhotosResponse,
  PhotoDto,
  UploadPhotosResponse,
  UserDto,
} from '@ai-photo-finder/shared';
import { EventsService } from '../events/events.service';
import { MatchingService } from '../matching/matching.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per photo

@Injectable()
export class PhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly eventsService: EventsService,
    private readonly matchingService: MatchingService,
  ) {}

  async uploadPhotos(
    eventId: string,
    files: Express.Multer.File[],
    user: UserDto,
  ): Promise<UploadPhotosResponse> {
    if (!files || files.length === 0) {
      throw new BadRequestException('No photo files were provided');
    }

    // Verify event exists and user has access
    await this.eventsService.findOne(eventId, user);

    const uploaded: PhotoDto[] = [];
    const duplicates: string[] = [];
    const failed: { fileName: string; reason: string }[] = [];

    for (const file of files) {
      const ext = extname(file.originalname).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(file.mimetype)) {
        failed.push({
          fileName: file.originalname,
          reason: 'Unsupported file format. Allowed: JPG, JPEG, PNG, WEBP',
        });
        continue;
      }

      if (file.size > MAX_FILE_SIZE_BYTES) {
        failed.push({
          fileName: file.originalname,
          reason: 'File exceeds 25 MB limit',
        });
        continue;
      }

      try {
        const checksum = createHash('sha256').update(file.buffer).digest('hex');

        const existing = await this.prisma.photo.findUnique({
          where: { eventId_checksum: { eventId, checksum } },
          select: { id: true },
        });

        if (existing) {
          duplicates.push(file.originalname);
          continue;
        }

        const image = sharp(file.buffer).rotate();
        const metadata = await image.metadata();
        const width = metadata.width ?? 0;
        const height = metadata.height ?? 0;

        const thumbnailBuffer = await image
          .resize({ width: 480, withoutEnlargement: true })
          .webp({ quality: 80 })
          .toBuffer();

        const photoId = randomUUID();
        const storageKey = `events/${eventId}/originals/${photoId}${ext}`;
        const thumbnailKey = `events/${eventId}/thumbnails/${photoId}.webp`;

        await this.storage.putObject(storageKey, file.buffer, file.mimetype);
        await this.storage.putObject(thumbnailKey, thumbnailBuffer, 'image/webp');

        const created = await this.prisma.photo.create({
          data: {
            id: photoId,
            eventId,
            fileName: file.originalname.slice(0, 255),
            storageKey,
            thumbnailKey,
            checksum,
            fileSize: BigInt(file.size),
            width,
            height,
          },
        });

        uploaded.push(this.toDto(created));
      } catch (error) {
        failed.push({
          fileName: file.originalname,
          reason: error instanceof Error ? error.message : 'Failed to process image',
        });
      }
    }

    return { uploaded, duplicates, failed };
  }

  async listEventPhotos(
    eventId: string,
    user: UserDto,
    page = 1,
    limit = 24,
  ): Promise<PaginatedPhotosResponse> {
    await this.eventsService.findOne(eventId, user);

    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const skip = (safePage - 1) * safeLimit;

    const [items, total] = await Promise.all([
      this.prisma.photo.findMany({
        where: { eventId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: safeLimit,
      }),
      this.prisma.photo.count({ where: { eventId } }),
    ]);

    return {
      items: items.map((item) => this.toDto(item)),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    };
  }

  async getPhoto(photoId: string, user: UserDto): Promise<PhotoDto> {
    const photo = await this.prisma.photo.findUnique({ where: { id: photoId } });
    if (!photo) {
      throw new NotFoundException(`Photo ${photoId} not found`);
    }

    await this.eventsService.findOne(photo.eventId, user);
    return this.toDto(photo);
  }

  async getPhotoStream(
    photoId: string,
    kind: 'thumbnail' | 'original',
    user: UserDto,
  ): Promise<{ stream: Readable; contentType: string; fileName: string }> {
    const photo = await this.prisma.photo.findUnique({ where: { id: photoId } });
    if (!photo) {
      throw new NotFoundException(`Photo ${photoId} not found`);
    }

    await this.eventsService.findOne(photo.eventId, user);

    const key = kind === 'thumbnail' ? photo.thumbnailKey : photo.storageKey;
    const stream = await this.storage.getObjectStream(key);
    const contentType =
      kind === 'thumbnail' ? 'image/webp' : this.inferContentType(photo.fileName);

    return { stream, contentType, fileName: photo.fileName };
  }

  async deletePhoto(photoId: string, user: UserDto): Promise<{ message: string }> {
    const photo = await this.prisma.photo.findUnique({ where: { id: photoId } });
    if (!photo) {
      throw new NotFoundException(`Photo ${photoId} not found`);
    }

    await Promise.all([
      this.storage.deleteObject(photo.storageKey),
      this.storage.deleteObject(photo.thumbnailKey),
    ]);

    await this.prisma.photo.delete({ where: { id: photoId } });
    // Faces are removed by cascade; refresh person centroids and drop empty groups.
    await this.matchingService.refreshEventAggregates(photo.eventId);

    await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'PHOTO_DELETE',
        resource: 'photos',
        details: { photoId, eventId: photo.eventId, fileName: photo.fileName },
      },
    });

    return { message: 'Photo deleted successfully' };
  }

  private inferContentType(fileName: string): string {
    const ext = extname(fileName).toLowerCase();
    if (ext === '.png') return 'image/png';
    if (ext === '.webp') return 'image/webp';
    return 'image/jpeg';
  }

  private toDto(photo: {
    id: string;
    eventId: string;
    fileName: string;
    fileSize: bigint;
    width: number;
    height: number;
    processingStatus: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
    createdAt: Date;
  }): PhotoDto {
    return {
      id: photo.id,
      eventId: photo.eventId,
      fileName: photo.fileName,
      fileSize: Number(photo.fileSize),
      width: photo.width,
      height: photo.height,
      processingStatus: photo.processingStatus,
      createdAt: photo.createdAt.toISOString(),
    };
  }
}
