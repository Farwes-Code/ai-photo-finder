import { createWriteStream } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import archiver from 'archiver';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { uniqueArchiveName } from './zip-utils';

interface PhotoSource {
  id: string;
  fileName: string;
  storageKey: string;
}

/**
 * Builds ZIP archives from original photos. Runs inside the worker process.
 *
 * Memory stays flat: each original is streamed into the archive one at a time
 * and the archive itself is written to a temp file before upload. Originals are
 * stored without recompression (zlib level 0) because JPEG/PNG/WEBP are already
 * compressed and this keeps quality bit-identical to the source.
 */
@Injectable()
export class ZipBuilderService {
  private readonly logger = new Logger(ZipBuilderService.name);
  private readonly ttlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    config: ConfigService,
  ) {
    const hours = Number(config.get('DOWNLOAD_TTL_HOURS', '24'));
    this.ttlMs = (Number.isFinite(hours) && hours > 0 ? hours : 24) * 60 * 60 * 1000;
  }

  async build(downloadJobId: string): Promise<void> {
    const job = await this.prisma.downloadJob.findUnique({ where: { id: downloadJobId } });
    if (!job) {
      this.logger.warn(`Download job ${downloadJobId} no longer exists; skipping`);
      return;
    }
    if (job.status === 'COMPLETED' || job.status === 'DELETED' || job.status === 'EXPIRED') {
      return; // idempotent: a duplicate delivery must not rebuild a finished archive
    }

    const photoIds = Array.isArray(job.selectedPhotoIds) ? (job.selectedPhotoIds as string[]) : [];
    await this.prisma.downloadJob.update({
      where: { id: job.id },
      data: { status: 'RUNNING', processedPhotos: 0, errorMessage: null },
    });

    const tmpPath = join(tmpdir(), `ai-photo-finder-${job.id}.zip`);
    try {
      const found = await this.prisma.photo.findMany({
        where: { id: { in: photoIds }, eventId: job.eventId },
        select: { id: true, fileName: true, storageKey: true },
      });
      const byId = new Map<string, PhotoSource>(found.map((p) => [p.id, p]));
      const ordered = photoIds.map((id) => byId.get(id)).filter((p): p is PhotoSource => Boolean(p));
      if (ordered.length !== photoIds.length) {
        throw new Error(
          `${photoIds.length - ordered.length} selected photo(s) are no longer available`,
        );
      }

      await this.writeArchive(tmpPath, ordered, job.id);

      const key = `downloads/${job.userId}/${job.id}.zip`;
      const { size } = await stat(tmpPath);
      await this.storage.putObjectFromFile(key, tmpPath, 'application/zip');

      await this.prisma.downloadJob.update({
        where: { id: job.id },
        data: {
          status: 'COMPLETED',
          zipStorageKey: key,
          fileSize: BigInt(size),
          processedPhotos: ordered.length,
          expiresAt: new Date(Date.now() + this.ttlMs),
          completedAt: new Date(),
        },
      });
      this.logger.log(`ZIP ${job.id} ready: ${ordered.length} photos, ${size} bytes`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'ZIP generation failed';
      await this.prisma.downloadJob.update({
        where: { id: job.id },
        data: { status: 'FAILED', errorMessage: message.slice(0, 1000) },
      });
      throw error;
    } finally {
      await rm(tmpPath, { force: true });
    }
  }

  /** Delete archives past their expiry and tidy old failed records. */
  async cleanupExpired(batchSize = 100): Promise<number> {
    const now = new Date();
    const expired = await this.prisma.downloadJob.findMany({
      where: { status: 'COMPLETED', expiresAt: { lt: now } },
      take: batchSize,
    });

    for (const job of expired) {
      if (job.zipStorageKey) {
        try {
          await this.storage.deleteObject(job.zipStorageKey);
        } catch (error) {
          this.logger.error(`Could not delete expired archive ${job.zipStorageKey}`, error as Error);
          continue; // keep the record so the next run retries the deletion
        }
      }
      await this.prisma.downloadJob.update({
        where: { id: job.id },
        data: { status: 'EXPIRED', zipStorageKey: null },
      });
    }

    if (expired.length > 0) {
      this.logger.log(`Expired ${expired.length} download archive(s)`);
    }
    return expired.length;
  }

  private async writeArchive(path: string, photos: PhotoSource[], jobId: string): Promise<void> {
    const archive = archiver('zip', { zlib: { level: 0 } });
    const output = createWriteStream(path);
    const finished = pipeline(archive, output);
    finished.catch(() => undefined); // surfaced through the awaited flow below

    const used = new Set<string>();
    try {
      for (const [index, photo] of photos.entries()) {
        const source = await this.storage.getObjectStream(photo.storageKey);
        const name = uniqueArchiveName(photo.fileName, used);

        await new Promise<void>((resolve, reject) => {
          const cleanup = () => {
            archive.off('entry', onEntry);
            archive.off('error', onError);
          };
          const onEntry = () => {
            cleanup();
            resolve();
          };
          const onError = (error: Error) => {
            cleanup();
            source.destroy();
            reject(error);
          };
          archive.on('entry', onEntry);
          archive.on('error', onError);
          archive.append(source, { name });
        });

        if ((index + 1) % 10 === 0 || index === photos.length - 1) {
          await this.prisma.downloadJob.update({
            where: { id: jobId },
            data: { processedPhotos: index + 1 },
          });
        }
      }

      await archive.finalize();
      await finished;
    } catch (error) {
      archive.abort();
      throw error;
    }
  }
}
