import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { MatchingService } from '../matching/matching.service';
import { ClusterEventJobData } from '../processing/processing.service';
import { CLUSTERING_QUEUE } from '../queues/queue.constants';

/** Runs one clustering pass per event. Concurrency 1 keeps passes for an event serial. */
@Processor(CLUSTERING_QUEUE, { concurrency: 1 })
export class ClusteringProcessor extends WorkerHost {
  private readonly logger = new Logger(ClusteringProcessor.name);

  constructor(private readonly matching: MatchingService) {
    super();
  }

  async process(job: Job<ClusterEventJobData>) {
    const summary = await this.matching.clusterEvent(job.data.eventId);
    this.logger.log(
      `Clustering finished for event ${summary.eventId}: ${summary.totalPersons} person group(s)`,
    );
    return summary;
  }
}
