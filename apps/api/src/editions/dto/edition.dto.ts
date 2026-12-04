import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

export class CreateEditionDto {
  @ApiProperty() @IsUUID('4') publicationId!: string;
  @ApiProperty({ example: 'mumbai' }) @Transform(trim) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, { message: 'Slug: lower-case letters, numbers and hyphens' }) @MaxLength(60) slug!: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 80) name!: string;
  @ApiProperty({ enum: ['NATIONAL', 'REGIONAL', 'CITY', 'SPECIAL'] }) @IsIn(['NATIONAL', 'REGIONAL', 'CITY', 'SPECIAL']) type!: 'NATIONAL' | 'REGIONAL' | 'CITY' | 'SPECIAL';
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) city?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) region?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) state?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
}
export class UpdateEditionDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 80) name?: string;
  @ApiPropertyOptional({ enum: ['NATIONAL', 'REGIONAL', 'CITY', 'SPECIAL'] }) @IsOptional() @IsIn(['NATIONAL', 'REGIONAL', 'CITY', 'SPECIAL']) type?: 'NATIONAL' | 'REGIONAL' | 'CITY' | 'SPECIAL';
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) city?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) region?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) state?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
