import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../../common/dto/pagination.dto.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export class BilingualNameDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 80) en!: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 80) hi!: string;
}
export class BilingualTextDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(500) en?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(500) hi?: string;
}

export class CreateCategoryDto {
  @ApiProperty({ example: 'education' }) @Transform(trim) @Matches(SLUG, { message: 'Slug: lower-case letters, numbers and hyphens' }) @MaxLength(60) slug!: string;
  @ApiProperty({ type: BilingualNameDto }) @ValidateNested() @Type(() => BilingualNameDto) name!: BilingualNameDto;
  @ApiPropertyOptional({ type: BilingualTextDto }) @IsOptional() @ValidateNested() @Type(() => BilingualTextDto) description?: BilingualTextDto;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
}
export class UpdateCategoryDto {
  @ApiPropertyOptional({ type: BilingualNameDto }) @IsOptional() @ValidateNested() @Type(() => BilingualNameDto) name?: BilingualNameDto;
  @ApiPropertyOptional({ type: BilingualTextDto }) @IsOptional() @ValidateNested() @Type(() => BilingualTextDto) description?: BilingualTextDto;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateSubcategoryDto {
  @ApiProperty() @Transform(trim) @Matches(SLUG) @MaxLength(60) slug!: string;
  @ApiProperty({ type: BilingualNameDto }) @ValidateNested() @Type(() => BilingualNameDto) name!: BilingualNameDto;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
}
export class UpdateSubcategoryDto {
  @ApiPropertyOptional({ type: BilingualNameDto }) @IsOptional() @ValidateNested() @Type(() => BilingualNameDto) name?: BilingualNameDto;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class TagQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['en', 'hi'] }) @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) q?: string;
}
export class CreateTagDto {
  @ApiProperty({ enum: ['en', 'hi'] }) @IsIn(['en', 'hi']) language!: 'en' | 'hi';
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 60) name!: string;
}
export class UpdateTagDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 60) name!: string;
}

/** A topic page: an English tag on the chosen stories, the same tag on their Hindi versions. */
export class CreateTopicDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 60) name!: string;
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('4', { each: true }) articleIds!: string[];
}
