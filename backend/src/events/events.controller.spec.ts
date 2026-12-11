import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { EventDto, UserDto } from '@ai-photo-finder/shared';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';

describe('EventsController', () => {
  let controller: EventsController;
  let eventsService: jest.Mocked<EventsService>;

  const adminUser: UserDto = {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'System Admin',
    email: 'admin@aiphotofinder.local',
    role: 'ADMIN',
    createdAt: new Date().toISOString(),
  };

  const visitorUser: UserDto = {
    id: '22222222-2222-2222-2222-222222222222',
    name: 'Visitor',
    email: 'visitor@aiphotofinder.local',
    role: 'USER',
    createdAt: new Date().toISOString(),
  };

  const sampleEvent: EventDto = {
    id: '33333333-3333-3333-3333-333333333333',
    name: 'Annual Gala',
    description: 'Company gala photos',
    eventDate: '2026-12-01',
    createdBy: adminUser.id,
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventsController],
      providers: [
        {
          provide: EventsService,
          useValue: {
            create: jest.fn(),
            findAll: jest.fn(),
            findOne: jest.fn(),
            update: jest.fn(),
            remove: jest.fn(),
            listAccess: jest.fn(),
            grantAccess: jest.fn(),
            revokeAccess: jest.fn(),
            getDashboardStats: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<EventsController>(EventsController);
    eventsService = module.get(EventsService);
  });

  it('should create an event as admin', async () => {
    eventsService.create.mockResolvedValue(sampleEvent);

    const result = await controller.create(
      { name: 'Annual Gala', description: 'Company gala photos', eventDate: '2026-12-01' },
      adminUser,
    );

    expect(result.id).toBe(sampleEvent.id);
    expect(result.name).toBe('Annual Gala');
  });

  it('should list events for user', async () => {
    eventsService.findAll.mockResolvedValue([sampleEvent]);

    const result = await controller.findAll(visitorUser);
    expect(result).toHaveLength(1);
    expect(eventsService.findAll).toHaveBeenCalledWith(visitorUser);
  });

  it('should enforce event access on findOne', async () => {
    eventsService.findOne.mockRejectedValue(
      new ForbiddenException('You do not have access to this event'),
    );

    await expect(controller.findOne(sampleEvent.id, visitorUser)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
