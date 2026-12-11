import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { DownloadsModule } from '../downloads/downloads.module';
import { MatchingModule } from '../matching/matching.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ProcessingModule } from '../processing/processing.module';
import { QueuesModule } from '../queues/queues.module';
import { ZIP_QUEUE } from '../queues/queue.constants';
import { StorageModule } from '../storage/storage.module';
import { ClusteringProcessor } from './clustering.processor';
import { PhotoDetectionProcessor } from './photo-detection.processor';
import { ZipProcessor } from './zip.processor';

/**
 * Worker-only application graph. Started with `node dist/worker.js` so that AI
 * and ZIP work never blocks the HTTP API. Scale with more worker containers.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../.env', '.env'] }),
    PrismaModule,
    StorageModule,
    QueuesModule,
    BullModule.registerQueue({ name: ZIP_QUEUE }),
    ProcessingModule,
    MatchingModule,
    DownloadsModule,
  ],
  providers: [PhotoDetectionProcessor, ClusteringProcessor, ZipProcessor],
})
export class WorkersModule {}
