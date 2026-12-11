import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { ProcessingJobDto, UserDto } from '@ai-photo-finder/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { StartProcessingDto } from './dto/start-processing.dto';
import { ProcessingService } from './processing.service';

@ApiTags('Processing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class ProcessingController {
  constructor(private readonly processingService: ProcessingService) {}

  @Post('events/:id/process')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Start AI face detection for an event (Admin only)' })
  @ApiResponse({ status: 201, description: 'Processing job queued' })
  @ApiResponse({ status: 409, description: 'A processing job is already active for this event' })
  startProcessing(
    @Param('id', new ParseUUIDPipe()) eventId: string,
    @Body() dto: StartProcessingDto,
    @CurrentUser() user: UserDto,
  ): Promise<ProcessingJobDto> {
    return this.processingService.startEventProcessing(eventId, dto ?? {}, user);
  }

  @Get('jobs/:id')
  @ApiOperation({ summary: 'Get processing job status and progress' })
  getJob(
    @Param('id', new ParseUUIDPipe()) jobId: string,
    @CurrentUser() user: UserDto,
  ): Promise<ProcessingJobDto> {
    return this.processingService.getJob(jobId, user);
  }

  @Post('jobs/:id/retry')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Retry failed items of a processing job (Admin only)' })
  retryJob(
    @Param('id', new ParseUUIDPipe()) jobId: string,
    @CurrentUser() user: UserDto,
  ): Promise<ProcessingJobDto> {
    return this.processingService.retryJob(jobId, user);
  }
}
