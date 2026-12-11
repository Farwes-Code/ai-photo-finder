import { ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class SplitPersonDto {
  @IsUUID()
  personId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  faceIds!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(255)
  displayName?: string;
}
