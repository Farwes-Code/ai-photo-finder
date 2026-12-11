import { Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { ZipBuilderService } from '../downloads/zip-builder.service';
import { BUILD_ZIP_JOB, CLEANUP_DOWNLOADS_JOB, ZIP_QUEUE } from '../queues/queue.constants';

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/** Handles both ZIP builds and the hourly cleanup of expired archives. */
@Processor(ZIP_QUEUE, {
  concurrency: Number(process.env.ZIP_WORKER_CONCURRENCY ?? 2),
})
export class ZipProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(ZipProcessor.name);

  constructor(
    private readonly zipBuilder: ZipBuilderService,
    @InjectQueue(ZIP_QUEUE) private readonly zipQueue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.zipQueue.upsertJobScheduler(
      'expired-downloads-cleanup',
      { every: CLEANUP_INTERVAL_MS },
      { name: CLEANUP_DOWNLOADS_JOB, data: {}, opts: { removeOnComplete: 10, removeOnFail: 10 } },
    );
  }

  async process(job: Job<{ downloadJobId?: string }>): Promise<unknown> {
    if (job.name === CLEANUP_DOWNLOADS_JOB) {
      return { expired: await this.zipBuilder.cleanupExpired() };
    }
    if (job.name === BUILD_ZIP_JOB && job.data.downloadJobId) {
      await this.zipBuilder.build(job.data.downloadJobId);
      return { downloadJobId: job.data.downloadJobId };
    }
    this.logger.warn(`Ignoring unknown ZIP job "${job.name}"`);
    return null;
  }
}
