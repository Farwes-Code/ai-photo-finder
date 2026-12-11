import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { MatchingModule } from '../matching/matching.module';
import { PhotosController } from './photos.controller';
import { PhotosService } from './photos.service';

@Module({
  imports: [EventsModule, MatchingModule],
  controllers: [PhotosController],
  providers: [PhotosService],
  exports: [PhotosService],
})
export class PhotosModule {}
