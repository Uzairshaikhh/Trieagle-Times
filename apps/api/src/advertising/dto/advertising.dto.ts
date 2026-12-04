import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDate,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PageQueryDto } from '../../common/dto/pagination.dto.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);
const upperNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() || null : value);
/** Rupee amounts travel as strings ("1234.50") to avoid floating-point loss. */
const MONEY = /^\d{1,11}(\.\d{1,2})?$/;

export const AD_TYPES = ['FRONT_PAGE', 'BACK_PAGE', 'INSIDE_DISPLAY', 'CLASSIFIED', 'BUSINESS', 'SPONSORED_CONTENT', 'WEBSITE_BANNER', 'SPECIAL_EDITION'] as const;
type AdTypeKey = (typeof AD_TYPES)[number];

// ── Advertisers ───────────────────────────────────────────────
export class AdvertiserDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 160) companyName!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(120) contactPerson?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsEmail() @MaxLength(254) email?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @Matches(/^[+\d][\d\s-]{6,18}$/, { message: 'Enter a valid phone number' }) phone?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(200) addressLine1?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(200) addressLine2?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) city?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) state?: string | null;
  @ApiPropertyOptional({ description: 'GST state code, e.g. 27 for Maharashtra (derived from GSTIN when given)' })
  @IsOptional() @Transform(trimNull) @Matches(/^\d{2}$/) stateCode?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @Matches(/^\d{6}$/, { message: 'PIN code must be 6 digits' }) postalCode?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(upperNull) @IsString() @MaxLength(15) gstin?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(upperNull) @IsString() @MaxLength(10) pan?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(160) billingName?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsEmail() @MaxLength(254) billingEmail?: string | null;
  @ApiPropertyOptional({ enum: ['ACTIVE', 'ON_HOLD', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'ON_HOLD', 'INACTIVE']) status?: 'ACTIVE' | 'ON_HOLD' | 'INACTIVE';
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(4000) notes?: string | null;
}
export class UpdateAdvertiserDto extends AdvertiserDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 160) declare companyName: string;
}
export class AdvertiserQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['ACTIVE', 'ON_HOLD', 'INACTIVE']) status?: 'ACTIVE' | 'ON_HOLD' | 'INACTIVE';
}

// ── Rate cards ────────────────────────────────────────────────
export class RateCardDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 120) name!: string;
  @ApiProperty() @IsUUID('4') publicationId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') editionId?: string | null;
  @ApiProperty({ enum: AD_TYPES }) @IsIn(AD_TYPES as unknown as string[]) adType!: AdTypeKey;
  @ApiProperty({ enum: ['COLOUR', 'BLACK_WHITE'] }) @IsIn(['COLOUR', 'BLACK_WHITE']) colorMode!: 'COLOUR' | 'BLACK_WHITE';
  @ApiPropertyOptional({ enum: ['FRONT', 'NATIONAL_STATE', 'CITY_REGIONAL', 'BACK', 'INSIDE'] }) @IsOptional() @IsIn(['FRONT', 'NATIONAL_STATE', 'CITY_REGIONAL', 'BACK', 'INSIDE']) pageRole?: string | null;
  @ApiPropertyOptional({ example: '250.00' }) @IsOptional() @Matches(MONEY) ratePerColumnCm?: string | null;
  @ApiPropertyOptional({ example: '15000.00' }) @IsOptional() @Matches(MONEY) flatRate?: string | null;
  @ApiProperty({ example: 5 }) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(28) gstRatePercent!: number;
  @ApiProperty() @Type(() => Date) @IsDate() effectiveFrom!: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() effectiveTo?: Date | null;
}
export class UpdateRateCardDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 120) name?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() effectiveTo?: Date | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

// ── Bookings ──────────────────────────────────────────────────
export class CreateBookingDto {
  @ApiProperty() @IsUUID('4') advertiserId!: string;
  @ApiProperty({ enum: ['PRINT', 'WEB'] }) @IsIn(['PRINT', 'WEB']) channel!: 'PRINT' | 'WEB';
  @ApiProperty({ enum: AD_TYPES }) @IsIn(AD_TYPES as unknown as string[]) adType!: AdTypeKey;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') editionId?: string;
  @ApiPropertyOptional({ type: [String], description: 'Print: one booking per date (YYYY-MM-DD); several dates create a linked repeat series' })
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @ArrayUnique() @Matches(/^\d{4}-\d{2}-\d{2}$/, { each: true }) publishDates?: string[];
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() webStartAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() webEndAt?: Date;
  @ApiPropertyOptional({ example: 'home-top-banner' }) @IsOptional() @Transform(trimNull) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/) @MaxLength(60) webSlot?: string | null;
  @ApiPropertyOptional({ description: 'Website ads: https landing page' }) @IsOptional() @Transform(trimNull) @Matches(/^https:\/\/[^\s<>"]{3,490}$/, { message: 'Click-through link must be an https:// address' }) clickUrl?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(64) pageNumber?: number | null;
  @ApiPropertyOptional({ example: 'front-bottom-strip' }) @IsOptional() @Transform(trimNull) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/) @MaxLength(60) placement?: string | null;
  @ApiPropertyOptional({ description: 'Whole newspaper columns' }) @IsOptional() @IsInt() @Min(1) @Max(12) widthColumns?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(60) heightCm?: number | null;
  @ApiPropertyOptional({ enum: ['COLOUR', 'BLACK_WHITE'] }) @IsOptional() @IsIn(['COLOUR', 'BLACK_WHITE']) colorMode?: 'COLOUR' | 'BLACK_WHITE' | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') rateCardId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(MONEY) ratePerColumnCm?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(MONEY) flatRate?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) discountPercent?: number | null;
  @ApiPropertyOptional() @IsOptional() @Matches(MONEY) discountAmount?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(28) gstRatePercent?: number;
  @ApiPropertyOptional({ enum: ['ENQUIRY', 'RESERVED'] }) @IsOptional() @IsIn(['ENQUIRY', 'RESERVED']) status?: 'ENQUIRY' | 'RESERVED';
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(4000) notes?: string | null;
  @ApiPropertyOptional({ description: 'Allow sharing a page position with another booking (e.g. classifieds)' }) @IsOptional() @IsBoolean() allowOverlap?: boolean;
}
export class UpdateBookingDto {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(64) pageNumber?: number | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/) @MaxLength(60) placement?: string | null;
  @ApiPropertyOptional({ description: 'Whole newspaper columns' }) @IsOptional() @IsInt() @Min(1) @Max(12) widthColumns?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(60) heightCm?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) discountPercent?: number | null;
  @ApiPropertyOptional() @IsOptional() @Matches(MONEY) discountAmount?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(4000) notes?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowOverlap?: boolean;
}
export class BookingStatusDto {
  @ApiProperty({ enum: ['RESERVED', 'CONFIRMED', 'PLACED', 'PUBLISHED', 'CANCELLED'] }) @IsIn(['RESERVED', 'CONFIRMED', 'PLACED', 'PUBLISHED', 'CANCELLED']) status!: 'RESERVED' | 'CONFIRMED' | 'PLACED' | 'PUBLISHED' | 'CANCELLED';
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(500) reason?: string | null;
}
export class BookingQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') advertiserId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') editionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['ENQUIRY', 'RESERVED', 'CONFIRMED', 'PLACED', 'PUBLISHED', 'CANCELLED']) status?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['PRINT', 'WEB']) channel?: 'PRINT' | 'WEB';
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() uninvoiced?: boolean;
}
export class CreativeReviewDto {
  @ApiProperty({ enum: ['APPROVE', 'REJECT'] }) @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(500) reason?: string | null;
}

// ── Invoices & payments ───────────────────────────────────────
export class CreateInvoiceDto {
  @ApiProperty() @IsUUID('4') advertiserId!: string;
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ArrayUnique() @IsUUID('4', { each: true }) bookingIds!: string[];
  @ApiPropertyOptional({ description: 'Payment terms in days (default from billing settings)' }) @IsOptional() @IsInt() @Min(0) @Max(180) paymentTermsDays?: number;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(1000) notes?: string | null;
}
export class PaymentDto {
  @ApiProperty({ example: '9450.00' }) @Matches(MONEY) amount!: string;
  @ApiProperty({ enum: ['BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'CARD', 'OTHER'] }) @IsIn(['BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'CARD', 'OTHER']) method!: 'BANK_TRANSFER' | 'UPI' | 'CHEQUE' | 'CASH' | 'CARD' | 'OTHER';
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(120) reference?: string | null;
  @ApiProperty() @Type(() => Date) @IsDate() paidAt!: Date;
}
export class VoidInvoiceDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(5, 500) reason!: string;
}
export class InvoiceQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') advertiserId?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID']) status?: 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'VOID';
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() overdue?: boolean;
}

// ── Supplier (billing identity) ───────────────────────────────
export class SupplierSettingsDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 160) legalName!: string;
  @ApiProperty() @Transform(upperNull) @IsString() @Length(15, 15) gstin!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(upperNull) @IsString() @MaxLength(10) pan?: string | null;
  @ApiProperty() @Transform(trim) @IsString() @Length(5, 400) address!: string;
  @ApiProperty({ example: '998363' }) @Matches(/^\d{4,8}$/, { message: 'SAC/HSN code must be 4–8 digits' }) sacCode!: string;
  @ApiProperty({ example: 5 }) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(28) defaultGstRatePercent!: number;
  @ApiProperty({ example: 15 }) @IsInt() @Min(0) @Max(180) paymentTermsDays!: number;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(600) bankDetails?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(600) invoiceFooter?: string | null;
}
