import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { DashboardStatsDto, EventAccessDto, EventDto, UserDto } from '@ai-photo-finder/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateEventDto } from './dto/create-event.dto';
import type { GrantEventAccessDto } from './dto/grant-event-access.dto';
import type { UpdateEventDto } from './dto/update-event.dto';

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateEventDto, user: UserDto): Promise<EventDto> {
    const created = await this.prisma.event.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() ?? null,
        eventDate: new Date(dto.eventDate),
        createdBy: user.id,
      },
      include: {
        _count: { select: { accessList: true } },
      },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'EVENT_CREATE',
        resource: 'events',
        details: { eventId: created.id, name: created.name },
      },
    });

    return this.toDto(created);
  }

  async findAll(user: UserDto): Promise<EventDto[]> {
    const events = await this.prisma.event.findMany({
      where:
        user.role === 'ADMIN'
          ? undefined
          : {
              accessList: {
                some: { userId: user.id },
              },
            },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { accessList: true } },
      },
    });

    return events.map((event) => this.toDto(event));
  }

  async findOne(id: string, user: UserDto): Promise<EventDto> {
    const event = await this.prisma.event.findUnique({
      where: { id },
      include: {
        _count: { select: { accessList: true } },
        accessList:
          user.role === 'ADMIN'
            ? false
            : {
                where: { userId: user.id },
                select: { id: true },
              },
      },
    });

    if (!event) {
      throw new NotFoundException(`Event ${id} not found`);
    }

    if (user.role !== 'ADMIN' && (!event.accessList || event.accessList.length === 0)) {
      throw new ForbiddenException('You do not have access to this event');
    }

    return this.toDto(event);
  }

  async update(id: string, dto: UpdateEventDto, user: UserDto): Promise<EventDto> {
    const existing = await this.prisma.event.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Event ${id} not found`);
    }

    const updated = await this.prisma.event.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
        ...(dto.eventDate !== undefined ? { eventDate: new Date(dto.eventDate) } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
      include: {
        _count: { select: { accessList: true } },
      },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'EVENT_UPDATE',
        resource: 'events',
        details: { eventId: id },
      },
    });

    return this.toDto(updated);
  }

  async remove(id: string, user: UserDto): Promise<{ message: string }> {
    const existing = await this.prisma.event.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Event ${id} not found`);
    }

    await this.prisma.event.delete({ where: { id } });

    await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'EVENT_DELETE',
        resource: 'events',
        details: { eventId: id, name: existing.name },
      },
    });

    return { message: 'Event deleted successfully' };
  }

  async listAccess(eventId: string): Promise<EventAccessDto[]> {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) {
      throw new NotFoundException(`Event ${eventId} not found`);
    }

    const rows = await this.prisma.eventAccess.findMany({
      where: { eventId },
      include: {
        user: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return rows.map((row) => ({
      id: row.id,
      eventId: row.eventId,
      userId: row.userId,
      accessRole: row.accessRole,
      createdAt: row.createdAt.toISOString(),
      user: row.user,
    }));
  }

  async grantAccess(
    eventId: string,
    dto: GrantEventAccessDto,
    adminUser: UserDto,
  ): Promise<EventAccessDto> {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) {
      throw new NotFoundException(`Event ${eventId} not found`);
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase().trim() },
      select: { id: true, name: true, email: true, role: true },
    });

    if (!targetUser) {
      throw new NotFoundException(`User with email ${dto.email} not found`);
    }

    const access = await this.prisma.eventAccess.upsert({
      where: {
        eventId_userId: {
          eventId,
          userId: targetUser.id,
        },
      },
      update: {
        accessRole: dto.accessRole ?? 'VISITOR',
      },
      create: {
        eventId,
        userId: targetUser.id,
        accessRole: dto.accessRole ?? 'VISITOR',
      },
      include: {
        user: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: adminUser.id,
        action: 'EVENT_ACCESS_GRANT',
        resource: 'event_access',
        details: { eventId, targetUserId: targetUser.id },
      },
    });

    return {
      id: access.id,
      eventId: access.eventId,
      userId: access.userId,
      accessRole: access.accessRole,
      createdAt: access.createdAt.toISOString(),
      user: access.user,
    };
  }

  async revokeAccess(eventId: string, userId: string, adminUser: UserDto): Promise<{ message: string }> {
    const existing = await this.prisma.eventAccess.findUnique({
      where: { eventId_userId: { eventId, userId } },
    });
    if (!existing) {
      throw new NotFoundException('Event access record not found');
    }

    await this.prisma.eventAccess.delete({
      where: { eventId_userId: { eventId, userId } },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: adminUser.id,
        action: 'EVENT_ACCESS_REVOKE',
        resource: 'event_access',
        details: { eventId, targetUserId: userId },
      },
    });

    return { message: 'Event access revoked' };
  }

  async getDashboardStats(): Promise<DashboardStatsDto> {
    const [
      totalEvents,
      recentEvents,
      totalPhotos,
      totalDetectedFaces,
      totalPeopleGroups,
      processingJobs,
      completedJobs,
      failedJobs,
    ] = await Promise.all([
      this.prisma.event.count(),
      this.prisma.event.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { _count: { select: { accessList: true } } },
      }),
      this.prisma.photo.count(),
      this.prisma.detectedFace.count(),
      this.prisma.person.count(),
      this.prisma.processingJob.count({ where: { status: { in: ['QUEUED', 'RUNNING'] } } }),
      this.prisma.processingJob.count({ where: { status: 'COMPLETED' } }),
      this.prisma.processingJob.count({ where: { status: { in: ['FAILED', 'PARTIAL'] } } }),
    ]);

    return {
      totalEvents,
      totalPhotos,
      totalDetectedFaces,
      totalPeopleGroups,
      processingJobs,
      completedJobs,
      failedJobs,
      recentEvents: recentEvents.map((e) => this.toDto(e)),
    };
  }

  private toDto(event: {
    id: string;
    name: string;
    description: string | null;
    eventDate: Date;
    createdBy: string;
    status: 'DRAFT' | 'ACTIVE' | 'PROCESSING' | 'ARCHIVED';
    createdAt: Date;
    _count?: { accessList: number };
  }): EventDto {
    return {
      id: event.id,
      name: event.name,
      description: event.description,
      eventDate: event.eventDate.toISOString().slice(0, 10),
      createdBy: event.createdBy,
      status: event.status,
      createdAt: event.createdAt.toISOString(),
      _count: event._count ? { accessList: event._count.accessList } : undefined,
    };
  }
}
