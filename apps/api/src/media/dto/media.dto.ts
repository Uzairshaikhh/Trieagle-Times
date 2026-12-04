import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/dto/pagination.dto.js';

export const ASSET_TYPES = ['PHOTO', 'GRAPHIC', 'INFOGRAPHIC', 'LOGO', 'THUMBNAIL', 'DOCUMENT', 'AUDIO'] as const;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

export class MediaMetadataDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(500) altTextEn?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(500) altTextHi?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) captionEn?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) captionHi?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(200) credit?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(500) sourceAttribution?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') folderId?: string | null;
  @ApiPropertyOptional({ enum: ASSET_TYPES }) @IsOptional() @IsIn([...ASSET_TYPES, null]) assetType?: string | null;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.split(',').map((t: string) => t.trim()).filter(Boolean) : value)) @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(60, { each: true }) tags?: string[];
  @ApiPropertyOptional() @IsOptional() @IsIn(['en', 'hi', null]) language?: 'en' | 'hi' | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') reporterId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') editionId?: string | null;
}

export class MoveMediaDto {
  @ApiPropertyOptional({ type: [String] }) @IsArray() @ArrayMaxSize(200) @IsUUID('4', { each: true }) ids!: string[];
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') folderId?: string | null;
}

export class FolderDto {
  @ApiPropertyOptional() @Transform(trim) @IsString() @MaxLength(80) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') parentId?: string | null;
}

export class MediaQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['IMAGE', 'PDF', 'AUDIO'] }) @IsOptional() @IsIn(['IMAGE', 'PDF', 'AUDIO']) kind?: 'IMAGE' | 'PDF' | 'AUDIO';
  /** A folder id, or "none" for files not in any folder. */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) folder?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn([...ASSET_TYPES]) assetType?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) tag?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') reporterId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') editionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() mine?: boolean;
}
