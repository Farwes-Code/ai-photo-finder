import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { MatchingService } from './matching.service';

@Module({
  imports: [EventsModule],
  providers: [MatchingService],
  exports: [MatchingService],
})
export class MatchingModule {}
