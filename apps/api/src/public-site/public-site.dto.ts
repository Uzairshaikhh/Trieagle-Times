import { GRIEVANCE_CATEGORIES, type GrievanceCategory } from '@trieagle/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, IsUrl, IsUUID, Length, Matches, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() || null : value);

export class PageViewDto {
  @ApiProperty() @IsString() @MaxLength(400) @Matches(/^\/[a-z]{2,3}(\/|$)/) path!: string;
  /** en, hi, or a switched-on translated website language. */
  @ApiProperty() @Matches(/^[a-z]{2,3}$/) language!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') articleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) @Matches(/^[a-z0-9-]+$/) section?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) @Matches(/^[a-z0-9-]+$/) edition?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) referrer?: string;
}

export class GrievanceDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 120) name!: string;
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() @MaxLength(254) email!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @Matches(/^[+\d][\d\s-]{6,18}$/) phone?: string | null;
  @ApiProperty() @Transform(trim) @IsString() @Length(5, 200) subject!: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(20, 5000) details!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) @MaxLength(500) relatedUrl?: string | null;
  @ApiPropertyOptional({ enum: GRIEVANCE_CATEGORIES }) @IsOptional() @IsIn(GRIEVANCE_CATEGORIES as unknown as string[]) category?: GrievanceCategory;
  @ApiProperty() @IsIn([true, 'true']) consent!: true | 'true';
  /** Honeypot */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) website?: string;
}

export class AdEventDto {
  @ApiProperty() @IsUUID('4') bookingId!: string;
  @ApiProperty({ enum: ['view', 'click'] }) @IsIn(['view', 'click']) type!: 'view' | 'click';
  @ApiProperty({ enum: ['en', 'hi'] }) @IsIn(['en', 'hi']) language!: 'en' | 'hi';
}
