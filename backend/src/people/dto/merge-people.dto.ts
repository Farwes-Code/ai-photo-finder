import { IsUUID } from 'class-validator';

export class MergePeopleDto {
  @IsUUID()
  sourcePersonId!: string;

  @IsUUID()
  targetPersonId!: string;
}
