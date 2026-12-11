import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface AiBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AiFace {
  bbox: AiBoundingBox;
  confidence: number;
  landmarks: number[][];
  embedding: number[];
}

export interface AiDetectResponse {
  width: number;
  height: number;
  faces: AiFace[];
  models_used: Record<string, string>;
  processed_at: string;
}

/**
 * Error from the internal AI service. `retryable` tells the queue worker whether
 * a retry could succeed (network/5xx/timeouts) or whether the input is bad (422).
 */
export class AiServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'AiServiceError';
  }
}

@Injectable()
export class AiClientService {
  private readonly logger = new Logger(AiClientService.name);
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(config: ConfigService) {
    this.baseUrl = config.get<string>('AI_SERVICE_URL', 'http://localhost:8000').replace(/\/$/, '');
    this.apiKey = config.get<string>('INTERNAL_API_KEY', '');
    this.timeoutMs = Number(config.get<string>('AI_REQUEST_TIMEOUT_MS', '60000'));
  }

  async detectFaces(input: { fileName: string; mimeType: string; data: Buffer }): Promise<AiDetectResponse> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(input.data)], { type: input.mimeType }), input.fileName);

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/internal/v1/detect`, {
        method: 'POST',
        headers: { 'X-Internal-Api-Key': this.apiKey },
        body: form,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new AiServiceError(`AI service unreachable: ${reason}`, 0, true);
    }

    if (!response.ok) {
      const detail = await this.readDetail(response);
      const retryable = response.status >= 500 || response.status === 429 || response.status === 408;
      this.logger.warn(`AI service returned ${response.status}: ${detail}`);
      throw new AiServiceError(detail, response.status, retryable);
    }

    return (await response.json()) as AiDetectResponse;
  }

  private async readDetail(response: Response): Promise<string> {
    try {
      const body = (await response.json()) as { detail?: string };
      return body.detail ?? `AI service error (${response.status})`;
    } catch {
      return `AI service error (${response.status})`;
    }
  }
}
