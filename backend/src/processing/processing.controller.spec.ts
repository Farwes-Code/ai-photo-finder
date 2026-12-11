import { Test, TestingModule } from '@nestjs/testing';
import type { UserDto } from '@ai-photo-finder/shared';
import { ProcessingController } from './processing.controller';
import { ProcessingService } from './processing.service';

describe('ProcessingController', () => {
  let controller: ProcessingController;
  let service: jest.Mocked<ProcessingService>;

  const admin: UserDto = {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'Admin',
    email: 'admin@aiphotofinder.local',
    role: 'ADMIN',
    createdAt: new Date().toISOString(),
  };
  const eventId = '33333333-3333-3333-3333-333333333333';
  const jobId = '44444444-4444-4444-4444-444444444444';

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProcessingController],
      providers: [
        {
          provide: ProcessingService,
          useValue: {
            startEventProcessing: jest.fn(),
            getJob: jest.fn(),
            retryJob: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get(ProcessingController);
    service = module.get(ProcessingService);
  });

  it('delegates start with the force flag', async () => {
    service.startEventProcessing.mockResolvedValue({ id: jobId } as never);
    await controller.startProcessing(eventId, { force: true }, admin);
    expect(service.startEventProcessing).toHaveBeenCalledWith(eventId, { force: true }, admin);
  });

  it('defaults to an empty options object when no body is sent', async () => {
    service.startEventProcessing.mockResolvedValue({ id: jobId } as never);
    await controller.startProcessing(eventId, undefined as never, admin);
    expect(service.startEventProcessing).toHaveBeenCalledWith(eventId, {}, admin);
  });

  it('delegates status and retry', async () => {
    service.getJob.mockResolvedValue({ id: jobId } as never);
    service.retryJob.mockResolvedValue({ id: jobId } as never);
    await controller.getJob(jobId, admin);
    await controller.retryJob(jobId, admin);
    expect(service.getJob).toHaveBeenCalledWith(jobId, admin);
    expect(service.retryJob).toHaveBeenCalledWith(jobId, admin);
  });
});
