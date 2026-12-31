import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsBoolean, IsDate, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, MaxLength, Min, Matches, IsArray, ValidateNested } from 'class-validator';
import { ARTICLE_ACTIONS, ARTICLE_STATUSES, type ArticleAction, type ArticleStatusKey } from '@trieagle/shared';
import { PageQueryDto } from '../../common/dto/pagination.dto.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);
const nfc = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() : value);

export class CreateArticleDto {
  @ApiProperty({ enum: ['en', 'hi'] }) @IsIn(['en', 'hi']) language!: 'en' | 'hi';
  @ApiProperty() @Transform(nfc) @IsString() @Length(1, 300) headline!: string;
  @ApiProperty() @IsUUID('4') categoryId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') reporterId?: string;
  @ApiPropertyOptional({ description: 'Link as the other-language version of this article (never auto-translated)' })
  @IsOptional() @IsUUID('4') counterpartOf?: string;
}

export class UpdateArticleDto {
  @ApiProperty({ description: 'Version the client edited; a mismatch returns 409 instead of overwriting newer work' })
  @IsInt() @Min(1) expectedVersion!: number;
  @ApiPropertyOptional() @IsOptional() @Transform(nfc) @IsString() @Length(1, 300) headline?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(400) subheadline?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(1000) summary?: string | null;
  @ApiPropertyOptional({ description: 'TipTap/ProseMirror JSON document' }) @IsOptional() @IsObject() body?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(120) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') featuredMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(1000) featuredCaption?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(200) featuredCredit?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') reporterId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') subcategoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(120) seoTitle?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(320) seoDescription?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(4000) editorialNotes?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isBreaking?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFeatured?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isSponsored?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(120) sponsorLabel?: string | null;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @ArrayUnique() @ArrayMaxSize(20) @IsUUID('4', { each: true }) tagIds?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @ArrayUnique() @ArrayMaxSize(50) @IsUUID('4', { each: true }) editionIds?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @ArrayUnique() @ArrayMaxSize(8) @IsUUID('4', { each: true }) relatedIds?: string[];
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(300) changeSummary?: string | null;
  /** The day the reported incident happened (YYYY-MM-DD; null clears it). Shown instead of the publishing date. */
  @ApiPropertyOptional({ example: '2026-12-05', nullable: true }) @IsOptional() @Transform(({ value }) => (value === '' ? null : value)) @Matches(/^\d{4}-\d{2}-\d{2}$/) incidentDate?: string | null;
  /** More photos shown after the story, in order. */
  @ApiPropertyOptional({ type: [Object] }) @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => ArticlePhotoDto) photos?: ArticlePhotoDto[];
}

export class ArticlePhotoDto {
  @ApiProperty() @IsUUID('4') mediaId!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(300) caption?: string | null;
}

export class TransitionDto {
  @ApiProperty({ enum: ARTICLE_ACTIONS }) @IsIn(ARTICLE_ACTIONS as unknown as string[]) action!: ArticleAction;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) comment?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() scheduledFor?: Date;
  /** Publish: the date and time shown to readers (past dates allowed, e.g. older news added now). */
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() publishedAt?: Date;
}
export class PublishedAtDto {
  @ApiProperty() @Type(() => Date) @IsDate() publishedAt!: Date;
}

export class CorrectionDto {
  @ApiProperty({ enum: ['CORRECTION', 'CLARIFICATION', 'UPDATE', 'RIGHT_OF_REPLY'] })
  @IsIn(['CORRECTION', 'CLARIFICATION', 'UPDATE', 'RIGHT_OF_REPLY']) kind!: 'CORRECTION' | 'CLARIFICATION' | 'UPDATE' | 'RIGHT_OF_REPLY';
  @ApiProperty() @Transform(trim) @IsString() @Length(10, 2000) note!: string;
}

export class RestoreVersionDto {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
}

export class ArticleQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ARTICLE_STATUSES }) @IsOptional() @IsIn(ARTICLE_STATUSES as unknown as string[]) status?: ArticleStatusKey;
  @ApiPropertyOptional({ enum: ['en', 'hi'] }) @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') reporterId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) q?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() mine?: boolean;
  @ApiPropertyOptional({ enum: ['updated', 'published', 'created'] }) @IsOptional() @IsIn(['updated', 'published', 'created']) sort?: 'updated' | 'published' | 'created';
  /** Date filter (India time, inclusive): YYYY-MM-DD. */
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @ApiPropertyOptional({ enum: ['published', 'created', 'updated'] }) @IsOptional() @IsIn(['published', 'created', 'updated']) dateField?: 'published' | 'created' | 'updated';
}

export class SimilarItemDto {
  @ApiProperty() @IsString() @MaxLength(300) headline!: string;
  /** Sub-heading, summary and (the start of) the story text, as far as written. */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20000) text?: string;
  /** The story itself, when checking one that already exists. */
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') excludeId?: string;
}
export class SimilarQueryDto {
  @ApiPropertyOptional({ enum: ['en', 'hi'] }) @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @ApiProperty({ type: [SimilarItemDto] }) @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => SimilarItemDto) items!: SimilarItemDto[];
}
