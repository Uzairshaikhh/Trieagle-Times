import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDate, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUrl, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { APPLICATION_STATUSES, EMPLOYMENT_TYPES, type ApplicationStatusKey, type EmploymentTypeKey } from '@trieagle/shared';
import { PageQueryDto } from '../../common/dto/pagination.dto.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() || null : value);
const intOrNull = ({ value }: { value: unknown }) => (value === '' || value === null || value === undefined ? null : Number(value));

export class JobPostDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(3, 140) title!: string;
  @ApiPropertyOptional({ enum: ['en', 'hi'] }) @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) department?: string | null;
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 120) location!: string;
  @ApiProperty({ enum: EMPLOYMENT_TYPES }) @IsIn(EMPLOYMENT_TYPES as unknown as string[]) employmentType!: EmploymentTypeKey;
  @ApiPropertyOptional() @IsOptional() @Transform(intOrNull) @IsInt() @Min(0) @Max(50) experienceMinYears?: number | null;
  @ApiPropertyOptional() @IsOptional() @Transform(intOrNull) @IsInt() @Min(0) @Max(50) experienceMaxYears?: number | null;
  @ApiPropertyOptional() @IsOptional() @Transform(intOrNull) @IsInt() @Min(1) @Max(500) positions?: number | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) salaryRange?: string | null;
  @ApiProperty() @Transform(trim) @IsString() @Length(30, 12000) description!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(6000) requirements?: string | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() applicationDeadline?: Date | null;
}

export class UpdateJobPostDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(3, 140) title?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) department?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 120) location?: string;
  @ApiPropertyOptional({ enum: EMPLOYMENT_TYPES }) @IsOptional() @IsIn(EMPLOYMENT_TYPES as unknown as string[]) employmentType?: EmploymentTypeKey;
  @ApiPropertyOptional() @IsOptional() @Transform(intOrNull) @IsInt() @Min(0) @Max(50) experienceMinYears?: number | null;
  @ApiPropertyOptional() @IsOptional() @Transform(intOrNull) @IsInt() @Min(0) @Max(50) experienceMaxYears?: number | null;
  @ApiPropertyOptional() @IsOptional() @Transform(intOrNull) @IsInt() @Min(1) @Max(500) positions?: number | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) salaryRange?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(30, 12000) description?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(6000) requirements?: string | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() applicationDeadline?: Date | null;
}

export class JobQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsIn(['DRAFT', 'OPEN', 'CLOSED', 'ARCHIVED']) status?: 'DRAFT' | 'OPEN' | 'CLOSED' | 'ARCHIVED';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) q?: string;
}

export class ApplicationQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') jobPostId?: string;
  @ApiPropertyOptional({ enum: APPLICATION_STATUSES }) @IsOptional() @IsIn(APPLICATION_STATUSES as unknown as string[]) status?: ApplicationStatusKey;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) q?: string;
}

export class ApplicationStatusDto {
  @ApiProperty({ enum: APPLICATION_STATUSES }) @IsIn(APPLICATION_STATUSES as unknown as string[]) status!: ApplicationStatusKey;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(1000) note?: string | null;
}

export class ApplicationNotesDto {
  @ApiProperty() @Transform(trimNull) @IsString() @MaxLength(5000) internalNotes!: string | null;
}

/** Public application form (multipart fields). Every value arrives as a string. */
export class ApplyDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 120) fullName!: string;
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() @MaxLength(254) email!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @Matches(/^[+\d][\d\s-]{6,18}$/, { message: 'Enter a valid phone number' }) phone?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) city?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(intOrNull) @IsInt() @Min(0) @Max(60) experienceYears?: number | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(120) currentRole?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'Portfolio link must start with https://' }) @MaxLength(300) portfolioUrl?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(5000) coverLetter?: string | null;
  @ApiProperty({ description: 'Must be "true": consent to processing under the privacy notice' }) @IsIn(['true']) consent!: 'true';
  @ApiProperty() @IsString() @MaxLength(60) noticeVersion!: string;
  /** Honeypot: hidden from people, filled in by bots. */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) website?: string;
}

export class CareersSettingsDto {
  @ApiProperty({ minimum: 1, maximum: 36 }) @IsInt() @Min(1) @Max(36) retentionMonths!: number;
}
