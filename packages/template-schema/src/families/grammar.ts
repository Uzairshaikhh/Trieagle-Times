/**
 * Newspaper layout grammar used to build the template library.
 *
 * A page is a guillotine partition of its modular grid (bands split into cells, cells
 * split into stacks…), so blocks can never overlap and every area has a purpose.
 * Leaves are editorial MODULES (lead story, text story, briefs, opinion, photo, data
 * box, advertisement…), which expand into concrete blocks (kicker, headline, photo,
 * caption, text frame) following newspaper conventions. Hindi variants keep the same
 * partition, but headline modules get an extra row (Devanagari set on the shirorekha
 * needs more vertical room), so the text below them is one row shorter.
 */
import type { BlockSpec, PageSpec } from '../schema.js';

export type Lang = 'en' | 'hi';

export type ModuleKind =
  | 'masthead'
  | 'folio'
  | 'breaking'
  | 'promo'
  | 'lead'
  | 'leadSide'
  | 'leadOverlay'
  | 'story'
  | 'storyImg'
  | 'briefs'
  | 'opinion'
  | 'photo'
  | 'quote'
  | 'data'
  | 'index'
  | 'ad'
  | 'classifieds'
  | 'corrections'
  | 'imprint'
  | 'label';

export interface Leaf {
  m: ModuleKind;
  /** Free-form options for the module (e.g. `{ imgRows: 12 }`, `{ text: 'Sport' }`). */
  o?: Record<string, unknown>;
}
/** Split node: `h` stacks parts top-to-bottom (sizes in rows), `v` places them side by side (sizes in columns). */
export interface Split {
  d: 'h' | 'v';
  p: [number, Node][];
}
export type Node = Leaf | Split;

export const leaf = (m: ModuleKind, o?: Record<string, unknown>): Leaf => ({ m, ...(o ? { o } : {}) });
export const rows = (...p: [number, Node][]): Split => ({ d: 'h', p });
export const cols = (...p: [number, Node][]): Split => ({ d: 'v', p });

interface Ctx {
  lang: Lang;
  blocks: BlockSpec[];
  n: number;
  /** Headline rows at a given cell width (columns), before the Hindi extra row. */
  headRows: (w: number, lead: boolean) => number;
  pageNumber: number;
  section: string;
  sectionHi: string;
  totalCols: number;
}

const L = (ctx: Ctx, en: string, hi: string) => (ctx.lang === 'hi' ? hi : en);

function add(ctx: Ctx, id: string, type: BlockSpec['type'], col: number, span: number, row: number, rowSpan: number, extra: Partial<BlockSpec> = {}) {
  if (span < 1 || rowSpan < 1) throw new Error(`Module part "${id}" has no room (${span}×${rowSpan})`);
  ctx.blocks.push({ id, type, frame: { col, span, row, rowSpan }, layer: 'base', isProtected: false, props: {}, ...extra } as BlockSpec);
}

/** Expands one module into blocks inside the rectangle (x, y, w, h) in grid units. */
function expand(ctx: Ctx, lf: Leaf, x: number, y: number, w: number, h: number) {
  const id = `${lf.m.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}-${++ctx.n}`;
  const o = lf.o ?? {};
  const hiExtra = ctx.lang === 'hi' ? 1 : 0;
  const group = id;
  const slot = (kind: NonNullable<BlockSpec['slot']>['kind'], priority: number) => ({ slot: { kind, priority, group } });
  const textCols = (cw: number) => Math.max(1, Math.min(cw, Number(o['textCols'] ?? cw)));
  switch (lf.m) {
    case 'masthead':
      add(ctx, 'masthead', 'MASTHEAD', x, w, y, h, { isProtected: true, props: { composition: o['composition'] ?? 'centred-with-ears', rule: o['rule'] ?? 'double-hairline-below', showSections: true, showRegistration: true, showTagline: true } });
      return;
    case 'folio':
      add(ctx, 'folio', 'FOLIO', x, w, y, h, { style: 'folio', props: { pageNumber: ctx.pageNumber, section: L(ctx, ctx.section, ctx.sectionHi), showDate: true, showEdition: true, rule: o['rule'] ?? 'below-hairline' } });
      return;
    case 'breaking':
      add(ctx, id, 'BREAKING_STRIP', x, w, y, h, { style: 'breaking', props: { background: o['background'] ?? 'accent' } });
      return;
    case 'promo':
      add(ctx, id, 'INDEX_BOX', x, w, y, h, { style: 'index', props: { kind: 'promo-strip', title: L(ctx, 'INSIDE TODAY', 'आज अंदर'), items: Math.max(2, Math.min(5, w)) } });
      return;
    case 'label':
      add(ctx, id, 'SECTION_LABEL', x, w, y, h, { style: 'sectionLabel', props: { text: L(ctx, String(o['text'] ?? ctx.section), String(o['textHi'] ?? ctx.sectionHi)) } });
      return;
    case 'index':
      add(ctx, id, 'INDEX_BOX', x, w, y, h, { style: 'index', props: { title: L(ctx, 'INSIDE', 'अंदर के पन्नों पर'), border: o['border'] ?? 'top-heavy-rule' } });
      return;
    case 'data':
      add(ctx, id, 'INDEX_BOX', x, w, y, h, { style: 'index', props: { kind: 'data-table', title: L(ctx, String(o['title'] ?? 'MARKETS'), String(o['titleHi'] ?? 'बाज़ार')), tint: 'tint' } });
      return;
    case 'quote':
      add(ctx, id, 'PULL_QUOTE', x, w, y, h, { style: 'pullQuote', ...slot('feature', 5) });
      return;
    case 'ad':
      add(ctx, id, 'AD_ZONE', x, w, y, h, { isProtected: true, slot: { kind: 'ad', priority: 1 }, props: { label: L(ctx, 'ADVERTISEMENT', 'विज्ञापन'), placement: String(o['placement'] ?? `p${ctx.pageNumber}-${w}x${h}`), labelStyle: 'adLabel' } });
      return;
    case 'classifieds':
      add(ctx, id, 'CLASSIFIEDS', x, w, y, h, { isProtected: true, style: 'classified', props: { label: L(ctx, 'CLASSIFIEDS', 'वर्गीकृत विज्ञापन'), columns: w } });
      return;
    case 'corrections':
      add(ctx, 'corrections', 'CORRECTIONS', x, w, y, h, { isProtected: true, style: 'caption', props: { title: L(ctx, 'Corrections & Clarifications', 'सुधार एवं स्पष्टीकरण') } });
      return;
    case 'imprint':
      add(ctx, 'imprint', 'IMPRINT', x, w, y, h, { isProtected: true, style: 'imprint', props: { source: 'publication-profile', rule: 'above-hairline' } });
      return;
    case 'photo': {
      const head = o['head'] ? ctx.headRows(w, false) - 1 + hiExtra : 0;
      add(ctx, `${id}-image`, 'IMAGE', x, w, y, h - 1 - head, { ...slot('photo', Number(o['priority'] ?? 3)), props: { fit: 'cover' } });
      add(ctx, `${id}-caption`, 'CAPTION', x, w, y + h - 1 - head, 1, { style: 'caption', ...slot('photo', Number(o['priority'] ?? 3)) });
      if (head) add(ctx, `${id}-head`, 'HEADLINE', x, w, y + h - head, head, { style: 'headlineSmall', ...slot('photo', Number(o['priority'] ?? 3)) });
      return;
    }
    case 'briefs': {
      add(ctx, `${id}-label`, 'SECTION_LABEL', x, w, y, 1, { style: 'sectionLabel', props: { text: L(ctx, String(o['text'] ?? 'In Brief'), String(o['textHi'] ?? 'संक्षेप में')) } });
      add(ctx, `${id}-text`, 'TEXT_FLOW', x, w, y + 1, h - 1, { style: 'bodyText', ...slot('brief', Number(o['priority'] ?? 6)), props: { columns: textCols(w), listing: 'briefs', bulletRule: true } });
      return;
    }
    case 'opinion': {
      const hh = ctx.headRows(w, false) + hiExtra;
      add(ctx, `${id}-label`, 'SECTION_LABEL', x, w, y, 1, { style: 'sectionLabel', props: { text: L(ctx, String(o['text'] ?? 'Opinion'), String(o['textHi'] ?? 'विचार')) } });
      add(ctx, `${id}-head`, 'HEADLINE', x, w, y + 1, hh, { style: 'headlineOpinion', ...slot('opinion', Number(o['priority'] ?? 4)) });
      add(ctx, `${id}-byline`, 'BYLINE', x, w, y + 1 + hh, 1, { style: 'caption', ...slot('opinion', Number(o['priority'] ?? 4)) });
      add(ctx, `${id}-text`, 'TEXT_FLOW', x, w, y + 2 + hh, h - 2 - hh, { style: 'bodyOpinion', ...slot('opinion', Number(o['priority'] ?? 4)), props: { columns: textCols(w), rule: 'left-hairline' } });
      return;
    }
    case 'story': {
      const hh = ctx.headRows(w, false) + hiExtra;
      const deck = o['deck'] ? 2 : 0;
      add(ctx, `${id}-head`, 'HEADLINE', x, w, y, hh, { style: w >= 3 ? 'headline' : 'headlineSmall', ...slot('secondary', Number(o['priority'] ?? 3)) });
      if (deck) add(ctx, `${id}-deck`, 'SUBHEADLINE', x, w, y + hh, deck, { style: 'deck', ...slot('secondary', Number(o['priority'] ?? 3)) });
      add(ctx, `${id}-text`, 'TEXT_FLOW', x, w, y + hh + deck, h - hh - deck, { style: 'bodyText', ...slot('secondary', Number(o['priority'] ?? 3)), props: { columns: textCols(w) } });
      return;
    }
    case 'storyImg': {
      // Secondary story with a small photo above the headline.
      const img = Number(o['imgRows'] ?? Math.max(4, Math.round(h * 0.38)));
      const hh = ctx.headRows(w, false) + hiExtra;
      add(ctx, `${id}-image`, 'IMAGE', x, w, y, img, { ...slot('photo', Number(o['priority'] ?? 3)), props: { fit: 'cover' } });
      add(ctx, `${id}-head`, 'HEADLINE', x, w, y + img, hh, { style: 'headlineSmall', ...slot('secondary', Number(o['priority'] ?? 3)) });
      add(ctx, `${id}-text`, 'TEXT_FLOW', x, w, y + img + hh, h - img - hh, { style: 'bodyText', ...slot('secondary', Number(o['priority'] ?? 3)), props: { columns: textCols(w) } });
      return;
    }
    case 'lead':
    case 'leadOverlay': {
      // Kicker, headline, (deck), photo + caption, then text. `imageFirst` puts the photo on top.
      const hh = ctx.headRows(w, true) + hiExtra;
      const deck = o['deck'] ? 2 : 0;
      const img = Number(o['imgRows'] ?? Math.max(6, Math.round(h * 0.42)));
      const pr = Number(o['priority'] ?? 1);
      const s = (k: NonNullable<BlockSpec['slot']>['kind']) => slot(k, pr);
      if (lf.m === 'leadOverlay') {
        // Magazine-style: headline set over the lower part of a dominant photograph.
        add(ctx, `${id}-image`, 'IMAGE', x, w, y, img, { ...s('photo'), props: { fit: 'cover', overlayGradient: 'bottom' } });
        add(ctx, `${id}-head`, 'HEADLINE', x, w, y + img - hh, hh, { style: 'headlineLead', layer: 'overlay', ...s('lead'), props: { color: 'paper' } });
        add(ctx, `${id}-caption`, 'CAPTION', x, w, y + img, 1, { style: 'caption', ...s('lead') });
        if (deck) add(ctx, `${id}-deck`, 'SUBHEADLINE', x, w, y + img + 1, deck, { style: 'deck', ...s('lead') });
        add(ctx, `${id}-text`, 'TEXT_FLOW', x, w, y + img + 1 + deck, h - img - 1 - deck, { style: 'bodyText', ...s('lead'), props: { columns: textCols(w), dropCap: true } });
        return;
      }
      if (o['imageFirst']) {
        add(ctx, `${id}-image`, 'IMAGE', x, w, y, img, { ...s('photo'), props: { fit: 'cover' } });
        add(ctx, `${id}-caption`, 'CAPTION', x, w, y + img, 1, { style: 'caption', ...s('lead') });
        add(ctx, `${id}-kicker`, 'KICKER', x, w, y + img + 1, 1, { style: 'kicker', ...s('lead') });
        add(ctx, `${id}-head`, 'HEADLINE', x, w, y + img + 2, hh, { style: 'headlineLead', ...s('lead') });
        if (deck) add(ctx, `${id}-deck`, 'SUBHEADLINE', x, w, y + img + 2 + hh, deck, { style: 'deck', ...s('lead') });
        add(ctx, `${id}-text`, 'TEXT_FLOW', x, w, y + img + 2 + hh + deck, h - img - 2 - hh - deck, { style: 'bodyText', ...s('lead'), props: { columns: textCols(w), dropCap: Boolean(o['dropCap']) } });
      } else {
        add(ctx, `${id}-kicker`, 'KICKER', x, w, y, 1, { style: 'kicker', ...s('lead') });
        add(ctx, `${id}-head`, 'HEADLINE', x, w, y + 1, hh, { style: 'headlineLead', ...s('lead') });
        if (deck) add(ctx, `${id}-deck`, 'SUBHEADLINE', x, w, y + 1 + hh, deck, { style: 'deck', ...s('lead') });
        add(ctx, `${id}-image`, 'IMAGE', x, w, y + 1 + hh + deck, img, { ...s('photo'), props: { fit: 'cover' } });
        add(ctx, `${id}-caption`, 'CAPTION', x, w, y + 1 + hh + deck + img, 1, { style: 'caption', ...s('lead') });
        add(ctx, `${id}-text`, 'TEXT_FLOW', x, w, y + 2 + hh + deck + img, h - 2 - hh - deck - img, { style: 'bodyText', ...s('lead'), props: { columns: textCols(w), dropCap: Boolean(o['dropCap']) } });
      }
      return;
    }
    case 'leadSide': {
      // Photo on one side, headline and text on the other (needs ≥ 4 columns).
      const iw = Number(o['imgCols'] ?? Math.ceil(w / 2));
      const left = o['imageRight'] ? x + w - iw : x;
      const tx = o['imageRight'] ? x : x + iw;
      const tw = w - iw;
      const hh = ctx.headRows(tw, true) + hiExtra;
      const pr = Number(o['priority'] ?? 1);
      add(ctx, `${id}-image`, 'IMAGE', left, iw, y, h - 1, { ...slot('photo', pr), props: { fit: 'cover' } });
      add(ctx, `${id}-caption`, 'CAPTION', left, iw, y + h - 1, 1, { style: 'caption', ...slot('lead', pr) });
      add(ctx, `${id}-kicker`, 'KICKER', tx, tw, y, 1, { style: 'kicker', ...slot('lead', pr) });
      add(ctx, `${id}-head`, 'HEADLINE', tx, tw, y + 1, hh, { style: 'headlineLead', ...slot('lead', pr) });
      add(ctx, `${id}-text`, 'TEXT_FLOW', tx, tw, y + 1 + hh, h - 1 - hh, { style: 'bodyText', ...slot('lead', pr), props: { columns: textCols(tw) } });
      return;
    }
  }
}

function walk(ctx: Ctx, node: Node, x: number, y: number, w: number, h: number) {
  if ('m' in node) return expand(ctx, node, x, y, w, h);
  const total = node.p.reduce((s, [n]) => s + n, 0);
  const avail = node.d === 'h' ? h : w;
  if (total !== avail) throw new Error(`Split sizes ${total} ≠ ${avail} (${node.d})`);
  let off = 0;
  for (const [size, child] of node.p) {
    if (node.d === 'h') walk(ctx, child, x, y + off, w, size);
    else walk(ctx, child, x + off, y, size, h);
    off += size;
  }
}

export interface PageRecipe {
  /** Human-readable layout idea, used in the family's identity text. */
  note?: string;
  role: PageSpec['role'];
  section: string;
  sectionHi: string;
  columns: number;
  rows: number;
  gutterMm: number;
  rowGutterMm?: number;
  background?: string;
  tree: Node;
}

/** Builds a page from its recipe for one language. */
export function buildPage(r: PageRecipe, lang: Lang, pageNumber: number, headRows: (w: number, lead: boolean) => number): PageSpec {
  const ctx: Ctx = { lang, blocks: [], n: 0, headRows, pageNumber, section: r.section, sectionHi: r.sectionHi, totalCols: r.columns };
  walk(ctx, r.tree, 0, 0, r.columns, r.rows);
  return {
    role: r.role,
    ...(r.role !== 'FRONT' ? { sectionLabel: lang === 'hi' ? r.sectionHi : r.section } : {}),
    grid: { columns: r.columns, gutterMm: r.gutterMm, rows: r.rows, rowGutterMm: r.rowGutterMm ?? 0 },
    ...(r.background ? { background: r.background } : {}),
    blocks: ctx.blocks,
  };
}
