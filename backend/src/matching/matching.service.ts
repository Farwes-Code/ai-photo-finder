import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { UserDto } from '@ai-photo-finder/shared';
import type { AiFace } from '../processing/ai-client.service';
import { EventsService } from '../events/events.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ClusterPoint,
  ClusterSeed,
  ClusterThresholds,
  EMBEDDING_DIM,
  clusterFaces,
  normalizeVector,
  parseVector,
  validateThresholds,
} from './clustering';

type Tx = Prisma.TransactionClient;

export interface ClusteringSummary {
  eventId: string;
  facesConsidered: number;
  assigned: number;
  needsReview: number;
  newPersons: number;
  totalPersons: number;
}

const BATCH_SIZE = 500;

export function formatPersonName(index: number): string {
  return `Person ${String(index).padStart(3, '0')}`;
}

function toVectorLiteral(values: number[]): string {
  if (values.length !== EMBEDDING_DIM || values.some((v) => !Number.isFinite(v))) {
    throw new Error(`Embedding must contain ${EMBEDDING_DIM} finite values`);
  }
  return `[${values.join(',')}]`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Face storage, person grouping, and manual corrections (merge / split / assign).
 */
@Injectable()
export class MatchingService {
  private readonly logger = new Logger(MatchingService.name);
  readonly thresholds: ClusterThresholds;

  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsService: EventsService,
    config: ConfigService,
  ) {
    this.thresholds = {
      autoMaxDistance: Number(config.get('MATCH_AUTO_MAX_DISTANCE', '0.45')),
      reviewMaxDistance: Number(config.get('MATCH_REVIEW_MAX_DISTANCE', '0.60')),
    };
    validateThresholds(this.thresholds);
  }

  // -------------------------------------------------------- detection storage

  /**
   * Replace all faces of a photo with the latest detection output. Idempotent:
   * re-running detection for the same photo never duplicates faces.
   */
  async replaceFacesForPhoto(photoId: string, faces: AiFace[]): Promise<number> {
    await this.prisma.$transaction(
      async (tx) => {
        await tx.detectedFace.deleteMany({ where: { photoId } });
        if (faces.length === 0) return;

        for (const batch of chunk(faces, BATCH_SIZE)) {
          const rows = batch.map(
            (face) => Prisma.sql`(
              uuid_generate_v4(),
              ${photoId}::uuid,
              ${JSON.stringify(face.bbox)}::jsonb,
              ${toVectorLiteral(face.embedding)}::vector,
              ${face.confidence}::float8,
              now()
            )`,
          );
          await tx.$executeRaw`
            INSERT INTO detected_faces (id, photo_id, bounding_box, embedding, detection_confidence, created_at)
            VALUES ${Prisma.join(rows)}`;
        }
      },
      { timeout: 60_000 },
    );
    return faces.length;
  }

  // ---------------------------------------------------------------- clustering

  /**
   * Re-group all faces of an event. Manual decisions are preserved; automatic
   * groups are rebuilt. Serialised per event with a transaction-scoped advisory lock.
   */
  async clusterEvent(eventId: string): Promise<ClusteringSummary> {
    const summary = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${eventId}::text, 0))`;

        type FaceRow = {
          id: string;
          person_id: string | null;
          assignment_source: string | null;
          detection_confidence: number;
          embedding: string;
        };
        const rows = await tx.$queryRaw<FaceRow[]>`
          SELECT f.id, f.person_id, f.assignment_source, f.detection_confidence,
                 f.embedding::text AS embedding
          FROM detected_faces f
          JOIN photos p ON p.id = f.photo_id
          WHERE p.event_id = ${eventId}::uuid`;

        const seedMap = new Map<string, { sum: Float32Array; count: number }>();
        const points: ClusterPoint[] = [];
        for (const row of rows) {
          const vector = normalizeVector(parseVector(row.embedding));
          if (row.assignment_source === 'MANUAL') {
            // Manual decisions are fixed. A manual face without a person is an
            // explicit "not this person" marker and is excluded from clustering.
            if (row.person_id) {
              const seed = seedMap.get(row.person_id) ?? {
                sum: new Float32Array(EMBEDDING_DIM),
                count: 0,
              };
              for (let i = 0; i < EMBEDDING_DIM; i += 1) seed.sum[i] += vector[i];
              seed.count += 1;
              seedMap.set(row.person_id, seed);
            }
            continue;
          }
          points.push({ id: row.id, vector, confidence: row.detection_confidence });
        }

        const seeds: ClusterSeed[] = [...seedMap.entries()].map(([personId, seed]) => ({
          personId,
          sum: seed.sum,
          count: seed.count,
        }));

        // Reset automatic decisions and drop groups that no longer have members.
        await tx.$executeRaw`
          UPDATE detected_faces f
          SET person_id = NULL, assignment_source = NULL, match_distance = NULL
          FROM photos p
          WHERE p.id = f.photo_id AND p.event_id = ${eventId}::uuid AND f.assignment_source = 'AUTO'`;
        await tx.$executeRaw`
          DELETE FROM people pe
          WHERE pe.event_id = ${eventId}::uuid
            AND NOT EXISTS (SELECT 1 FROM detected_faces f WHERE f.person_id = pe.id)`;

        const outcome = clusterFaces(points, seeds, this.thresholds, () => randomUUID());

        const startIndex = await this.nextPersonIndex(tx, eventId);
        if (outcome.newPersonIds.length > 0) {
          await tx.person.createMany({
            data: outcome.newPersonIds.map((personId, index) => ({
              id: personId,
              eventId,
              displayName: formatPersonName(startIndex + index + 1),
            })),
          });
        }

        const autoAssignments = outcome.assignments.map((a) => ({
          faceId: a.faceId,
          personId: a.personId,
          distance: a.distance,
        }));
        for (const batch of chunk(autoAssignments, BATCH_SIZE)) {
          await tx.$executeRaw`
            UPDATE detected_faces AS f
            SET person_id = v.person_id, assignment_source = 'AUTO', match_distance = v.distance
            FROM (VALUES ${Prisma.join(
              batch.map(
                (a) => Prisma.sql`(${a.faceId}::uuid, ${a.personId}::uuid, ${a.distance}::float8)`,
              ),
            )}) AS v(face_id, person_id, distance)
            WHERE f.id = v.face_id`;
        }

        for (const batch of chunk(outcome.review, BATCH_SIZE)) {
          await tx.$executeRaw`
            UPDATE detected_faces AS f
            SET match_distance = v.distance
            FROM (VALUES ${Prisma.join(
              batch.map((r) => Prisma.sql`(${r.faceId}::uuid, ${r.distance}::float8)`),
            )}) AS v(face_id, distance)
            WHERE f.id = v.face_id`;
        }

        await this.refreshAggregates(tx, eventId);

        const totalPersons = await tx.person.count({ where: { eventId } });
        return {
          eventId,
          facesConsidered: points.length,
          assigned: autoAssignments.length - outcome.newPersonIds.length,
          needsReview: outcome.review.length,
          newPersons: outcome.newPersonIds.length,
          totalPersons,
        } satisfies ClusteringSummary;
      },
      { timeout: 300_000, maxWait: 10_000 },
    );

    this.logger.log(
      `Clustered event ${eventId}: ${summary.facesConsidered} faces, ${summary.totalPersons} persons, ${summary.needsReview} for review`,
    );
    return summary;
  }

  /** Recompute centroids, representatives and remove empty groups for an event. */
  async refreshEventAggregates(eventId: string): Promise<void> {
    await this.prisma.$transaction((tx) => this.refreshAggregates(tx, eventId));
  }

  // ------------------------------------------------------------ manual edits

  async assignFace(
    faceId: string,
    personId: string | null,
    user: UserDto,
  ): Promise<{ faceId: string; personId: string | null }> {
    const face = await this.prisma.detectedFace.findUnique({
      where: { id: faceId },
      select: { id: true, photo: { select: { eventId: true } } },
    });
    if (!face) throw new NotFoundException(`Face ${faceId} not found`);
    const eventId = face.photo.eventId;
    await this.eventsService.findOne(eventId, user);

    if (personId) {
      const person = await this.prisma.person.findUnique({ where: { id: personId } });
      if (!person || person.eventId !== eventId) {
        throw new BadRequestException('Target person does not belong to this event');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.detectedFace.update({
        where: { id: faceId },
        data: { personId, assignmentSource: 'MANUAL', matchDistance: null },
      });
      await this.refreshAggregates(tx, eventId);
    });

    await this.audit(user.id, 'FACE_ASSIGN', 'detected_faces', { faceId, personId, eventId });
    return { faceId, personId };
  }

  async mergePeople(
    sourcePersonId: string,
    targetPersonId: string,
    user: UserDto,
  ): Promise<{ targetPersonId: string; movedFaces: number }> {
    if (sourcePersonId === targetPersonId) {
      throw new BadRequestException('Source and target person must be different');
    }

    const [source, target] = await Promise.all([
      this.prisma.person.findUnique({ where: { id: sourcePersonId } }),
      this.prisma.person.findUnique({ where: { id: targetPersonId } }),
    ]);
    if (!source || !target) throw new NotFoundException('Person not found');
    if (source.eventId !== target.eventId) {
      throw new BadRequestException('Persons must belong to the same event');
    }
    await this.eventsService.findOne(source.eventId, user);

    const movedFaces = await this.prisma.$transaction(async (tx) => {
      const moved = await tx.detectedFace.updateMany({
        where: { personId: sourcePersonId },
        data: { personId: targetPersonId, assignmentSource: 'MANUAL', matchDistance: null },
      });
      await tx.person.delete({ where: { id: sourcePersonId } });
      await this.refreshAggregates(tx, source.eventId);
      return moved.count;
    });

    await this.audit(user.id, 'PEOPLE_MERGE', 'people', {
      sourcePersonId,
      targetPersonId,
      movedFaces,
      eventId: source.eventId,
    });
    return { targetPersonId, movedFaces };
  }

  async splitPerson(
    personId: string,
    faceIds: string[],
    displayName: string | undefined,
    user: UserDto,
  ): Promise<{ originalPersonId: string; newPersonId: string; movedFaces: number }> {
    const person = await this.prisma.person.findUnique({ where: { id: personId } });
    if (!person) throw new NotFoundException(`Person ${personId} not found`);
    await this.eventsService.findOne(person.eventId, user);

    const uniqueIds = [...new Set(faceIds)];
    const owned = await this.prisma.detectedFace.findMany({
      where: { id: { in: uniqueIds }, personId },
      select: { id: true },
    });
    if (owned.length !== uniqueIds.length) {
      throw new BadRequestException('Some faces do not belong to this person');
    }
    const total = await this.prisma.detectedFace.count({ where: { personId } });
    if (uniqueIds.length >= total) {
      throw new BadRequestException(
        'A split must leave at least one face in the original person. Use merge to combine persons.',
      );
    }

    const index = await this.nextPersonIndex(this.prisma, person.eventId);
    const newPersonId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await tx.person.create({
        data: {
          id: newPersonId,
          eventId: person.eventId,
          displayName: displayName?.trim() || formatPersonName(index + 1),
        },
      });
      await tx.detectedFace.updateMany({
        where: { id: { in: uniqueIds } },
        data: { personId: newPersonId, assignmentSource: 'MANUAL', matchDistance: null },
      });
      await this.refreshAggregates(tx, person.eventId);
    });

    await this.audit(user.id, 'PEOPLE_SPLIT', 'people', {
      originalPersonId: personId,
      newPersonId,
      movedFaces: uniqueIds.length,
      eventId: person.eventId,
    });
    return { originalPersonId: personId, newPersonId, movedFaces: uniqueIds.length };
  }

  // ----------------------------------------------------------------- helpers

  private async refreshAggregates(tx: Tx | PrismaService, eventId: string): Promise<void> {
    await tx.$executeRaw`
      DELETE FROM people pe
      WHERE pe.event_id = ${eventId}::uuid
        AND NOT EXISTS (SELECT 1 FROM detected_faces f WHERE f.person_id = pe.id)`;

    await tx.$executeRaw`
      UPDATE people pe
      SET centroid = agg.centroid, updated_at = now()
      FROM (
        SELECT f.person_id, avg(f.embedding) AS centroid
        FROM detected_faces f
        JOIN people p2 ON p2.id = f.person_id
        WHERE p2.event_id = ${eventId}::uuid
        GROUP BY f.person_id
      ) agg
      WHERE pe.id = agg.person_id`;

    await tx.$executeRaw`
      UPDATE people pe
      SET representative_face_id = best.id, updated_at = now()
      FROM (
        SELECT DISTINCT ON (f.person_id) f.person_id, f.id
        FROM detected_faces f
        JOIN people p2 ON p2.id = f.person_id
        WHERE p2.event_id = ${eventId}::uuid
        ORDER BY f.person_id, f.detection_confidence DESC, f.id
      ) best
      WHERE pe.id = best.person_id`;
  }

  private async nextPersonIndex(
    db: Tx | PrismaService,
    eventId: string,
  ): Promise<number> {
    const rows = await db.$queryRaw<{ max_index: number }[]>`
      SELECT COALESCE(MAX(substring(display_name FROM '^Person ([0-9]+)$')::int), 0)::int AS max_index
      FROM people
      WHERE event_id = ${eventId}::uuid`;
    return rows[0]?.max_index ?? 0;
  }

  private async audit(userId: string, action: string, resource: string, details: Record<string, unknown>) {
    await this.prisma.auditLog.create({ data: { userId, action, resource, details: details as Prisma.InputJsonValue } });
  }
}
