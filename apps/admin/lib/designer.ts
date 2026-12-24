import type { TextStyleLike } from '@trieagle/layout-engine';

export type Lang = 'en' | 'hi';

export interface DBlock {
  id: string;
  type: string;
  name: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  zIndex: number;
  isLocked: boolean;
  isHidden: boolean;
  isProtected: boolean;
  protectedReason: string | null;
  style: { key: string | null; text: TextStyleLike | null } | null;
  content: {
    props?: Record<string, unknown>;
    slot?: { kind: string; priority: number; group?: string } | null;
    thread?: { id: string; order: number } | null;
    layer?: string;
    text?: string | null;
    paragraphs?: { text: string; kind: 'p' | 'h' | 'quote' | 'li' }[] | null;
    /** Photo crop: focus point (0–1) and zoom (1–8). */
    crop?: { x: number; y: number; zoom: number } | null;
    /** Story continued on another page (thread head) / continuation of a story (its head here). */
    continuation?: { toBlockId?: string | null; fromBlockId?: string | null; split?: { paragraph: number; offset: number } | null } | null;
  } | null;
  /** Live page numbers of a continuation ("Continued on / from page X"); `broken` = the other part is gone. */
  jump?: { toPage: number | null; fromPage: number | null; broken: boolean };
  nextBlockId: string | null;
  articleId: string | null;
  article: { id: string; headline: string; status: string; changedSincePlacement: boolean } | null;
  media: { id: string; url: string; widthPx: number | null; heightPx: number | null; alt: string; credit: string | null; focal?: { x: number; y: number } | null } | null;
}

export interface Profile {
  mastheadTitle: string;
  tagline: string;
  sectionLabels: string[];
  registrationNumber: string | null;
  registrationStatement: string | null;
  registrationVerified: boolean;
  ownerName?: string | null;
  publisherName?: string | null;
  printerName?: string | null;
  printingPress?: string | null;
  placeOfPrinting?: string | null;
  placeOfPublication?: string | null;
  editorName?: string | null;
  publicationAddress?: string | null;
  imprintTemplate?: string | null;
  coverPrice?: string | null;
}

export interface DPage {
  issue: { id: string; language: Lang; issueLanguage?: Lang; edition?: { name: string; city: string | null } | null; status: string; issueDate: string; periodEnd?: string | null; issueNumber: number; volumeNumber: number | null; editable: boolean; pageCount: number; editionId: string; publicationId: string };
  page: { id: string; pageNumber: number; role: string; label?: string | null; language?: Lang; templateVersionId?: string | null; widthMm: number; heightMm: number; bleedMm: number; grid: { columns: number; gutterMm: number; rows: number; rowGutterMm: number; margins: { top: number; right: number; bottom: number; left: number } }; background: string | null; revision: number; autoLayout?: boolean; autoBackup?: { at: string; revision: number; blocks: AutoBackupBlock[] } | null };
  palette: Record<string, string>;
  typography: Record<string, TextStyleLike>;
  profile: Profile | null;
  /** Masthead corner: social networks (in order), the shared handle and the website. */
  social?: { networks: string[]; handle: string; website: string };
  /** The publisher's masthead banner for front pages (full width, natural shape) and the strip under it. */
  mastheadBanner?: { url: string; widthPx: number; heightPx: number; boxWidthMm?: number; boxHeightMm?: number; stripMm: number } | null;
  /** Original artwork of the design page (reference layer, designer only). */
  reference?: { title: string; url: string } | null;
  blocks: DBlock[];
  warnings?: string[];
}

/** A block as it was before the last automatic layout (for "Reset auto layout"). */
export interface AutoBackupBlock {
  id: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  isHidden: boolean;
  style: TextStyleLike | null;
  props: Record<string, unknown> | null;
}

export const PX_PER_MM = 96 / 25.4;
export const MIN_PPI = 200;

export const BLOCK_LABEL: Record<string, string> = {
  MASTHEAD: 'Masthead',
  FOLIO: 'Folio',
  HEADLINE: 'Headline',
  SUBHEADLINE: 'Deck',
  KICKER: 'Kicker',
  BYLINE: 'Byline',
  TEXT_FLOW: 'Text frame',
  IMAGE: 'Photo',
  CAPTION: 'Caption',
  AD_ZONE: 'Advertisement',
  IMPRINT: 'Imprint',
  SECTION_LABEL: 'Section label',
  BREAKING_STRIP: 'Breaking strip',
  INDEX_BOX: 'Index box',
  PULL_QUOTE: 'Pull quote',
  RULE: 'Rule',
  BOX: 'Box',
  CORRECTIONS: 'Corrections',
  CLASSIFIEDS: 'Classifieds',
};

/** Fallback text style per block type when a block has none (user-created blocks). */
export function styleFor(b: DBlock, typography: Record<string, TextStyleLike>): TextStyleLike {
  const s = b.style?.text;
  if (s) return s;
  const key = { HEADLINE: 'headline', SUBHEADLINE: 'deck', KICKER: 'kicker', BYLINE: 'caption', TEXT_FLOW: 'bodyText', CAPTION: 'caption', PULL_QUOTE: 'pullQuote', SECTION_LABEL: 'sectionLabel', INDEX_BOX: 'index' }[b.type] ?? 'bodyText';
  return typography[key] ?? typography['bodyText'] ?? { fontFamily: 'Source Serif 4', fontWeight: 400, fontSizePt: 9.5, leadingPt: 12 };
}

export const effectivePpi = (px: number | null, mm: number) => (px && mm > 0 ? (px / mm) * 25.4 : null);

export function dateLine(iso: string, lang: Lang) {
  return new Date(iso).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
