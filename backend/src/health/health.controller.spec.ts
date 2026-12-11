import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import type { SystemHealthResponse } from '@ai-photo-finder/shared';

describe('HealthController', () => {
  let controller: HealthController;

  const mockHealthResponse: SystemHealthResponse = {
    status: 'ok',
    service: 'ai-photo-finder-backend',
    timestamp: new Date().toISOString(),
    dependencies: {
      database: { status: 'ok', latencyMs: 5, message: 'PostgreSQL + pgvector ready' },
      redis: { status: 'ok', latencyMs: 2, message: 'Redis PONG' },
      aiService: { status: 'ok', latencyMs: 8, message: 'Connected (FastAPI)' },
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: HealthService,
          useValue: {
            getSystemHealth: jest.fn().mockResolvedValue(mockHealthResponse),
          },
        },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('should return system health status', async () => {
    const result = await controller.getHealth();
    expect(result.status).toBe('ok');
    expect(result.service).toBe('ai-photo-finder-backend');
    expect(result.dependencies.database.status).toBe('ok');
    expect(result.dependencies.redis.status).toBe('ok');
    expect(result.dependencies.aiService.status).toBe('ok');
  });
});
