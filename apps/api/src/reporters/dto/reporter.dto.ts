import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

export class CreateReporterDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 80) displayNameEn!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(1, 80) displayNameHi?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(80) designation?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(80) beat?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsIn(['REPORTER', 'EDITOR', 'PHOTOGRAPHER', 'VIDEOGRAPHER', 'CONTRIBUTOR']) profileType?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(60, { each: true }) regions?: string[];
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(1500) bioEn?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(1500) bioHi?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') userId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') photoMediaId?: string | null;
}
export class UpdateReporterDto extends CreateReporterDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 80) declare displayNameEn: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
