import { BadRequestException, ConflictException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import type { Readable } from 'node:stream';
import type { DownloadJobDto, DownloadJobStatus, UserDto } from '@ai-photo-finder/shared';
import { EventsService } from '../events/events.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { BUILD_ZIP_JOB, ZIP_QUEUE } from '../queues/queue.constants';
import { MAX_ZIP_PHOTOS, CreateZipDto } from './dto/create-zip.dto';

interface DownloadRow {
  id: string;
  userId: string;
  eventId: string;
  status: string;
  zipStorageKey: string | null;
  totalPhotos: number;
  processedPhotos: number;
  fileSize: bigint | null;
  errorMessage: string | null;
  expiresAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
}

/**
 * API-side ZIP operations: validate the selection, queue the job, report status,
 * and serve the finished archive only to its owner while it is unexpired.
 */
@Injectable()
export class DownloadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsService: EventsService,
    private readonly storage: StorageService,
    @InjectQueue(ZIP_QUEUE) private readonly zipQueue: Queue,
    private readonly config: ConfigService,
  ) {}

  async createZipJob(dto: CreateZipDto, user: UserDto): Promise<DownloadJobDto> {
    await this.eventsService.findOne(dto.eventId, user);

    const photoIds = [...new Set(dto.photoIds)];
    if (photoIds.length > MAX_ZIP_PHOTOS) {
      throw new BadRequestException(`A ZIP can contain at most ${MAX_ZIP_PHOTOS} photos`);
    }

    // Ownership check: every selected photo must belong to the requested event.
    const owned = await this.prisma.photo.count({
      where: { id: { in: photoIds }, eventId: dto.eventId },
    });
    if (owned !== photoIds.length) {
      throw new BadRequestException(
        `${photoIds.length - owned} selected photo(s) do not belong to this event or no longer exist`,
      );
    }

    const job = await this.prisma.downloadJob.create({
      data: {
        userId: user.id,
        eventId: dto.eventId,
        status: 'QUEUED',
        totalPhotos: photoIds.length,
        selectedPhotoIds: photoIds,
      },
    });

    await this.zipQueue.add(
      BUILD_ZIP_JOB,
      { downloadJobId: job.id },
      {
        jobId: `zip-${job.id}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: { age: 3600 },
        removeOnFail: false,
      },
    );

    await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'ZIP_REQUEST',
        resource: 'download_jobs',
        details: { downloadJobId: job.id, eventId: dto.eventId, totalPhotos: photoIds.length },
      },
    });

    return this.toDto(job);
  }

  async listDownloads(user: UserDto, eventId?: string): Promise<DownloadJobDto[]> {
    const rows = await this.prisma.downloadJob.findMany({
      where: {
        ...(user.role === 'ADMIN' ? {} : { userId: user.id }),
        ...(eventId ? { eventId } : {}),
        status: { not: 'DELETED' },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((row) => this.toDto(row));
  }

  async getDownload(id: string, user: UserDto): Promise<DownloadJobDto> {
    const job = await this.requireOwnedJob(id, user);
    return this.toDto(job);
  }

  async retryDownload(id: string, user: UserDto): Promise<DownloadJobDto> {
    const job = await this.requireOwnedJob(id, user);
    if (job.status !== 'FAILED') {
      throw new ConflictException('Only failed downloads can be retried');
    }

    const claimed = await this.prisma.downloadJob.updateMany({
      where: { id, status: 'FAILED' },
      data: { status: 'QUEUED', errorMessage: null, processedPhotos: 0 },
    });
    if (claimed.count === 0) {
      throw new ConflictException('The download changed state; refresh and try again');
    }

    await this.zipQueue.add(
      BUILD_ZIP_JOB,
      { downloadJobId: id },
      {
        jobId: `zip-${id}-retry-${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: { age: 3600 },
        removeOnFail: false,
      },
    );
    return this.getDownload(id, user);
  }

  /**
   * Stream the finished archive. Requires the requester to own the job and still
   * have access to the event, and the archive must be unexpired.
   */
  async openFile(
    id: string,
    user: UserDto,
  ): Promise<{ stream: Readable; fileName: string; size: number | null }> {
    const job = await this.requireOwnedJob(id, user);
    await this.eventsService.findOne(job.eventId, user);

    if (job.status !== 'COMPLETED' || !job.zipStorageKey) {
      throw new ConflictException(`Download is ${job.status.toLowerCase()} and cannot be fetched yet`);
    }
    if (!job.expiresAt || job.expiresAt.getTime() <= Date.now()) {
      await this.prisma.downloadJob.updateMany({
        where: { id, status: 'COMPLETED' },
        data: { status: 'EXPIRED', zipStorageKey: null },
      });
      throw new GoneException('This download link has expired. Create a new ZIP to download again.');
    }

    const stream = await this.storage.getObjectStream(job.zipStorageKey);
    const stamp = job.createdAt.toISOString().slice(0, 10);
    return {
      stream,
      fileName: `ai-photo-finder-${stamp}-${job.id.slice(0, 8)}.zip`,
      size: job.fileSize === null ? null : Number(job.fileSize),
    };
  }

  async deleteDownload(id: string, user: UserDto): Promise<{ message: string }> {
    const job = await this.requireOwnedJob(id, user);
    if (job.zipStorageKey) {
      await this.storage.deleteObject(job.zipStorageKey);
    }
    await this.prisma.downloadJob.update({
      where: { id },
      data: { status: 'DELETED', zipStorageKey: null, expiresAt: null },
    });
    return { message: 'Download deleted' };
  }

  // ----------------------------------------------------------------- helpers

  private async requireOwnedJob(id: string, user: UserDto): Promise<DownloadRow> {
    const job = await this.prisma.downloadJob.findUnique({ where: { id } });
    // Return 404 for other users' jobs as well, so existence is not leaked.
    if (!job || (job.userId !== user.id && user.role !== 'ADMIN')) {
      throw new NotFoundException(`Download ${id} not found`);
    }
    return job;
  }

  private toDto(job: DownloadRow): DownloadJobDto {
    const status = job.status as DownloadJobStatus;
    const progressPercent =
      status === 'COMPLETED'
        ? 100
        : job.totalPhotos === 0
          ? 0
          : Math.min(100, Math.round((job.processedPhotos / job.totalPhotos) * 100));
    return {
      id: job.id,
      eventId: job.eventId,
      status,
      totalPhotos: job.totalPhotos,
      processedPhotos: job.processedPhotos,
      progressPercent,
      fileSize: job.fileSize === null ? null : Number(job.fileSize),
      errorMessage: job.errorMessage,
      expiresAt: job.expiresAt?.toISOString() ?? null,
      completedAt: job.completedAt?.toISOString() ?? null,
      createdAt: job.createdAt.toISOString(),
      downloadPath: status === 'COMPLETED' ? `/downloads/${job.id}/file` : null,
    };
  }
}

