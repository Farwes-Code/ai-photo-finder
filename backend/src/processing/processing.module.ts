import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { EventsModule } from '../events/events.module';
import { CLUSTERING_QUEUE, PHOTO_PROCESSING_QUEUE } from '../queues/queue.constants';
import { AiClientService } from './ai-client.service';
import { ProcessingController } from './processing.controller';
import { ProcessingService } from './processing.service';

@Module({
  imports: [
    EventsModule,
    BullModule.registerQueue({ name: PHOTO_PROCESSING_QUEUE }, { name: CLUSTERING_QUEUE }),
  ],
  controllers: [ProcessingController],
  providers: [ProcessingService, AiClientService],
  exports: [ProcessingService, AiClientService],
})
export class ProcessingModule {}
