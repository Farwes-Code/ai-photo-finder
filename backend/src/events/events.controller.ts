import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { DashboardStatsDto, EventAccessDto, EventDto, UserDto } from '@ai-photo-finder/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CreateEventDto } from './dto/create-event.dto';
import { GrantEventAccessDto } from './dto/grant-event-access.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { EventsService } from './events.service';

@ApiTags('Events')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Post()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Create a new event (Admin only)' })
  @ApiResponse({ status: 201, description: 'Event created' })
  create(@Body() dto: CreateEventDto, @CurrentUser() user: UserDto): Promise<EventDto> {
    return this.eventsService.create(dto, user);
  }

  @Get('dashboard/stats')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Get admin dashboard summary statistics (Admin only)' })
  @ApiResponse({ status: 200, description: 'Dashboard stats returned' })
  getDashboardStats(): Promise<DashboardStatsDto> {
    return this.eventsService.getDashboardStats();
  }

  @Get()
  @ApiOperation({ summary: 'List events (Admin sees all; Visitor sees authorized events)' })
  @ApiResponse({ status: 200, description: 'Events list returned' })
  findAll(@CurrentUser() user: UserDto): Promise<EventDto[]> {
    return this.eventsService.findAll(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get event details by ID' })
  @ApiResponse({ status: 200, description: 'Event returned' })
  findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: UserDto,
  ): Promise<EventDto> {
    return this.eventsService.findOne(id, user);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Update event details (Admin only)' })
  @ApiResponse({ status: 200, description: 'Event updated' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateEventDto,
    @CurrentUser() user: UserDto,
  ): Promise<EventDto> {
    return this.eventsService.update(id, dto, user);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Delete an event (Admin only)' })
  @ApiResponse({ status: 200, description: 'Event deleted' })
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: UserDto,
  ): Promise<{ message: string }> {
    return this.eventsService.remove(id, user);
  }

  @Get(':id/access')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'List users with access to an event (Admin only)' })
  listAccess(@Param('id', new ParseUUIDPipe()) id: string): Promise<EventAccessDto[]> {
    return this.eventsService.listAccess(id);
  }

  @Post(':id/access')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Grant a user access to an event (Admin only)' })
  grantAccess(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: GrantEventAccessDto,
    @CurrentUser() adminUser: UserDto,
  ): Promise<EventAccessDto> {
    return this.eventsService.grantAccess(id, dto, adminUser);
  }

  @Delete(':id/access/:userId')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Revoke a user access from an event (Admin only)' })
  revokeAccess(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @CurrentUser() adminUser: UserDto,
  ): Promise<{ message: string }> {
    return this.eventsService.revokeAccess(id, userId, adminUser);
  }
}
