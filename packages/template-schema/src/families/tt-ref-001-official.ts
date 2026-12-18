/**
 * TT-REF-001 "TriEagle Times — Official" — the publisher's own design, reconstructed from
 * the reference issue supplied on 2026-11-28 (reference-designs/trieagle-times-1.pdf).
 *
 * Front page: official logo masthead with a red-ruled section list (left) and the RNI
 * particulars (right), spaced tagline and a blue issue strip (volume, issue, city and
 * date, pages, price, editor); a centred bold sans lead on the left with deck, photo and
 * two columns; a dominant photograph on the right with the main headline set over it in
 * a condensed display face, three columns beneath; a condensed headline story bottom-left
 * under a dotted rule.
 * Inside pages: blue folio bar with the small logo on the inner edge, banner headlines in
 * a condensed face, four/five-column bodies with photographs inside the column structure,
 * dotted rules between stories, imprint on the last page.
 *
 * The reference is 260 × 332 mm; this family is laid out for the house trim (254 × 381 mm, 10 × 15 in)
 * by structure, not by stretching. Free faces stand in for the reference's commercial
 * fonts: Anton (≈ Impact), Oswald (≈ Bernard MT Condensed), Arimo (Arial metrics).
 * Hindi uses Unicode Devanagari faces with proper shaping — never the legacy-encoded
 * fonts found in the reference file.
 */
import type { BlockSpec, FamilySpecInput, PageSpec, TextStyle } from '../schema.js';
import { HOUSE_TRIM, scaleDisplay } from './scale.js';

type Lang = 'en' | 'hi';
type BlockInput = Omit<BlockSpec, 'layer' | 'isProtected' | 'props'> & Partial<Pick<BlockSpec, 'layer' | 'isProtected' | 'props'>>;
type PageInput = Omit<PageSpec, 'grid' | 'blocks'> & { grid: Omit<PageSpec['grid'], 'rowGutterMm'> & { rowGutterMm?: number }; blocks: BlockInput[] };

const COLS = 10;
const ROWS = 80;
const GRID = { columns: COLS, gutterMm: 3.5, rows: ROWS };

const b = (id: string, type: BlockSpec['type'], col: number, span: number, row: number, rowSpan: number, extra: Partial<BlockInput> = {}): BlockInput => ({ id, type, frame: { col, span, row, rowSpan }, ...extra });
const text = (id: string, col: number, span: number, row: number, rowSpan: number, group: string, kind: NonNullable<BlockSpec['slot']>['kind'], priority: number, columns: number, thread?: [string, number], extra: Record<string, unknown> = {}) =>
  b(id, 'TEXT_FLOW', col, span, row, rowSpan, { style: 'bodyText', slot: { kind, priority, group }, ...(thread ? { thread: { id: thread[0], order: thread[1] } } : {}), props: { columns, ...extra } });
const dotted = (id: string, row: number, col = 0, span = COLS) => b(id, 'RULE', col, span, row, 1, { props: { style: 'dotted' } });
const folio = (page: number) => b('folio', 'FOLIO', 0, COLS, 0, 2, { style: 'folio', props: { variant: 'blue-bar', logo: true, pageNumber: page, showDate: true, showCity: true } });

function frontPage(lang: Lang): PageInput {
  return {
    role: 'FRONT',
    grid: GRID,
    blocks: [
      b('masthead', 'MASTHEAD', 0, COLS, 0, 12, {
        isProtected: true,
        props: { composition: 'trieagle-official', showSections: true, showRegistration: true, showTagline: true, infoStrip: true },
      }),
      // Left: centred bold lead, deck, photograph, two columns
      b('left-kicker', 'KICKER', 0, 4, 12, 1, { style: 'dateline', slot: { kind: 'secondary', priority: 2, group: 'left' } }),
      b('left-head', 'HEADLINE', 0, 4, 13, 6, { style: 'headlineFront', slot: { kind: 'secondary', priority: 2, group: 'left' } }),
      b('left-deck', 'SUBHEADLINE', 0, 4, 19, 3, { style: 'deckBold', slot: { kind: 'secondary', priority: 2, group: 'left' } }),
      b('left-image', 'IMAGE', 0, 4, 22, 15, { slot: { kind: 'photo', priority: 2, group: 'left' }, props: { fit: 'cover', minPpi: 200 } }),
      text('left-text', 0, 4, 37, 17, 'left', 'secondary', 2, 2),
      dotted('rule-left', 54, 0, 4),
      // Bottom left: condensed headline story
      b('lower-head', 'HEADLINE', 0, 4, 55, 6, { style: 'headlineCondensed', slot: { kind: 'secondary', priority: 3, group: 'lower' } }),
      text('lower-text', 0, 4, 61, 19, 'lower', 'secondary', 3, 2, undefined, { continuation: 'jump-line' }),
      // Right: dominant photograph with the main headline set over it, three columns beneath
      b('lead-image', 'IMAGE', 4, 6, 12, 30, { slot: { kind: 'photo', priority: 1, group: 'lead' }, props: { fit: 'cover', minPpi: 200 } }),
      b('lead-head', 'HEADLINE', 4, 6, 13, 9, { style: 'headlineOverlay', layer: 'overlay', slot: { kind: 'lead', priority: 1, group: 'lead' }, props: { textShadow: 'dark' } }),
      b('lead-deck', 'SUBHEADLINE', 4, 6, 22, 7, { style: 'deckOverlay', layer: 'overlay', slot: { kind: 'lead', priority: 1, group: 'lead' }, props: { textShadow: 'light' } }),
      b('lead-kicker', 'KICKER', 4, 6, 42, 1, { style: 'dateline', slot: { kind: 'lead', priority: 1, group: 'lead' } }),
      text('lead-text', 4, 6, 43, 37, 'lead', 'lead', 1, 3),
    ],
  };
}

function insideEnglish(lang: Lang): PageInput {
  return {
    role: 'NATIONAL_STATE',
    sectionLabel: lang === 'hi' ? 'देश' : 'National',
    grid: GRID,
    blocks: [
      folio(2),
      // Top story: banner across eight columns, photograph inside the columns
      b('top-head', 'HEADLINE', 0, 8, 2, 8, { style: 'headlineInside', slot: { kind: 'lead', priority: 1, group: 'top' } }),
      b('top-kicker', 'KICKER', 0, 2, 10, 1, { style: 'dateline', slot: { kind: 'lead', priority: 1, group: 'top' } }),
      text('top-text-1', 0, 2, 11, 31, 'top', 'lead', 1, 1, ['top', 0]),
      b('top-image', 'IMAGE', 2, 4, 10, 16, { slot: { kind: 'photo', priority: 1, group: 'top' }, props: { fit: 'cover' } }),
      text('top-text-2', 2, 4, 26, 16, 'top', 'lead', 1, 2, ['top', 1]),
      text('top-text-3', 6, 2, 10, 32, 'top', 'lead', 1, 1, ['top', 2]),
      // Right sidebar story
      b('side-head', 'HEADLINE', 8, 2, 2, 7, { style: 'headlineSidebar', slot: { kind: 'brief', priority: 3, group: 'side' } }),
      b('side-image', 'IMAGE', 8, 2, 9, 9, { slot: { kind: 'photo', priority: 3, group: 'side' }, props: { fit: 'cover' } }),
      text('side-text', 8, 2, 18, 24, 'side', 'brief', 3, 1),
      dotted('rule-mid', 42),
      // Second story: full-width banner, photograph in the middle columns
      b('second-head', 'HEADLINE', 0, COLS, 43, 4, { style: 'headlineBanner', slot: { kind: 'secondary', priority: 2, group: 'second' } }),
      b('second-kicker', 'KICKER', 0, 2, 47, 1, { style: 'dateline', slot: { kind: 'secondary', priority: 2, group: 'second' } }),
      text('second-text-1', 0, 2, 48, 32, 'second', 'secondary', 2, 1, ['second', 0]),
      text('second-text-2', 2, 2, 47, 33, 'second', 'secondary', 2, 1, ['second', 1]),
      b('second-image', 'IMAGE', 4, 4, 47, 16, { slot: { kind: 'photo', priority: 2, group: 'second' }, props: { fit: 'cover' } }),
      text('second-text-3', 4, 4, 63, 17, 'second', 'secondary', 2, 2, ['second', 2]),
      text('second-text-4', 8, 2, 47, 33, 'second', 'secondary', 2, 1, ['second', 3]),
    ],
  };
}

function insideHindiA(lang: Lang): PageInput {
  return {
    role: 'CITY_REGIONAL',
    sectionLabel: lang === 'hi' ? 'शहर' : 'City',
    grid: GRID,
    blocks: [
      folio(3),
      b('top-head', 'HEADLINE', 0, COLS, 2, 9, { style: 'headlineCentred', slot: { kind: 'lead', priority: 1, group: 'top' } }),
      b('top-kicker', 'KICKER', 0, 2, 11, 1, { style: 'dateline', slot: { kind: 'lead', priority: 1, group: 'top' } }),
      text('top-text-1', 0, 2, 12, 30, 'top', 'lead', 1, 1, ['top', 0]),
      b('top-image', 'IMAGE', 2, 4, 11, 16, { slot: { kind: 'photo', priority: 1, group: 'top' }, props: { fit: 'cover' } }),
      text('top-text-2', 2, 4, 27, 15, 'top', 'lead', 1, 2, ['top', 1]),
      text('top-text-3', 6, 4, 11, 31, 'top', 'lead', 1, 2, ['top', 2]),
      dotted('rule-mid', 42),
      // Bottom left: boxed headline, small photograph
      b('left-head', 'HEADLINE', 0, 4, 43, 6, { style: 'headlineBoxed', slot: { kind: 'secondary', priority: 2, group: 'left' }, props: { frame: 'box' } }),
      b('left-kicker', 'KICKER', 0, 2, 49, 1, { style: 'dateline', slot: { kind: 'secondary', priority: 2, group: 'left' } }),
      text('left-text-1', 0, 2, 50, 30, 'left', 'secondary', 2, 1, ['left', 0]),
      b('left-image', 'IMAGE', 2, 2, 49, 10, { slot: { kind: 'photo', priority: 2, group: 'left' }, props: { fit: 'cover' } }),
      text('left-text-2', 2, 2, 59, 21, 'left', 'secondary', 2, 1, ['left', 1]),
      // Bottom right: large centred headline, photograph on the right
      b('right-head', 'HEADLINE', 4, 6, 43, 8, { style: 'headlineCentred', slot: { kind: 'secondary', priority: 3, group: 'right' } }),
      b('right-kicker', 'KICKER', 4, 2, 51, 1, { style: 'dateline', slot: { kind: 'secondary', priority: 3, group: 'right' } }),
      text('right-text-1', 4, 2, 52, 28, 'right', 'secondary', 3, 1, ['right', 0]),
      b('right-image', 'IMAGE', 6, 4, 51, 16, { slot: { kind: 'photo', priority: 3, group: 'right' }, props: { fit: 'cover' } }),
      text('right-text-2', 6, 4, 67, 13, 'right', 'secondary', 3, 2, ['right', 1]),
    ],
  };
}

function insideHindiB(lang: Lang): PageInput {
  return {
    role: 'BACK',
    sectionLabel: lang === 'hi' ? 'देश-दुनिया' : 'Nation & World',
    grid: GRID,
    blocks: [
      folio(4),
      // Top left story with photograph
      b('left-head', 'HEADLINE', 0, 6, 2, 8, { style: 'headlineInside', slot: { kind: 'lead', priority: 1, group: 'left' } }),
      b('left-kicker', 'KICKER', 0, 2, 10, 1, { style: 'dateline', slot: { kind: 'lead', priority: 1, group: 'left' } }),
      text('left-text-1', 0, 2, 11, 34, 'left', 'lead', 1, 1, ['left', 0]),
      b('left-image', 'IMAGE', 2, 4, 10, 17, { slot: { kind: 'photo', priority: 1, group: 'left' }, props: { fit: 'cover' } }),
      text('left-text-2', 2, 4, 27, 18, 'left', 'lead', 1, 2, ['left', 1]),
      // Top right story
      b('right-head', 'HEADLINE', 6, 4, 2, 8, { style: 'headlineSidebarLarge', slot: { kind: 'secondary', priority: 2, group: 'right' } }),
      b('right-kicker', 'KICKER', 6, 2, 10, 1, { style: 'dateline', slot: { kind: 'secondary', priority: 2, group: 'right' } }),
      text('right-text', 6, 4, 11, 34, 'right', 'secondary', 2, 2),
      dotted('rule-mid', 45),
      // Bottom: centred banner over five columns, photograph in the middle
      b('bottom-head', 'HEADLINE', 0, COLS, 46, 8, { style: 'headlineCentred', slot: { kind: 'secondary', priority: 3, group: 'bottom' } }),
      b('bottom-kicker', 'KICKER', 0, 2, 54, 1, { style: 'dateline', slot: { kind: 'secondary', priority: 3, group: 'bottom' } }),
      text('bottom-text-1', 0, 4, 55, 21, 'bottom', 'secondary', 3, 2, ['bottom', 0]),
      b('bottom-image', 'IMAGE', 4, 2, 54, 10, { slot: { kind: 'photo', priority: 3, group: 'bottom' }, props: { fit: 'cover' } }),
      text('bottom-text-2', 4, 2, 64, 12, 'bottom', 'secondary', 3, 1, ['bottom', 1]),
      text('bottom-text-3', 6, 4, 54, 22, 'bottom', 'secondary', 3, 2, ['bottom', 2]),
      b('imprint', 'IMPRINT', 0, COLS, 76, 4, { isProtected: true, style: 'imprint', props: { source: 'publication-profile', rule: 'above-solid', align: 'center' } }),
    ],
  };
}

const PALETTE = {
  ink: '#111111',
  muted: '#555555',
  accent: '#C8102E',
  blue: '#2459A8',
  navy: '#0B2545',
  rule: '#555555',
  tint: '#F2F2F2',
  paper: '#FFFFFF',
};

const st = (s: Partial<TextStyle> & Pick<TextStyle, 'fontFamily' | 'fontWeight' | 'fontSizePt' | 'leadingPt'>): TextStyle => ({
  italic: false,
  trackingEm: 0,
  align: 'left',
  transform: 'none',
  color: 'ink',
  paragraphSpacePt: 0,
  firstLineIndentEm: 0,
  dropCapLines: 0,
  ...s,
});

const EN_TYPE: Record<string, TextStyle> = {
  headlineFront: st({ fontFamily: 'Arimo', fontWeight: 700, fontSizePt: 24, leadingPt: 26, align: 'center', transform: 'uppercase', fit: { minSizePt: 17, maxSizePt: 30 } }),
  deckBold: st({ fontFamily: 'Arimo', fontWeight: 700, fontSizePt: 9.5, leadingPt: 11.5, align: 'center' }),
  headlineOverlay: st({ fontFamily: 'Anton', fontWeight: 400, fontSizePt: 64, leadingPt: 68, align: 'center', transform: 'uppercase', color: 'paper', fit: { minSizePt: 40, maxSizePt: 80 } }),
  deckOverlay: st({ fontFamily: 'Anton', fontWeight: 400, fontSizePt: 30, leadingPt: 33, align: 'center', transform: 'uppercase', color: 'ink' }),
  headlineCondensed: st({ fontFamily: 'Oswald', fontWeight: 700, fontSizePt: 28, leadingPt: 30, transform: 'uppercase', fit: { minSizePt: 20, maxSizePt: 34 } }),
  headlineInside: st({ fontFamily: 'Oswald', fontWeight: 700, fontSizePt: 46, leadingPt: 48, transform: 'uppercase', fit: { minSizePt: 30, maxSizePt: 56 } }),
  headlineBanner: st({ fontFamily: 'Oswald', fontWeight: 700, fontSizePt: 34, leadingPt: 36, transform: 'uppercase', fit: { minSizePt: 22, maxSizePt: 42 } }),
  headlineCentred: st({ fontFamily: 'Oswald', fontWeight: 700, fontSizePt: 38, leadingPt: 42, align: 'center', transform: 'uppercase', fit: { minSizePt: 24, maxSizePt: 48 } }),
  headlineBoxed: st({ fontFamily: 'Oswald', fontWeight: 600, fontSizePt: 20, leadingPt: 23, align: 'center', transform: 'uppercase', fit: { minSizePt: 14, maxSizePt: 24 } }),
  headlineSidebar: st({ fontFamily: 'Oswald', fontWeight: 600, fontSizePt: 15, leadingPt: 17, transform: 'uppercase', fit: { minSizePt: 11, maxSizePt: 18 } }),
  headlineSidebarLarge: st({ fontFamily: 'Oswald', fontWeight: 700, fontSizePt: 30, leadingPt: 33, transform: 'uppercase', fit: { minSizePt: 20, maxSizePt: 36 } }),
  dateline: st({ fontFamily: 'Arimo', fontWeight: 700, fontSizePt: 8.5, leadingPt: 10 }),
  bodyText: st({ fontFamily: 'Arimo', fontWeight: 400, fontSizePt: 9.5, leadingPt: 11.5, align: 'justify', firstLineIndentEm: 1.2 }),
  caption: st({ fontFamily: 'Arimo', fontWeight: 400, italic: true, fontSizePt: 7.5, leadingPt: 9, color: 'muted' }),
  folio: st({ fontFamily: 'Arimo', fontWeight: 700, fontSizePt: 11, leadingPt: 13, color: 'paper' }),
  imprint: st({ fontFamily: 'Arimo', fontWeight: 400, fontSizePt: 8.5, leadingPt: 10.5, align: 'center' }),
  kicker: st({ fontFamily: 'Arimo', fontWeight: 700, fontSizePt: 8, leadingPt: 10, transform: 'uppercase', color: 'accent' }),
  sectionLabel: st({ fontFamily: 'Oswald', fontWeight: 600, fontSizePt: 11, leadingPt: 13, transform: 'uppercase', color: 'blue' }),
  adLabel: st({ fontFamily: 'Arimo', fontWeight: 700, fontSizePt: 6, leadingPt: 7, trackingEm: 0.1, transform: 'uppercase', color: 'muted' }),
};

/** Devanagari: Unicode faces with full shaping, deeper leading, no uppercase/tracking. */
const HI_TYPE: Record<string, TextStyle> = {
  headlineFront: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 800, fontSizePt: 24, leadingPt: 31, align: 'center', fit: { minSizePt: 17, maxSizePt: 30 } }),
  deckBold: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 700, fontSizePt: 10, leadingPt: 14, align: 'center' }),
  headlineOverlay: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 900, fontSizePt: 56, leadingPt: 70, align: 'center', color: 'paper', fit: { minSizePt: 36, maxSizePt: 68 } }),
  deckOverlay: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 800, fontSizePt: 26, leadingPt: 34, align: 'center', color: 'ink' }),
  headlineCondensed: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 800, fontSizePt: 26, leadingPt: 34, fit: { minSizePt: 18, maxSizePt: 32 } }),
  headlineInside: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 800, fontSizePt: 36, leadingPt: 46, fit: { minSizePt: 24, maxSizePt: 44 } }),
  headlineBanner: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 800, fontSizePt: 30, leadingPt: 39, fit: { minSizePt: 20, maxSizePt: 36 } }),
  headlineCentred: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 800, fontSizePt: 34, leadingPt: 44, align: 'center', fit: { minSizePt: 22, maxSizePt: 42 } }),
  headlineBoxed: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 800, fontSizePt: 19, leadingPt: 25, align: 'center', fit: { minSizePt: 14, maxSizePt: 23 } }),
  headlineSidebar: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 700, fontSizePt: 15, leadingPt: 20, fit: { minSizePt: 11, maxSizePt: 18 } }),
  headlineSidebarLarge: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 800, fontSizePt: 28, leadingPt: 36, fit: { minSizePt: 19, maxSizePt: 34 } }),
  dateline: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 700, fontSizePt: 9, leadingPt: 12 }),
  bodyText: st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 400, fontSizePt: 10, leadingPt: 14, align: 'justify', firstLineIndentEm: 1 }),
  caption: st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 400, fontSizePt: 8, leadingPt: 11, color: 'muted' }),
  folio: st({ fontFamily: 'Mukta', fontWeight: 700, fontSizePt: 11.5, leadingPt: 14, color: 'paper' }),
  imprint: st({ fontFamily: 'Mukta', fontWeight: 500, fontSizePt: 8.5, leadingPt: 11, align: 'center' }),
  kicker: st({ fontFamily: 'Mukta', fontWeight: 700, fontSizePt: 9.5, leadingPt: 12, color: 'accent' }),
  sectionLabel: st({ fontFamily: 'Mukta', fontWeight: 800, fontSizePt: 12, leadingPt: 15, color: 'blue' }),
  adLabel: st({ fontFamily: 'Mukta', fontWeight: 600, fontSizePt: 7, leadingPt: 9, color: 'muted' }),
};

const PAGE = { ...HOUSE_TRIM, margins: { top: 12, right: 10, bottom: 12, left: 10 } };

const variant = (lang: Lang) => ({
  language: lang,
  page: PAGE,
  palette: PALETTE,
  typography: scaleDisplay(lang === 'hi' ? HI_TYPE : EN_TYPE),
  pages: [frontPage(lang), insideEnglish(lang), insideHindiA(lang), insideHindiB(lang)],
});

export const TT_REF_001_OFFICIAL: FamilySpecInput = {
  schemaVersion: 1,
  familyKey: 'TT-REF-001',
  name: 'TriEagle Times — Official',
  category: 'OFFICIAL_REFERENCE',
  description:
    "The publisher's own design, rebuilt from the reference issue: logo masthead with red-ruled section and RNI ears and a blue issue strip, a photograph-led front page with the main headline over the picture, condensed banner headlines and blue folio bars inside.",
  styleTags: ['official', 'reference', 'ten-column', 'condensed-headlines', 'photo-overlay', 'blue-folio'],
  identity: {
    mastheadComposition: 'Official logo centred between a red-ruled section list (left) and red-ruled RNI particulars (right); spaced tagline; blue issue strip with volume, issue, city and date, pages, price and editor.',
    headlineHierarchy: 'Display headline over the lead photograph (Anton, 40–80 pt), condensed banners inside (Oswald, 22–56 pt), centred bold sans front lead (Arimo, 17–30 pt).',
    gridStrategy: '10 columns × 80 rows, 3.5 mm gutters; front 4 + 6 split; inside 8 + 2 and five-column bodies built from 2-column modules.',
    imageStrategy: 'Dominant front photograph carrying the headline; inside photographs set within the column structure between text columns.',
    whitespaceStrategy: 'Dense, traditional Indian newspaper colour; dotted rules separate stories instead of open space.',
    adStrategy: 'No fixed advertisement positions; ads are added in the designer where booked.',
  },
  version: 1,
  variants: { en: variant('en'), hi: variant('hi') },
};
