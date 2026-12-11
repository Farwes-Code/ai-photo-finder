import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';

export class GrantEventAccessDto {
  @ApiProperty({ example: 'visitor@aiphotofinder.local' })
  @IsEmail()
  email!: string;

  @ApiPropertyOptional({ example: 'VISITOR' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  accessRole?: string;
}
