import { z } from 'zod';
import { FONT_LIBRARY } from './fonts.js';

/** Bump when the spec shape changes; stored on every TemplateVersion row. */
export const TEMPLATE_SCHEMA_VERSION = 1;

export const TEMPLATE_CATEGORIES = [
  'TRADITIONAL_INDIAN',
  'CLASSIC_ENGLISH',
  'MODERN',
  'PREMIUM_EDITORIAL',
  'HINDI_REGIONAL',
  'HINDI_TRADITIONAL',
  'BOLD_HEADLINE',
  'BUSINESS_FINANCIAL',
  'SPORTS',
  'POLITICAL_NATIONAL',
  'MINIMAL',
  'WEEKEND_SPECIAL',
  'EVENING',
  'OFFICIAL_REFERENCE',
  'CUSTOM',
] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

/** Required library distribution (Section 10 of the brief). Sum = 100. */
export const CATEGORY_QUOTAS: Record<TemplateCategory, number> = {
  TRADITIONAL_INDIAN: 15,
  CLASSIC_ENGLISH: 10,
  MODERN: 10,
  PREMIUM_EDITORIAL: 10,
  HINDI_REGIONAL: 10,
  HINDI_TRADITIONAL: 10,
  BOLD_HEADLINE: 5,
  BUSINESS_FINANCIAL: 5,
  SPORTS: 5,
  POLITICAL_NATIONAL: 5,
  MINIMAL: 5,
  WEEKEND_SPECIAL: 5,
  EVENING: 5,
  // Outside the 100-family library quota: the publisher's official reference design(s)
  // and designs reconstructed from uploads.
  OFFICIAL_REFERENCE: 0,
  CUSTOM: 0,
};

export const CATEGORY_CODES: Record<TemplateCategory, string> = {
  TRADITIONAL_INDIAN: 'TRI',
  CLASSIC_ENGLISH: 'CLE',
  MODERN: 'MOD',
  PREMIUM_EDITORIAL: 'PRE',
  HINDI_REGIONAL: 'HRG',
  HINDI_TRADITIONAL: 'HTR',
  BOLD_HEADLINE: 'BLD',
  BUSINESS_FINANCIAL: 'BIZ',
  SPORTS: 'SPT',
  POLITICAL_NATIONAL: 'POL',
  MINIMAL: 'MIN',
  WEEKEND_SPECIAL: 'WKD',
  EVENING: 'EVE',
  OFFICIAL_REFERENCE: 'REF',
  CUSTOM: 'CUS',
};

export const CATEGORY_LABEL: Record<TemplateCategory, string> = {
  TRADITIONAL_INDIAN: 'Traditional Indian',
  CLASSIC_ENGLISH: 'Classic English',
  MODERN: 'Modern',
  PREMIUM_EDITORIAL: 'Premium editorial',
  HINDI_REGIONAL: 'Hindi modern / regional',
  HINDI_TRADITIONAL: 'Hindi traditional',
  BOLD_HEADLINE: 'Bold headline',
  BUSINESS_FINANCIAL: 'Business',
  SPORTS: 'Sports',
  POLITICAL_NATIONAL: 'Political / national',
  MINIMAL: 'Minimal',
  WEEKEND_SPECIAL: 'Weekend / special edition',
  EVENING: 'Evening',
  OFFICIAL_REFERENCE: 'Official TriEagle Times design',
  CUSTOM: 'Custom (uploaded) design',
};

export const PAGE_ROLES = ['FRONT', 'NATIONAL_STATE', 'CITY_REGIONAL', 'BACK', 'INSIDE'] as const;
export const DEFAULT_PAGE_ROLE_ORDER = ['FRONT', 'NATIONAL_STATE', 'CITY_REGIONAL', 'BACK'] as const;

export const BLOCK_TYPES = [
  'MASTHEAD',
  'FOLIO',
  'HEADLINE',
  'SUBHEADLINE',
  'KICKER',
  'BYLINE',
  'TEXT_FLOW',
  'IMAGE',
  'CAPTION',
  'AD_ZONE',
  'IMPRINT',
  'SECTION_LABEL',
  'BREAKING_STRIP',
  'INDEX_BOX',
  'PULL_QUOTE',
  'RULE',
  'BOX',
  'CORRECTIONS',
  'CLASSIFIEDS',
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

/** Block types that are compliance-protected by default and cannot be removed by designers. */
export const PROTECTED_BLOCK_TYPES: readonly BlockType[] = ['MASTHEAD', 'IMPRINT', 'CORRECTIONS'];

/** Fonts with Devanagari coverage approved for Hindi variants. */
export const DEVANAGARI_FONTS = FONT_LIBRARY.filter((f) => f.deva).map((f) => f.name) as [string, ...string[]];
export const LATIN_FONTS = FONT_LIBRARY.filter((f) => !f.deva).map((f) => f.name) as [string, ...string[]];
const FONT_FAMILIES = FONT_LIBRARY.map((f) => f.name) as [string, ...string[]];

const mm = z.number().finite().nonnegative();
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Colour must be #RRGGBB');

export const textStyleSchema = z
  .object({
    fontFamily: z.enum(FONT_FAMILIES),
    fontWeight: z.number().int().min(100).max(900),
    italic: z.boolean().default(false),
    fontSizePt: z.number().min(5).max(200),
    leadingPt: z.number().min(5).max(240),
    trackingEm: z.number().min(-0.1).max(0.5).default(0),
    align: z.enum(['left', 'right', 'center', 'justify']).default('left'),
    transform: z.enum(['none', 'uppercase']).default('none'),
    color: z.string().min(1), // palette key or #hex
    /** Headline/subhead fitting limits. The engine never goes outside them and reports overflow instead. */
    fit: z.object({ minSizePt: z.number().min(5), maxSizePt: z.number().max(200) }).optional(),
    paragraphSpacePt: z.number().min(0).max(36).default(0),
    firstLineIndentEm: z.number().min(0).max(4).default(0),
    dropCapLines: z.number().int().min(0).max(5).default(0),
  })
  .superRefine((s, ctx) => {
    if (s.leadingPt < s.fontSizePt) ctx.addIssue({ code: 'custom', message: 'leadingPt must be ≥ fontSizePt' });
    if (s.fit && s.fit.minSizePt > s.fit.maxSizePt) ctx.addIssue({ code: 'custom', message: 'fit.minSizePt > fit.maxSizePt' });
  });
export type TextStyle = z.infer<typeof textStyleSchema>;

/** Position on the page's modular grid. Rows are equal-height modules within the safe area. */
/** Exact frame in millimetres (trim coordinates). Used by reconstructed designs; overrides the grid frame. */
export const mmFrameSchema = z.object({ x: z.number().finite(), y: z.number().finite(), width: z.number().finite().positive(), height: z.number().finite().positive() });
export type MmFrame = z.infer<typeof mmFrameSchema>;

export const gridFrameSchema = z.object({
  col: z.number().int().min(0),
  span: z.number().int().min(1),
  row: z.number().int().min(0),
  rowSpan: z.number().int().min(1),
});
export type GridFrame = z.infer<typeof gridFrameSchema>;

export const blockSpecSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  type: z.enum(BLOCK_TYPES),
  frame: gridFrameSchema,
  /** Optional exact position; when present it wins over `frame` (which stays as a structural approximation). */
  mm: mmFrameSchema.optional(),
  /** Name of a text style in the variant's typography map. */
  style: z.string().optional(),
  /** Editorial slot this block is meant to receive (used by auto-placement in the issue builder). */
  slot: z
    .object({
      kind: z.enum(['lead', 'secondary', 'brief', 'feature', 'opinion', 'photo', 'ad', 'listing']),
      priority: z.number().int().min(1).max(20),
      group: z.string().optional(), // blocks with the same group form one story (headline + text + image)
    })
    .optional(),
  /** Text frames in the same thread flow into each other in `threadOrder`. */
  thread: z.object({ id: z.string(), order: z.number().int().min(0) }).optional(),
  /** Overlay blocks may sit on top of others (e.g. captions over photos). */
  layer: z.enum(['base', 'overlay']).default('base'),
  isProtected: z.boolean().default(false),
  props: z.record(z.unknown()).default({}),
});
export type BlockSpec = z.infer<typeof blockSpecSchema>;

export const pageSpecSchema = z.object({
  role: z.enum(PAGE_ROLES),
  /** Page language when it differs from the variant (bilingual designs). */
  language: z.enum(['en', 'hi']).optional(),
  sectionLabel: z.string().optional(),
  grid: z.object({
    columns: z.number().int().min(1).max(24),
    gutterMm: mm.max(12),
    rows: z.number().int().min(4).max(192),
    rowGutterMm: mm.max(12).default(0),
  }),
  background: hex.optional(),
  blocks: z.array(blockSpecSchema).min(1),
});
export type PageSpec = z.infer<typeof pageSpecSchema>;

export const variantSpecSchema = z.object({
  language: z.enum(['en', 'hi']),
  page: z.object({
    trimWidthMm: mm.min(100),
    trimHeightMm: mm.min(100),
    bleedMm: mm.max(10),
    margins: z.object({ top: mm, right: mm, bottom: mm, left: mm }),
  }),
  palette: z.record(hex),
  typography: z.record(textStyleSchema),
  pages: z.array(pageSpecSchema).min(1),
});
export type VariantSpec = z.infer<typeof variantSpecSchema>;

export const familySpecSchema = z.object({
  schemaVersion: z.literal(TEMPLATE_SCHEMA_VERSION),
  familyKey: z.string().regex(/^TT-[A-Z]{3}-\d{3,4}$/),
  name: z.string().min(3),
  category: z.enum(TEMPLATE_CATEGORIES),
  description: z.string().min(20),
  styleTags: z.array(z.string()).min(1),
  /** Human-readable design identity, used in the gallery and for design review. */
  identity: z.object({
    mastheadComposition: z.string().min(3),
    headlineHierarchy: z.string().min(3),
    gridStrategy: z.string().min(3),
    imageStrategy: z.string().min(3),
    whitespaceStrategy: z.string().min(3),
    adStrategy: z.string().min(3),
  }),
  version: z.number().int().min(1),
  variants: z.object({ en: variantSpecSchema, hi: variantSpecSchema }),
});
export type FamilySpec = z.infer<typeof familySpecSchema>;
export type FamilySpecInput = z.input<typeof familySpecSchema>;

/** Categories of the generated 100-family library (the two extra categories are outside it). */
export type LibraryCategory = Exclude<TemplateCategory, 'OFFICIAL_REFERENCE' | 'CUSTOM'>;
