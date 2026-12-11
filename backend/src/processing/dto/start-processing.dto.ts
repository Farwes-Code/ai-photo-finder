import { IsBoolean, IsOptional } from 'class-validator';

export class StartProcessingDto {
  /** When true, re-detect faces in every photo, including ones already completed. */
  @IsOptional()
  @IsBoolean()
  force?: boolean;
}
