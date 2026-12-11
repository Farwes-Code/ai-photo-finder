import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DependencyHealth, ServiceStatus, SystemHealthResponse } from '@ai-photo-finder/shared';
import Redis from 'ioredis';
import { Pool } from 'pg';

@Injectable()
export class HealthService {
  constructor(private readonly configService: ConfigService) {}

  async getSystemHealth(): Promise<SystemHealthResponse> {
    const [database, redis, aiService] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
      this.checkAiService(),
    ]);

    const statuses = [database.status, redis.status, aiService.status];
    let overallStatus: ServiceStatus = 'ok';
    if (statuses.some((s) => s === 'down')) {
      overallStatus = 'degraded';
    }

    return {
      status: overallStatus,
      service: 'ai-photo-finder-backend',
      timestamp: new Date().toISOString(),
      dependencies: {
        database,
        redis,
        aiService,
      },
    };
  }

  private async checkDatabase(): Promise<DependencyHealth> {
    const databaseUrl = this.configService.get<string>('DATABASE_URL');
    if (!databaseUrl) {
      return { status: 'down', message: 'DATABASE_URL not configured' };
    }

    const start = Date.now();
    const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2500 });
    try {
      const result = await pool.query<{ extname: string }>(
        "SELECT extname FROM pg_extension WHERE extname = 'vector'",
      );
      const hasPgVector = result.rows.length > 0;
      return {
        status: hasPgVector ? 'ok' : 'degraded',
        latencyMs: Date.now() - start,
        message: hasPgVector ? 'PostgreSQL + pgvector ready' : 'pgvector extension not enabled',
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Date.now() - start,
        message: error instanceof Error ? error.message : 'Database connection failed',
      };
    } finally {
      await pool.end().catch(() => undefined);
    }
  }

  private async checkRedis(): Promise<DependencyHealth> {
    const host = this.configService.get<string>('REDIS_HOST', 'localhost');
    const port = this.configService.get<number>('REDIS_PORT', 6379);
    const password = this.configService.get<string>('REDIS_PASSWORD') || undefined;

    const start = Date.now();
    const client = new Redis({
      host,
      port,
      password,
      connectTimeout: 2500,
      maxRetriesPerRequest: 0,
      lazyConnect: true,
    });

    try {
      await client.connect();
      const pong = await client.ping();
      return {
        status: pong === 'PONG' ? 'ok' : 'degraded',
        latencyMs: Date.now() - start,
        message: `Redis ${pong}`,
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Date.now() - start,
        message: error instanceof Error ? error.message : 'Redis connection failed',
      };
    } finally {
      client.disconnect();
    }
  }

  private async checkAiService(): Promise<DependencyHealth> {
    const aiServiceUrl = this.configService.get<string>('AI_SERVICE_URL', 'http://localhost:8000');
    const internalApiKey = this.configService.get<string>('INTERNAL_API_KEY', '');

    const start = Date.now();
    try {
      const response = await fetch(`${aiServiceUrl}/internal/v1/status`, {
        method: 'GET',
        headers: {
          'X-Internal-Api-Key': internalApiKey,
        },
        signal: AbortSignal.timeout(3000),
      });

      if (!response.ok) {
        return {
          status: 'down',
          latencyMs: Date.now() - start,
          message: `AI service returned HTTP ${response.status}`,
        };
      }

      const payload = (await response.json()) as { status?: string; framework?: string };
      return {
        status: payload.status === 'ok' ? 'ok' : 'degraded',
        latencyMs: Date.now() - start,
        message: payload.framework ? `Connected (${payload.framework})` : 'Connected',
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Date.now() - start,
        message: error instanceof Error ? error.message : 'AI service unreachable',
      };
    }
  }
}
