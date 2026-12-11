import { IsDefined, IsUUID, ValidateIf } from 'class-validator';

export class AssignFaceDto {
  /** Target person id, or null to mark the face as "not this person" (excluded from clustering). */
  @IsDefined()
  @ValidateIf((_obj, value) => value !== null)
  @IsUUID()
  personId!: string | null;
}
