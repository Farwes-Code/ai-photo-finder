import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { EventsModule } from '../events/events.module';
import { ZIP_QUEUE } from '../queues/queue.constants';
import { DownloadsController } from './downloads.controller';
import { DownloadsService } from './downloads.service';
import { ZipBuilderService } from './zip-builder.service';

@Module({
  imports: [EventsModule, BullModule.registerQueue({ name: ZIP_QUEUE })],
  controllers: [DownloadsController],
  providers: [DownloadsService, ZipBuilderService],
  exports: [DownloadsService, ZipBuilderService],
})
export class DownloadsModule {}
