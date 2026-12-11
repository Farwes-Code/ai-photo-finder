import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import type { ProcessingJobDto, ProcessingJobStatus, UserDto } from '@ai-photo-finder/shared';
import { EventsService } from '../events/events.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CLUSTERING_QUEUE,
  CLUSTER_EVENT_JOB,
  DETECT_PHOTO_JOB,
  PHOTO_PROCESSING_QUEUE,
} from '../queues/queue.constants';
import type { StartProcessingDto } from './dto/start-processing.dto';

export const DETECT_FACES_JOB_TYPE = 'DETECT_FACES';
export const DETECT_ATTEMPTS = 3;
const ACTIVE_STATUSES: ProcessingJobStatus[] = ['QUEUED', 'RUNNING'];
const MAX_ERROR_LENGTH = 1000;

export interface DetectPhotoJobData {
  processingJobId: string;
  photoId: string;
  eventId: string;
}

export interface ClusterEventJobData {
  eventId: string;
  processingJobId: string;
}

interface JobRow {
  id: string;
  eventId: string;
  jobType: string;
  status: string;
  totalItems: number;
  completedItems: number;
  failedItems: number;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Owns the lifecycle of event processing runs.
 *
 * API side: start, inspect and retry runs (enqueues work, never does AI itself).
 * Worker side: per-photo state transitions. Each transition is guarded with a
 * conditional UPDATE so that BullMQ retries or duplicate deliveries cannot
 * double-count a photo.
 */
@Injectable()
export class ProcessingService {
  private readonly logger = new Logger(ProcessingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsService: EventsService,
    @InjectQueue(PHOTO_PROCESSING_QUEUE) private readonly photoQueue: Queue,
    @InjectQueue(CLUSTERING_QUEUE) private readonly clusterQueue: Queue,
  ) {}

  // ----------------------------------------------------------- API operations

  async startEventProcessing(
    eventId: string,
    dto: StartProcessingDto,
    user: UserDto,
  ): Promise<ProcessingJobDto> {
    await this.eventsService.findOne(eventId, user);

    const active = await this.findActiveJob(eventId);
    if (active) {
      throw new ConflictException(
        `A processing job is already ${active.status.toLowerCase()} for this event (job ${active.id})`,
      );
    }

    const photos = await this.prisma.photo.findMany({
      where: dto.force ? { eventId } : { eventId, processingStatus: { not: 'COMPLETED' } },
      select: { id: true },
    });

    const job = await this.prisma.processingJob.create({
      data: {
        eventId,
        jobType: DETECT_FACES_JOB_TYPE,
        status: photos.length > 0 ? 'QUEUED' : 'COMPLETED',
        totalItems: photos.length,
      },
    });

    if (photos.length === 0) {
      return this.toDto(job);
    }

    await this.prisma.photo.updateMany({
      where: { id: { in: photos.map((photo) => photo.id) } },
      data: { processingStatus: 'QUEUED' },
    });
    await this.prisma.event.updateMany({
      where: { id: eventId, status: 'ACTIVE' },
      data: { status: 'PROCESSING' },
    });

    try {
      await this.enqueuePhotos(job.id, eventId, photos.map((photo) => photo.id), 'run');
    } catch (error) {
      // Roll back so the event is not left stuck in PROCESSING with a QUEUED job.
      const message = error instanceof Error ? error.message : 'Could not queue processing';
      await this.prisma.processingJob.update({
        where: { id: job.id },
        data: { status: 'FAILED', errorMessage: message.slice(0, MAX_ERROR_LENGTH) },
      });
      await this.prisma.event.updateMany({
        where: { id: eventId, status: 'PROCESSING' },
        data: { status: 'ACTIVE' },
      });
      this.logger.error(`Could not enqueue processing job ${job.id}: ${message}`);
      throw error;
    }
    await this.audit(user.id, 'PROCESSING_START', job.id, {
      eventId,
      totalItems: photos.length,
      force: Boolean(dto.force),
    });

    return this.toDto(job);
  }

  async getJob(jobId: string, user: UserDto): Promise<ProcessingJobDto> {
    const job = await this.requireJob(jobId);
    await this.eventsService.findOne(job.eventId, user);
    return this.toDto(job);
  }

  async retryJob(jobId: string, user: UserDto): Promise<ProcessingJobDto> {
    const job = await this.requireJob(jobId);
    await this.eventsService.findOne(job.eventId, user);

    if (job.status !== 'FAILED' && job.status !== 'PARTIAL') {
      throw new ConflictException('Only failed or partially completed jobs can be retried');
    }

    const active = await this.findActiveJob(job.eventId);
    if (active && active.id !== job.id) {
      throw new ConflictException(`Another processing job (${active.id}) is still active for this event`);
    }

    const failedPhotos = await this.prisma.photo.findMany({
      where: { eventId: job.eventId, processingStatus: 'FAILED' },
      select: { id: true },
    });

    // Photos that were deleted while failing can no longer be retried, so they
    // leave the total. Completed items keep their count.
    const claimed = await this.prisma.processingJob.updateMany({
      where: { id: job.id, status: { in: ['FAILED', 'PARTIAL'] } },
      data: {
        status: failedPhotos.length > 0 ? 'RUNNING' : 'COMPLETED',
        totalItems: job.completedItems + failedPhotos.length,
        failedItems: 0,
        errorMessage: null,
      },
    });
    if (claimed.count === 0) {
      throw new ConflictException('The job changed state while retrying; refresh and try again');
    }

    if (failedPhotos.length > 0) {
      await this.prisma.photo.updateMany({
        where: { id: { in: failedPhotos.map((photo) => photo.id) } },
        data: { processingStatus: 'QUEUED' },
      });
      await this.enqueuePhotos(job.id, job.eventId, failedPhotos.map((p) => p.id), `retry${Date.now()}`);
    }

    await this.audit(user.id, 'PROCESSING_RETRY', job.id, {
      eventId: job.eventId,
      retriedItems: failedPhotos.length,
    });

    return this.getJob(job.id, user);
  }

  // ------------------------------------------------------- worker operations

  async markItemRunning(processingJobId: string): Promise<void> {
    await this.prisma.processingJob.updateMany({
      where: { id: processingJobId, status: 'QUEUED' },
      data: { status: 'RUNNING' },
    });
  }

  /** Called after a photo's faces were stored successfully. */
  async recordItemSuccess(processingJobId: string, photoId: string): Promise<void> {
    const flipped = await this.prisma.photo.updateMany({
      where: { id: photoId, processingStatus: 'PROCESSING' },
      data: { processingStatus: 'COMPLETED' },
    });
    if (flipped.count > 0) {
      await this.prisma.processingJob.update({
        where: { id: processingJobId },
        data: { completedItems: { increment: 1 } },
      });
    }
    await this.finalizeIfDone(processingJobId);
  }

  /**
   * Called when a photo will not be retried any further. `photoMissing` covers
   * photos deleted mid-run, which can no longer change status.
   */
  async recordItemFailure(
    processingJobId: string,
    photoId: string,
    message: string,
    options: { photoMissing?: boolean } = {},
  ): Promise<void> {
    let counted = Boolean(options.photoMissing);
    if (!options.photoMissing) {
      const flipped = await this.prisma.photo.updateMany({
        where: { id: photoId, processingStatus: 'PROCESSING' },
        data: { processingStatus: 'FAILED' },
      });
      counted = flipped.count > 0;
    }

    if (counted) {
      await this.prisma.processingJob.update({
        where: { id: processingJobId },
        data: {
          failedItems: { increment: 1 },
          errorMessage: `${photoId}: ${message}`.slice(0, MAX_ERROR_LENGTH),
        },
      });
    }
    await this.finalizeIfDone(processingJobId);
  }

  /**
   * Closes the run once every item is accounted for. The conditional UPDATE
   * ensures only one worker performs the finalisation and enqueues clustering.
   */
  async finalizeIfDone(processingJobId: string): Promise<void> {
    const job = await this.prisma.processingJob.findUnique({ where: { id: processingJobId } });
    if (!job || job.status !== 'RUNNING') return;
    if (job.completedItems + job.failedItems < job.totalItems) return;

    const status: ProcessingJobStatus =
      job.failedItems === 0 ? 'COMPLETED' : job.completedItems > 0 ? 'PARTIAL' : 'FAILED';

    const claimed = await this.prisma.processingJob.updateMany({
      where: { id: job.id, status: 'RUNNING' },
      data: { status },
    });
    if (claimed.count === 0) return;

    await this.prisma.event.updateMany({
      where: { id: job.eventId, status: 'PROCESSING' },
      data: { status: 'ACTIVE' },
    });

    if (status !== 'FAILED') {
      await this.clusterQueue.add(
        CLUSTER_EVENT_JOB,
        { eventId: job.eventId, processingJobId: job.id } satisfies ClusterEventJobData,
        {
          jobId: `cluster-${job.id}-${Date.now()}`,
          attempts: 2,
          backoff: { type: 'fixed', delay: 10_000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    }

    this.logger.log(`Processing job ${job.id} finished with status ${status}`);
  }

  // ----------------------------------------------------------------- helpers

  private async enqueuePhotos(
    jobId: string,
    eventId: string,
    photoIds: string[],
    suffix: string,
  ): Promise<void> {
    await this.photoQueue.addBulk(
      photoIds.map((photoId) => ({
        name: DETECT_PHOTO_JOB,
        data: { processingJobId: jobId, photoId, eventId } satisfies DetectPhotoJobData,
        opts: {
          // Deterministic id per run and photo: duplicate submissions are ignored.
          jobId: `detect-${jobId}-${photoId}-${suffix}`,
          attempts: DETECT_ATTEMPTS,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      })),
    );
  }

  private async findActiveJob(eventId: string): Promise<JobRow | null> {
    return this.prisma.processingJob.findFirst({
      where: { eventId, jobType: DETECT_FACES_JOB_TYPE, status: { in: ACTIVE_STATUSES } },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async requireJob(jobId: string): Promise<JobRow> {
    const job = await this.prisma.processingJob.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException(`Processing job ${jobId} not found`);
    }
    return job;
  }

  private async audit(userId: string, action: string, jobId: string, details: Record<string, unknown>) {
    await this.prisma.auditLog.create({
      data: { userId, action, resource: 'processing_jobs', details: { jobId, ...details } },
    });
  }

  toDto(job: JobRow): ProcessingJobDto {
    const processed = job.completedItems + job.failedItems;
    const remaining = Math.max(0, job.totalItems - processed);
    const progressPercent =
      job.totalItems === 0 ? 100 : Math.min(100, Math.round((processed / job.totalItems) * 100));
    return {
      id: job.id,
      eventId: job.eventId,
      jobType: job.jobType as ProcessingJobDto['jobType'],
      status: job.status as ProcessingJobStatus,
      totalItems: job.totalItems,
      completedItems: job.completedItems,
      failedItems: job.failedItems,
      remainingItems: remaining,
      progressPercent,
      errorMessage: job.errorMessage,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    };
  }
}
