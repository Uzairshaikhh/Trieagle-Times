/**
 * TT-CLE-001 "The Ledger" — reference family (Classic English Newspaper).
 *
 * A six-column broadsheet in the classic English tradition: centred masthead over
 * a hairline double rule, a four-column lead with a dominant photograph, a two-column
 * right rail with a news index, and a full-width bottom advertisement strip.
 *
 * The Hindi variant is a typographic and structural adaptation, not a word swap:
 * Devanagari faces, ~1.4 body leading for matras and conjuncts, no letter-spacing or
 * uppercase transforms, and deeper headline modules because Devanagari headlines set
 * on the shirorekha need more vertical room at equivalent optical size.
 */
import type { BlockSpec, FamilySpecInput, PageSpec, TextStyle } from '../schema.js';
import { HOUSE_TRIM, scaleDisplay } from './scale.js';

type Lang = 'en' | 'hi';
type BlockInput = Omit<BlockSpec, 'layer' | 'isProtected' | 'props'> & Partial<Pick<BlockSpec, 'layer' | 'isProtected' | 'props'>>;
type PageInput = Omit<PageSpec, 'grid' | 'blocks'> & { grid: Omit<PageSpec['grid'], 'rowGutterMm'> & { rowGutterMm?: number }; blocks: BlockInput[] };

const COLS = 6;
const ROWS = 48;

const b = (
  id: string,
  type: BlockSpec['type'],
  col: number,
  span: number,
  row: number,
  rowSpan: number,
  extra: Partial<BlockInput> = {},
): BlockInput => ({ id, type, frame: { col, span, row, rowSpan }, ...extra });

const ad = (id: string, col: number, span: number, row: number, rowSpan: number, lang: Lang, placement: string) =>
  b(id, 'AD_ZONE', col, span, row, rowSpan, {
    isProtected: true,
    slot: { kind: 'ad', priority: 1 },
    props: { label: lang === 'hi' ? 'विज्ञापन' : 'ADVERTISEMENT', placement, labelStyle: 'adLabel' },
  });

const folio = (lang: Lang, page: number, section: string) =>
  b('folio', 'FOLIO', 0, COLS, 0, 1, { style: 'folio', props: { pageNumber: page, section, showDate: true, showEdition: true, rule: 'below-hairline' } });

/** Headline module height in rows. Devanagari gets an extra row at equivalent optical size. */
const H = (lang: Lang, base: number) => (lang === 'hi' ? base + 1 : base);

function frontPage(lang: Lang): PageInput {
  const h = H(lang, 3);
  const top = 6; // below masthead (0–4) and breaking strip (5)
  const leadImg = top + h + 1;
  const leadText = leadImg + 11;
  const lowerBand = 34;
  return {
    role: 'FRONT',
    grid: { columns: COLS, gutterMm: 4, rows: ROWS },
    blocks: [
      b('masthead', 'MASTHEAD', 0, COLS, 0, 5, {
        isProtected: true,
        props: { composition: 'centred-with-ears', rule: 'double-hairline-below', showSections: true, showRegistration: true, showTagline: true },
      }),
      b('breaking', 'BREAKING_STRIP', 0, COLS, 5, 1, { style: 'breaking', props: { background: 'accent' } }),
      // Lead story (4 columns)
      b('lead-kicker', 'KICKER', 0, 4, top, 1, { style: 'kicker', slot: { kind: 'lead', priority: 1, group: 'lead' } }),
      b('lead-head', 'HEADLINE', 0, 4, top + 1, h, { style: 'headlineLead', slot: { kind: 'lead', priority: 1, group: 'lead' } }),
      b('lead-image', 'IMAGE', 0, 4, leadImg, 10, { slot: { kind: 'photo', priority: 1, group: 'lead' }, props: { fit: 'cover', minPpi: 200 } }),
      b('lead-caption', 'CAPTION', 0, 4, leadImg + 10, 1, { style: 'caption', slot: { kind: 'lead', priority: 1, group: 'lead' } }),
      b('lead-text-1', 'TEXT_FLOW', 0, 2, leadText, lowerBand - leadText, { style: 'bodyText', thread: { id: 'lead', order: 0 }, slot: { kind: 'lead', priority: 1, group: 'lead' }, props: { columns: 2, dropCap: true } }),
      b('lead-text-2', 'TEXT_FLOW', 2, 2, leadText, lowerBand - leadText, { style: 'bodyText', thread: { id: 'lead', order: 1 }, slot: { kind: 'lead', priority: 1, group: 'lead' }, props: { columns: 2, continuation: 'jump-line' } }),
      // Right rail (2 columns)
      b('second-head', 'HEADLINE', 4, 2, top, h, { style: 'headline', slot: { kind: 'secondary', priority: 2, group: 'second' } }),
      b('second-deck', 'SUBHEADLINE', 4, 2, top + h, 2, { style: 'deck', slot: { kind: 'secondary', priority: 2, group: 'second' } }),
      b('second-text', 'TEXT_FLOW', 4, 2, top + h + 2, 12, { style: 'bodyText', slot: { kind: 'secondary', priority: 2, group: 'second' }, props: { columns: 2 } }),
      b('index', 'INDEX_BOX', 4, 2, top + h + 14, 8, { style: 'index', props: { title: lang === 'hi' ? 'अंदर के पन्नों पर' : 'INSIDE', border: 'top-heavy-rule' } }),
      b('brief-head', 'HEADLINE', 4, 2, top + h + 22, h - 1, { style: 'headlineSmall', slot: { kind: 'brief', priority: 3, group: 'brief' } }),
      b('brief-text', 'TEXT_FLOW', 4, 2, top + h + 22 + (h - 1), 42 - (top + h + 22 + (h - 1)), { style: 'bodyText', slot: { kind: 'brief', priority: 3, group: 'brief' }, props: { columns: 2 } }),
      // Lower band (two stories under the lead)
      b('lower-a-head', 'HEADLINE', 0, 2, lowerBand, h - 1, { style: 'headlineSmall', slot: { kind: 'secondary', priority: 4, group: 'lower-a' } }),
      b('lower-a-text', 'TEXT_FLOW', 0, 2, lowerBand + h - 1, 42 - (lowerBand + h - 1), { style: 'bodyText', slot: { kind: 'secondary', priority: 4, group: 'lower-a' }, props: { columns: 2 } }),
      b('lower-b-head', 'HEADLINE', 2, 2, lowerBand, h - 1, { style: 'headlineSmall', slot: { kind: 'secondary', priority: 5, group: 'lower-b' } }),
      b('lower-b-text', 'TEXT_FLOW', 2, 2, lowerBand + h - 1, 42 - (lowerBand + h - 1), { style: 'bodyText', slot: { kind: 'secondary', priority: 5, group: 'lower-b' }, props: { columns: 2 } }),
      ad('ad-front-strip', 0, COLS, 42, 6, lang, 'front-bottom-strip'),
    ],
  };
}

function nationalPage(lang: Lang): PageInput {
  const h = H(lang, 3);
  return {
    role: 'NATIONAL_STATE',
    sectionLabel: lang === 'hi' ? 'देश-प्रदेश' : 'National & State',
    grid: { columns: COLS, gutterMm: 4, rows: ROWS },
    blocks: [
      folio(lang, 2, lang === 'hi' ? 'देश-प्रदेश' : 'NATIONAL & STATE'),
      b('section', 'SECTION_LABEL', 0, 4, 1, 1, { style: 'sectionLabel' }),
      b('top-head', 'HEADLINE', 0, 4, 2, h, { style: 'headline', slot: { kind: 'lead', priority: 1, group: 'top' } }),
      b('top-image', 'IMAGE', 0, 2, 2 + h, 10, { slot: { kind: 'photo', priority: 1, group: 'top' }, props: { fit: 'cover' } }),
      b('top-caption', 'CAPTION', 0, 2, 12 + h, 1, { style: 'caption', slot: { kind: 'lead', priority: 1, group: 'top' } }),
      b('top-text', 'TEXT_FLOW', 2, 2, 2 + h, 11, { style: 'bodyText', slot: { kind: 'lead', priority: 1, group: 'top' }, props: { columns: 2 } }),
      // Editorial / opinion column — the classic broadsheet "leader" position
      b('edit-label', 'SECTION_LABEL', 4, 2, 1, 1, { style: 'sectionLabel', props: { text: lang === 'hi' ? 'संपादकीय' : 'Editorial' } }),
      b('edit-head', 'HEADLINE', 4, 2, 2, h, { style: 'headlineOpinion', slot: { kind: 'opinion', priority: 1, group: 'leader' } }),
      b('edit-text', 'TEXT_FLOW', 4, 2, 2 + h, 22, { style: 'bodyOpinion', slot: { kind: 'opinion', priority: 1, group: 'leader' }, props: { columns: 1, rule: 'left-hairline' } }),
      b('corrections', 'CORRECTIONS', 4, 2, 24 + h, 5, { isProtected: true, style: 'caption', props: { title: lang === 'hi' ? 'सुधार एवं स्पष्टीकरण' : 'Corrections & Clarifications' } }),
      // Second band: state + legal
      b('state-head', 'HEADLINE', 0, 2, 13 + h, h - 1, { style: 'headlineSmall', slot: { kind: 'secondary', priority: 2, group: 'state' } }),
      b('state-text', 'TEXT_FLOW', 0, 2, 12 + 2 * h, 34 - (12 + 2 * h), { style: 'bodyText', slot: { kind: 'secondary', priority: 2, group: 'state' } }),
      b('legal-head', 'HEADLINE', 2, 2, 13 + h, h - 1, { style: 'headlineSmall', slot: { kind: 'secondary', priority: 3, group: 'legal' } }),
      b('legal-text', 'TEXT_FLOW', 2, 2, 12 + 2 * h, 34 - (12 + 2 * h), { style: 'bodyText', slot: { kind: 'secondary', priority: 3, group: 'legal' } }),
      // Bottom: briefs + quarter-page ad
      b('briefs', 'TEXT_FLOW', 0, 3, 34, 14, { style: 'bodyText', slot: { kind: 'brief', priority: 4 }, props: { columns: 3, listing: 'briefs' } }),
      ad('ad-quarter', 3, 3, 34, 14, lang, 'inside-quarter-bottom-right'),
    ],
  };
}

function cityPage(lang: Lang): PageInput {
  const h = H(lang, 3);
  return {
    role: 'CITY_REGIONAL',
    sectionLabel: lang === 'hi' ? 'शहर एवं क्षेत्र' : 'City & Region',
    grid: { columns: COLS, gutterMm: 4, rows: ROWS },
    blocks: [
      folio(lang, 3, lang === 'hi' ? 'शहर एवं क्षेत्र' : 'CITY & REGION'),
      // Investigation feature across the top: wide photo, headline beneath
      b('inv-kicker', 'KICKER', 0, 6, 1, 1, { style: 'kicker', props: { text: lang === 'hi' ? 'अन्वेषण' : 'INVESTIGATION' } }),
      b('inv-image', 'IMAGE', 0, 4, 2, 13, { slot: { kind: 'photo', priority: 1, group: 'inv' }, props: { fit: 'cover' } }),
      b('inv-head', 'HEADLINE', 4, 2, 2, h + 2, { style: 'headline', slot: { kind: 'feature', priority: 1, group: 'inv' } }),
      b('inv-deck', 'SUBHEADLINE', 4, 2, 4 + h, 3, { style: 'deck', slot: { kind: 'feature', priority: 1, group: 'inv' } }),
      b('inv-quote', 'PULL_QUOTE', 4, 2, 7 + h, 15 - (7 + h), { style: 'pullQuote', slot: { kind: 'feature', priority: 1, group: 'inv' } }),
      b('inv-caption', 'CAPTION', 0, 4, 15, 1, { style: 'caption', slot: { kind: 'feature', priority: 1, group: 'inv' } }),
      b('inv-text', 'TEXT_FLOW', 0, 6, 16, 12, { style: 'bodyText', slot: { kind: 'feature', priority: 1, group: 'inv' }, props: { columns: 6 } }),
      // City round-up column + two community stories + vertical ad
      b('city-label', 'SECTION_LABEL', 0, 2, 28, 1, { style: 'sectionLabel', props: { text: lang === 'hi' ? 'शहर में आज' : 'Around the City' } }),
      b('city-briefs', 'TEXT_FLOW', 0, 2, 29, 19, { style: 'bodyText', slot: { kind: 'listing', priority: 3 }, props: { columns: 1, listing: 'briefs', bulletRule: true } }),
      b('com-a-head', 'HEADLINE', 2, 2, 28, h - 1, { style: 'headlineSmall', slot: { kind: 'secondary', priority: 2, group: 'com-a' } }),
      b('com-a-text', 'TEXT_FLOW', 2, 2, 27 + h, 21 - h, { style: 'bodyText', slot: { kind: 'secondary', priority: 2, group: 'com-a' } }),
      ad('ad-vertical', 4, 2, 28, 20, lang, 'inside-vertical-half'),
    ],
  };
}

function backPage(lang: Lang): PageInput {
  const h = H(lang, 3);
  return {
    role: 'BACK',
    grid: { columns: COLS, gutterMm: 4, rows: ROWS },
    blocks: [
      folio(lang, 4, lang === 'hi' ? 'खेल • व्यापार • तकनीक' : 'SPORTS • BUSINESS • TECHNOLOGY'),
      // Sports lead
      b('sport-label', 'SECTION_LABEL', 0, 4, 1, 1, { style: 'sectionLabel', props: { text: lang === 'hi' ? 'खेल' : 'Sport' } }),
      b('sport-image', 'IMAGE', 0, 4, 2, 11, { slot: { kind: 'photo', priority: 1, group: 'sport' }, props: { fit: 'cover' } }),
      b('sport-caption', 'CAPTION', 0, 4, 12, 1, { style: 'caption', layer: 'overlay', slot: { kind: 'lead', priority: 1, group: 'sport' } }),
      b('sport-head', 'HEADLINE', 0, 4, 13, h, { style: 'headline', slot: { kind: 'lead', priority: 1, group: 'sport' } }),
      b('sport-text', 'TEXT_FLOW', 0, 4, 13 + h, 24 - h, { style: 'bodyText', slot: { kind: 'lead', priority: 1, group: 'sport' }, props: { columns: 4 } }),
      // Business rail with market box
      b('biz-label', 'SECTION_LABEL', 4, 2, 1, 1, { style: 'sectionLabel', props: { text: lang === 'hi' ? 'व्यापार' : 'Business' } }),
      b('biz-markets', 'INDEX_BOX', 4, 2, 2, 7, { style: 'index', props: { title: lang === 'hi' ? 'बाज़ार' : 'MARKETS', kind: 'data-table', tint: 'tint' } }),
      b('biz-head', 'HEADLINE', 4, 2, 9, h, { style: 'headlineSmall', slot: { kind: 'secondary', priority: 2, group: 'biz' } }),
      b('biz-text', 'TEXT_FLOW', 4, 2, 9 + h, 11, { style: 'bodyText', slot: { kind: 'secondary', priority: 2, group: 'biz' } }),
      b('tech-label', 'SECTION_LABEL', 4, 2, 20 + h, 1, { style: 'sectionLabel', props: { text: lang === 'hi' ? 'तकनीक एवं जीवनशैली' : 'Technology & Life' } }),
      b('tech-text', 'TEXT_FLOW', 4, 2, 21 + h, 16 - h, { style: 'bodyText', slot: { kind: 'brief', priority: 3 }, props: { columns: 1, listing: 'briefs' } }),
      // Classifieds + ad + imprint
      b('classifieds', 'CLASSIFIEDS', 0, 3, 37, 9, { isProtected: true, style: 'classified', props: { label: lang === 'hi' ? 'वर्गीकृत विज्ञापन' : 'CLASSIFIEDS', columns: 3 } }),
      ad('ad-back', 3, 3, 37, 9, lang, 'back-bottom-half'),
      b('imprint', 'IMPRINT', 0, COLS, 46, 2, { isProtected: true, style: 'imprint', props: { source: 'publication-profile', rule: 'above-hairline' } }),
    ],
  };
}

const PALETTE = {
  ink: '#171717',
  muted: '#626262',
  accent: '#C60202',
  navy: '#011C34',
  rule: '#BDB8AD',
  tint: '#F4F3EF',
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
  headlineLead: st({ fontFamily: 'Source Serif 4', fontWeight: 700, fontSizePt: 54, leadingPt: 56, fit: { minSizePt: 28, maxSizePt: 66 } }),
  headline: st({ fontFamily: 'Source Serif 4', fontWeight: 700, fontSizePt: 30, leadingPt: 32, fit: { minSizePt: 24, maxSizePt: 36 } }),
  headlineSmall: st({ fontFamily: 'Source Serif 4', fontWeight: 600, fontSizePt: 20, leadingPt: 22, fit: { minSizePt: 16, maxSizePt: 24 } }),
  headlineOpinion: st({ fontFamily: 'Source Serif 4', fontWeight: 400, italic: true, fontSizePt: 24, leadingPt: 27, fit: { minSizePt: 18, maxSizePt: 28 } }),
  deck: st({ fontFamily: 'Source Serif 4', fontWeight: 400, italic: true, fontSizePt: 13, leadingPt: 16, color: 'muted' }),
  kicker: st({ fontFamily: 'Inter', fontWeight: 700, fontSizePt: 8, leadingPt: 10, trackingEm: 0.08, transform: 'uppercase', color: 'accent' }),
  bodyText: st({ fontFamily: 'Source Serif 4', fontWeight: 400, fontSizePt: 9.5, leadingPt: 12, align: 'justify', firstLineIndentEm: 1 }),
  bodyOpinion: st({ fontFamily: 'Source Serif 4', fontWeight: 400, fontSizePt: 10, leadingPt: 13, align: 'justify', firstLineIndentEm: 1 }),
  pullQuote: st({ fontFamily: 'Source Serif 4', fontWeight: 400, italic: true, fontSizePt: 18, leadingPt: 22, color: 'navy' }),
  caption: st({ fontFamily: 'Inter', fontWeight: 400, fontSizePt: 7.5, leadingPt: 9, color: 'muted' }),
  folio: st({ fontFamily: 'Inter', fontWeight: 600, fontSizePt: 7.5, leadingPt: 9, trackingEm: 0.06, transform: 'uppercase', color: 'muted' }),
  sectionLabel: st({ fontFamily: 'Inter', fontWeight: 800, fontSizePt: 10, leadingPt: 12, trackingEm: 0.12, transform: 'uppercase', color: 'navy' }),
  breaking: st({ fontFamily: 'Inter', fontWeight: 700, fontSizePt: 9, leadingPt: 11, trackingEm: 0.04, transform: 'uppercase', color: 'paper' }),
  index: st({ fontFamily: 'Inter', fontWeight: 500, fontSizePt: 8, leadingPt: 10.5 }),
  classified: st({ fontFamily: 'Inter', fontWeight: 400, fontSizePt: 7, leadingPt: 8.5 }),
  imprint: st({ fontFamily: 'Inter', fontWeight: 400, fontSizePt: 6.5, leadingPt: 8, color: 'muted' }),
  adLabel: st({ fontFamily: 'Inter', fontWeight: 600, fontSizePt: 6, leadingPt: 7, trackingEm: 0.1, transform: 'uppercase', color: 'muted' }),
};

/** Devanagari adaptation: no tracking/uppercase, deeper leading, optically matched sizes. */
const HI_TYPE: Record<string, TextStyle> = {
  headlineLead: st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 800, fontSizePt: 50, leadingPt: 62, fit: { minSizePt: 28, maxSizePt: 60 } }),
  headline: st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 700, fontSizePt: 28, leadingPt: 36, fit: { minSizePt: 22, maxSizePt: 34 } }),
  headlineSmall: st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 700, fontSizePt: 19, leadingPt: 25, fit: { minSizePt: 15, maxSizePt: 22 } }),
  headlineOpinion: st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 600, fontSizePt: 22, leadingPt: 29, fit: { minSizePt: 17, maxSizePt: 26 } }),
  deck: st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 400, fontSizePt: 12.5, leadingPt: 18, color: 'muted' }),
  kicker: st({ fontFamily: 'Mukta', fontWeight: 700, fontSizePt: 9.5, leadingPt: 12, color: 'accent' }),
  bodyText: st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 400, fontSizePt: 10, leadingPt: 14, align: 'justify', firstLineIndentEm: 1 }),
  bodyOpinion: st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 400, fontSizePt: 10.5, leadingPt: 15, align: 'justify', firstLineIndentEm: 1 }),
  pullQuote: st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 500, fontSizePt: 17, leadingPt: 24, color: 'navy' }),
  caption: st({ fontFamily: 'Mukta', fontWeight: 400, fontSizePt: 8.5, leadingPt: 11, color: 'muted' }),
  folio: st({ fontFamily: 'Mukta', fontWeight: 600, fontSizePt: 8.5, leadingPt: 11, color: 'muted' }),
  sectionLabel: st({ fontFamily: 'Mukta', fontWeight: 800, fontSizePt: 12, leadingPt: 15, color: 'navy' }),
  breaking: st({ fontFamily: 'Mukta', fontWeight: 700, fontSizePt: 10, leadingPt: 13, color: 'paper' }),
  index: st({ fontFamily: 'Mukta', fontWeight: 500, fontSizePt: 9, leadingPt: 12 }),
  classified: st({ fontFamily: 'Mukta', fontWeight: 400, fontSizePt: 8, leadingPt: 10.5 }),
  imprint: st({ fontFamily: 'Mukta', fontWeight: 400, fontSizePt: 7.5, leadingPt: 9.5, color: 'muted' }),
  adLabel: st({ fontFamily: 'Mukta', fontWeight: 600, fontSizePt: 7, leadingPt: 9, color: 'muted' }),
};

const PAGE = { ...HOUSE_TRIM, margins: { top: 12, right: 10, bottom: 12, left: 10 } };

const variant = (lang: Lang) => ({
  language: lang,
  page: PAGE,
  palette: PALETTE,
  typography: scaleDisplay(lang === 'hi' ? HI_TYPE : EN_TYPE),
  pages: [frontPage(lang), nationalPage(lang), cityPage(lang), backPage(lang)],
});

export const TT_CLE_001_LEDGER: FamilySpecInput = {
  schemaVersion: 1,
  familyKey: 'TT-CLE-001',
  name: 'The Ledger',
  category: 'CLASSIC_ENGLISH',
  description:
    'Six-column classic broadsheet: centred masthead with ears over a double hairline, four-column lead with dominant photograph, two-column right rail with news index, and a full-width bottom advertisement strip.',
  styleTags: ['broadsheet', 'six-column', 'serif', 'classic', 'right-rail'],
  identity: {
    mastheadComposition: 'Centred logo flanked by section ear (left) and registration ear (right); tagline under a double hairline.',
    headlineHierarchy: 'Bold serif lead at 54 pt with fit range 40–66 pt, 30 pt secondary, 20 pt briefs, italic opinion heads.',
    gridStrategy: '6 columns × 48 modular rows, 4 mm gutters, 4+2 front-page split.',
    imageStrategy: 'One dominant 4-column photograph per page, captions in sans directly beneath.',
    whitespaceStrategy: 'Tight classic spacing; hairline column rules instead of open gutters.',
    adStrategy: 'Front: full-width bottom strip. Inside: quarter page bottom-right and vertical half. Back: half-width bottom.',
  },
  version: 1,
  variants: { en: variant('en'), hi: variant('hi') },
};
