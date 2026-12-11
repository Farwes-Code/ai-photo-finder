import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

export const MAX_ZIP_PHOTOS = 2000;

export class CreateZipDto {
  @IsUUID()
  eventId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ZIP_PHOTOS)
  @IsUUID('all', { each: true })
  photoIds!: string[];
}
