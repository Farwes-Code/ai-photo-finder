import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { DownloadsModule } from './downloads/downloads.module';
import { EventsModule } from './events/events.module';
import { HealthModule } from './health/health.module';
import { PeopleModule } from './people/people.module';
import { PhotosModule } from './photos/photos.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProcessingModule } from './processing/processing.module';
import { QueuesModule } from './queues/queues.module';
import { StorageModule } from './storage/storage.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../.env', '.env'],
    }),
    PrismaModule,
    StorageModule,
    QueuesModule,
    HealthModule,
    AuthModule,
    EventsModule,
    PhotosModule,
    ProcessingModule,
    PeopleModule,
    DownloadsModule,
  ],
})
export class AppModule {}
