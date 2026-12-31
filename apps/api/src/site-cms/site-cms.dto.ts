import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { SITE_PAGE_KEYS } from '@trieagle/shared';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() || null : value);
const LANG = ['en', 'hi'] as const;

export class SlotDto {
  @ApiProperty({ enum: LANG }) @IsIn(LANG as unknown as string[]) language!: 'en' | 'hi';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') editionId?: string | null;
  @ApiProperty({ enum: ['LEAD', 'SUPPORTING', 'BREAKING', 'SPECIAL_COVERAGE'] }) @IsIn(['LEAD', 'SUPPORTING', 'BREAKING', 'SPECIAL_COVERAGE']) zone!: 'LEAD' | 'SUPPORTING' | 'BREAKING' | 'SPECIAL_COVERAGE';
  @ApiProperty() @IsUUID('4') articleId!: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(99) position?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date | null;
}
export class SlotUpdateDto {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(99) position?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date | null;
}
export class SectionItemDto {
  @ApiProperty({ enum: ['CATEGORY', 'TAG', 'LATEST', 'BIG_NEWS', 'VIDEOS', 'SHORT_VIDEOS', 'PHOTOS', 'REGIONAL', 'STATE', 'OPINION'] })
  @IsIn(['CATEGORY', 'TAG', 'LATEST', 'BIG_NEWS', 'VIDEOS', 'SHORT_VIDEOS', 'PHOTOS', 'REGIONAL', 'STATE', 'OPINION']) type!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') tagId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) title?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsIn(['lead-list', 'grid', 'strip', 'text', 'desk']) layout?: string;
  @ApiProperty() @IsBoolean() isVisible!: boolean;
}
export class SectionsDto {
  @ApiProperty({ enum: LANG }) @IsIn(LANG as unknown as string[]) language!: 'en' | 'hi';
  @ApiProperty({ type: [SectionItemDto] }) @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => SectionItemDto) sections!: SectionItemDto[];
}
export class TopicDto {
  @ApiProperty({ enum: LANG }) @IsIn(LANG as unknown as string[]) language!: 'en' | 'hi';
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 60) label!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') tagId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(100) query?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(999) sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date | null;
}
export class VideoDto {
  @ApiProperty({ enum: LANG }) @IsIn(LANG as unknown as string[]) language!: 'en' | 'hi';
  @ApiProperty({ enum: ['STANDARD', 'SHORT'] }) @IsIn(['STANDARD', 'SHORT']) kind!: 'STANDARD' | 'SHORT';
  @ApiProperty() @Transform(trim) @IsString() @Length(3, 200) title!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(2000) description?: string | null;
  @ApiProperty({ description: 'YouTube link or video id' }) @Transform(trim) @IsString() @MaxLength(300) youtube!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') thumbnailMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(36000) durationSec?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFeatured?: boolean;
}
export class VideoUpdateDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(3, 200) title?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(2000) description?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(300) youtube?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['STANDARD', 'SHORT']) kind?: 'STANDARD' | 'SHORT';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') thumbnailMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(36000) durationSec?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFeatured?: boolean;
}
export class GalleryDto {
  @ApiProperty({ enum: LANG }) @IsIn(LANG as unknown as string[]) language!: 'en' | 'hi';
  @ApiProperty({ enum: ['GALLERY', 'STORY'] }) @IsIn(['GALLERY', 'STORY']) kind!: 'GALLERY' | 'STORY';
  @ApiProperty() @Transform(trim) @IsString() @Length(3, 200) title!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(1000) summary?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFeatured?: boolean;
}
export class GalleryUpdateDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(3, 200) title?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(1000) summary?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsIn(['GALLERY', 'STORY']) kind?: 'GALLERY' | 'STORY';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFeatured?: boolean;
}
export class GalleryItemDto {
  @ApiProperty() @IsUUID('4') mediaId!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(1000) caption?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(200) credit?: string | null;
}
export class GalleryItemsDto {
  @ApiProperty({ type: [GalleryItemDto] }) @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => GalleryItemDto) items!: GalleryItemDto[];
}
export class StaticPageDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 120) title!: string;
  @ApiProperty() @IsObject() body!: Record<string, unknown>;
  @ApiProperty({ enum: ['DRAFT', 'PUBLISHED'] }) @IsIn(['DRAFT', 'PUBLISHED']) status!: 'DRAFT' | 'PUBLISHED';
  /** Legal pages: the publisher confirms the text was reviewed by its legal adviser (required to publish). */
  @ApiPropertyOptional() @IsOptional() @IsBoolean() legalReviewConfirmed?: boolean;
  /** Who reviewed it and when (e.g. "Adv. A. Sharma, 3 Dec 2026"). Required with the confirmation. */
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(300) legalReviewNote?: string | null;
}
/** Contact details shown on the website pages (Settings → Contact details). */
export class SiteContactDto {
  @ApiProperty({ description: 'Field key → value; empty clears the field' }) @IsObject() values!: Record<string, string | null>;
}
export const STATIC_PAGE_KEYS = SITE_PAGE_KEYS;
export const pageKeyPattern = new RegExp(`^(${STATIC_PAGE_KEYS.join('|')})$`);
export class PageKeyGuard {
  @Matches(pageKeyPattern) key!: string;
}

/** Disclaimer and "stay connected" block after every story (validated in the service). */
export class ArticleFooterDto {
  @ApiProperty() @IsObject() en!: Record<string, unknown>;
  @ApiProperty() @IsObject() hi!: Record<string, unknown>;
}
