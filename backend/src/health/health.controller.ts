import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { SystemHealthResponse } from '@ai-photo-finder/shared';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Check system and dependency health (PostgreSQL, Redis, AI Service)' })
  @ApiResponse({ status: 200, description: 'Health status returned' })
  async getHealth(): Promise<SystemHealthResponse> {
    return this.healthService.getSystemHealth();
  }
}
