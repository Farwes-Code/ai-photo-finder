import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { MatchingModule } from '../matching/matching.module';
import { PeopleController } from './people.controller';
import { PeopleService } from './people.service';

@Module({
  imports: [EventsModule, MatchingModule],
  controllers: [PeopleController],
  providers: [PeopleService],
  exports: [PeopleService],
})
export class PeopleModule {}
