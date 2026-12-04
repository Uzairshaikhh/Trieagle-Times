import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);
const LANG = ['en', 'hi'] as const;
const KIND = ['STANDARD', 'SHORT'] as const;

/** Starts a resumable upload. Either a new video (language + kind) or a replacement file for `videoId`. */
export class InitUploadDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 255) fileName!: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) sizeBytes!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) mimeType?: string;
  @ApiPropertyOptional({ enum: LANG }) @IsOptional() @IsIn(LANG as unknown as string[]) language?: 'en' | 'hi';
  @ApiPropertyOptional({ enum: KIND }) @IsOptional() @IsIn(KIND as unknown as string[]) kind?: 'STANDARD' | 'SHORT';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') videoId?: string;
}

/** Editable metadata (all optional on update). */
export class VideoMetaDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(3, 200) title?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(5000) description?: string | null;
  @ApiPropertyOptional({ enum: KIND }) @IsOptional() @IsIn(KIND as unknown as string[]) kind?: 'STANDARD' | 'SHORT';
  @ApiPropertyOptional() @IsOptional() @IsBoolean() alsoShort?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') editionId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') reporterId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(120) location?: string | null;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(60, { each: true }) tags?: string[];
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(300) copyright?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(300) sourceInfo?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) seoTitle?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(200) seoDescription?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isListed?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFeatured?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isBreaking?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') thumbnailMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(86400) durationSec?: number | null;
}

/** A video hosted on YouTube or Vimeo. */
export class ExternalVideoDto extends VideoMetaDto {
  @ApiProperty({ enum: LANG }) @IsIn(LANG as unknown as string[]) language!: 'en' | 'hi';
  @ApiPropertyOptional({ description: 'YouTube or Vimeo link' }) @IsOptional() @Transform(trim) @IsString() @MaxLength(400) url?: string;
  /** Older clients: a YouTube link or id (same as `url`). */
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(400) youtube?: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(3, 200) declare title: string;
}

export const VIDEO_ACTIONS = ['submit', 'approve', 'reject', 'schedule', 'publish', 'unpublish', 'archive', 'restore'] as const;
export type VideoAction = (typeof VIDEO_ACTIONS)[number];
export class VideoTransitionDto {
  @ApiProperty({ enum: VIDEO_ACTIONS }) @IsIn(VIDEO_ACTIONS as unknown as string[]) action!: VideoAction;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(2000) note?: string | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() scheduledAt?: Date;
}

export class VideoListQuery {
  @IsOptional() @IsIn(LANG as unknown as string[]) language?: 'en' | 'hi';
  @IsOptional() @IsIn(['STANDARD', 'SHORT', 'shorts']) kind?: string;
  @IsOptional() @IsString() @MaxLength(30) status?: string;
  @IsOptional() @IsString() @MaxLength(20) processing?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}
