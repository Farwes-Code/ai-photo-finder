import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, UnrecoverableError } from 'bullmq';
import { AiClientService, AiServiceError } from '../processing/ai-client.service';
import { DetectPhotoJobData, ProcessingService } from '../processing/processing.service';
import { MatchingService } from '../matching/matching.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { PHOTO_PROCESSING_QUEUE } from '../queues/queue.constants';

const MIME_BY_EXTENSION: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export function mimeTypeFor(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const ext = dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
  return MIME_BY_EXTENSION[ext] ?? 'application/octet-stream';
}

/**
 * Runs face detection for one photo: load original, call the AI service, store faces.
 *
 * Retry policy:
 *  - Transient failures (network, 5xx, timeouts, storage) are rethrown so BullMQ
 *    retries with exponential backoff. The final attempt records the failure.
 *  - Permanent failures (unreadable image, 422) are recorded immediately and
 *    surfaced as UnrecoverableError so they are not retried pointlessly.
 */
@Processor(PHOTO_PROCESSING_QUEUE, {
  concurrency: Number(process.env.AI_WORKER_CONCURRENCY ?? 2),
})
export class PhotoDetectionProcessor extends WorkerHost {
  private readonly logger = new Logger(PhotoDetectionProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly ai: AiClientService,
    private readonly matching: MatchingService,
    private readonly processing: ProcessingService,
  ) {
    super();
  }

  async process(job: Job<DetectPhotoJobData>): Promise<void> {
    const { processingJobId, photoId } = job.data;
    await this.processing.markItemRunning(processingJobId);

    const photo = await this.prisma.photo.findUnique({
      where: { id: photoId },
      select: { id: true, fileName: true, storageKey: true },
    });
    if (!photo) {
      await this.processing.recordItemFailure(processingJobId, photoId, 'Photo was deleted before processing', {
        photoMissing: true,
      });
      return;
    }

    await this.prisma.photo.update({ where: { id: photoId }, data: { processingStatus: 'PROCESSING' } });

    const isFinalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    try {
      const data = await this.storage.getObjectBuffer(photo.storageKey);
      const result = await this.ai.detectFaces({
        fileName: photo.fileName,
        mimeType: mimeTypeFor(photo.fileName),
        data,
      });

      const stored = await this.matching.replaceFacesForPhoto(photo.id, result.faces);
      await this.processing.recordItemSuccess(processingJobId, photoId);
      this.logger.debug(`Photo ${photoId}: ${stored} face(s) stored`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Face detection failed';
      const permanent = error instanceof AiServiceError && !error.retryable;

      if (permanent || isFinalAttempt) {
        await this.processing.recordItemFailure(processingJobId, photoId, message);
      }
      if (permanent) {
        throw new UnrecoverableError(message);
      }
      throw error;
    }
  }
}
