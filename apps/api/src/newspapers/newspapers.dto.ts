import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { ISSUE_MAX_PAGES } from '@trieagle/shared';
import { z } from 'zod';
import { BLOCK_TYPES, textStyleSchema } from '@trieagle/template-schema';

const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

export class CreateIssueDto {
  @ApiProperty() @IsUUID('4') publicationId!: string;
  @ApiProperty() @IsUUID('4') editionId!: string;
  /** First date the issue covers. */
  @ApiProperty({ example: '2026-12-01' }) @Matches(/^\d{4}-\d{2}-\d{2}$/) issueDate!: string;
  /** Last date the issue covers; default = the 15th or the month's last day (1–15, 16–end). */
  @ApiPropertyOptional({ example: '2026-12-15' }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) periodEnd?: string;
  @ApiProperty() @IsUUID('4') templateId!: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(999999) issueNumber?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(999) volumeNumber?: number;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(120) title?: string | null;
  /** Any page count from 1 to ISSUE_MAX_PAGES; default = the template's own pages. */
  @ApiPropertyOptional({ example: 12 }) @IsOptional() @IsInt() @Min(1) @Max(ISSUE_MAX_PAGES) pageCount?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isSpecialEdition?: boolean;
}

/** Change the dates an issue covers (from–to). */
export class IssuePeriodDto {
  @ApiProperty({ example: '2026-12-16' }) @Matches(/^\d{4}-\d{2}-\d{2}$/) issueDate!: string;
  @ApiProperty({ example: '2026-12-31' }) @Matches(/^\d{4}-\d{2}-\d{2}$/) periodEnd!: string;
}

export class PageEditDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision!: number;
  @ApiProperty({ description: 'Operations: update / create / delete / link (validated in the service)' }) @IsArray() @ArrayMaxSize(300) ops!: unknown[];
}

export class PlaceStoryDto {
  @ApiProperty({ example: 'lead' }) @IsString() @Length(1, 60) group!: string;
  @ApiProperty() @IsUUID('4') articleId!: string;
  @ApiProperty() @IsInt() @Min(0) expectedRevision!: number;
}
export class UnplaceStoryDto {
  @ApiProperty() @IsString() @Length(1, 60) group!: string;
  @ApiProperty() @IsInt() @Min(0) expectedRevision!: number;
}

// ── Page operations (zod: polymorphic) ─────────────────────────
const mm = z.number().finite().min(-50).max(2000);
const size = z.number().finite().min(2).max(2000);
const partialStyle = textStyleSchema.innerType().partial();
const content = z
  .object({
    text: z.string().max(5000).nullable().optional(),
    paragraphs: z.array(z.object({ text: z.string().max(20000), kind: z.enum(['p', 'h', 'quote', 'li']).default('p') })).max(400).nullable().optional(),
    props: z.record(z.unknown()).optional(),
    crop: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), zoom: z.number().min(1).max(8) }).nullable().optional(),
    /** Story space the block belongs to (blocks added to a story, e.g. its extra photos). */
    slot: z.object({ kind: z.string().max(40), priority: z.number().int().min(0).max(99), group: z.string().max(60).optional() }).strict().nullable().optional(),
    /** A story continued on another page: `toBlockId` + `split` on the thread head here, `fromBlockId` on the continuation's head. */
    continuation: z
      .object({
        toBlockId: z.string().uuid().nullable().optional(),
        fromBlockId: z.string().uuid().nullable().optional(),
        split: z.object({ paragraph: z.number().int().min(0).max(400), offset: z.number().int().min(0).max(20000) }).nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();
export const CREATABLE_TYPES = ['FOLIO', 'AD_ZONE', 'HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'TEXT_FLOW', 'IMAGE', 'CAPTION', 'PULL_QUOTE', 'RULE', 'BOX', 'SECTION_LABEL', 'INDEX_BOX', 'BREAKING_STRIP'] as const;
export const pageOpSchema = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('update'),
      id: z.string().uuid(),
      patch: z
        .object({
          name: z.string().trim().min(1).max(60),
          xMm: mm,
          yMm: mm,
          widthMm: size,
          heightMm: size,
          zIndex: z.number().int().min(-10).max(100),
          isLocked: z.boolean(),
          isHidden: z.boolean(),
          style: partialStyle,
          content,
          mediaId: z.string().uuid().nullable(),
        })
        .partial()
        .strict(),
    })
    .strict(),
  z
    .object({
      op: z.literal('create'),
      tempId: z.string().max(40).optional(),
      type: z.enum(CREATABLE_TYPES),
      name: z.string().trim().min(1).max(60),
      xMm: mm,
      yMm: mm,
      widthMm: size,
      heightMm: size,
      styleKey: z.string().max(40).nullable().optional(),
      content: content.optional(),
      /** Stacking order (e.g. a colour block behind the stories); default 5. */
      zIndex: z.number().int().min(-10).max(100).optional(),
      /** A photo from the library for a new image block. */
      mediaId: z.string().uuid().optional(),
    })
    .strict(),
  z.object({ op: z.literal('delete'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('link'), id: z.string().uuid(), nextId: z.string().uuid().nullable() }).strict(),
]);
export type PageOp = z.infer<typeof pageOpSchema>;
export const ALL_BLOCK_TYPES = BLOCK_TYPES;

// ── Phase 8: workflow, assignments, pages, ads, schedules ───────
export class IssueTransitionDto {
  @ApiProperty() @IsString() @Length(2, 40) action!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(1000) comment?: string | null;
}
export class AssignIssueDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') assignedEditorId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') assignedDesignerId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() deadlineAt?: Date | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(120) title?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(999) volumeNumber?: number | null;
}
export class PageCountDto {
  @ApiProperty({ example: 4 }) @IsInt() @Min(1) @Max(ISSUE_MAX_PAGES) count!: number;
  /** Insert after this page (default: before the back page). */
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(ISSUE_MAX_PAGES) after?: number;
  /** design = the template's inside designs (default); blank = empty pages with the grid only. */
  @ApiPropertyOptional({ enum: ['design', 'blank'] }) @IsOptional() @IsIn(['design', 'blank']) kind?: 'design' | 'blank';
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(60) label?: string | null;
}
class GridMarginsDto {
  @ApiProperty() @IsNumber() @Min(0) @Max(80) top!: number;
  @ApiProperty() @IsNumber() @Min(0) @Max(80) right!: number;
  @ApiProperty() @IsNumber() @Min(0) @Max(80) bottom!: number;
  @ApiProperty() @IsNumber() @Min(0) @Max(80) left!: number;
}
export class PageMetaDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(60) label?: string | null;
  /** Page grid: columns, gutter and margins (guides and snapping; elements are not moved). */
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(20) columns?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(30) gutterMm?: number;
  @ApiPropertyOptional() @IsOptional() @ValidateNested() @Type(() => GridMarginsDto) margins?: GridMarginsDto;
}
export class MoveBlockDto {
  @ApiProperty() @IsInt() @Min(1) @Max(ISSUE_MAX_PAGES) toPage!: number;
}
export class PlaceAdDto {
  @ApiProperty() @IsUUID('4') blockId!: string;
  @ApiProperty() @IsUUID('4') bookingId!: string;
}
/** A story typed straight onto the page (no Article needed). Blank lines separate paragraphs. */
export class WriteStoryDto {
  @ApiProperty({ example: 'lead' }) @IsString() @Length(1, 60) group!: string;
  @ApiProperty() @IsInt() @Min(0) expectedRevision!: number;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(300) headline?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) kicker?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(600) deck?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(160) byline?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60000) body?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') mediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(400) caption?: string | null;
}
/** The publisher's own advertisement (no booking): an image in an advertisement zone, always labelled. */
export class OwnAdDto {
  @ApiProperty() @IsUUID('4') blockId!: string;
  @ApiProperty() @IsUUID('4') mediaId!: string;
  @ApiProperty() @Transform(trimNull) @IsString() @Length(2, 120) advertiser!: string;
}
export class UnplaceAdDto {
  @ApiProperty() @IsUUID('4') blockId!: string;
}
export class ScheduleDto {
  @ApiProperty() @IsUUID('4') publicationId!: string;
  @ApiProperty() @IsUUID('4') editionId!: string;
  @ApiProperty() @IsUUID('4') templateId!: string;
  @ApiProperty({ example: [1, 2, 3, 4, 5, 6] }) @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true }) daysOfWeek!: number[];
  @ApiProperty({ example: '22:30' }) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) deadlineTime!: string;
  @ApiProperty({ example: '2026-12-01' }) @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom!: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveTo?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  /** Twice a month: issues on the 1st (1–15) and the 16th (16–end); the days of the week are not used. */
  @ApiPropertyOptional() @IsOptional() @IsBoolean() halfMonthly?: boolean;
}
export class GenerateDto {
  @ApiProperty({ example: 7 }) @IsInt() @Min(1) @Max(31) days!: number;
}

export class PrintSettingsDto {
  /** Pages per folded set your printer needs (4 for most newspapers; 2 or 1 if your printer allows). */
  @ApiPropertyOptional() @IsOptional() @IsIn([1, 2, 4, 8, 16]) pageMultiple?: number;
  /** Minimum distance of text from the centre fold, in mm (0 = no check). */
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(30) foldMarginMm?: number;
}

export class AutoModeDto {
  @ApiProperty() @IsBoolean() on!: boolean;
}
export class AutoBackupDto {
  @ApiProperty() @IsInt() @Min(0) revision!: number;
  @ApiProperty({ description: 'Blocks before the automatic layout: id, geometry, visibility, style, content' }) @IsArray() @ArrayMaxSize(300) blocks!: unknown[];
}
export class ContinueStoryDto {
  @ApiProperty({ example: 'lead' }) @IsString() @Length(1, 60) group!: string;
  @ApiProperty() @IsInt() @Min(0) expectedRevision!: number;
  @ApiProperty({ description: 'Where the text on this page ends' }) @IsInt() @Min(0) @Max(400) paragraph!: number;
  @ApiProperty() @IsInt() @Min(0) @Max(20000) offset!: number;
  @ApiPropertyOptional({ description: 'Page to continue on (default: the next page with a free story space)' }) @IsOptional() @IsInt() @Min(1) targetPage?: number;
}
