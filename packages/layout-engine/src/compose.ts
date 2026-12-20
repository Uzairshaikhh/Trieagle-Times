/**
 * Page composition ("Compose page").
 *
 * Works on the selected design as it is — its grid, typography, masthead, adverts and the
 * arrangement of each story space (photo beside the text, photo on top, headline–photo–text or
 * text only) — but sizes everything from the stories themselves instead of from fixed boxes:
 *
 *  1. The lead story is set first, complete: headline, deck, byline, photo (never stretched;
 *     cropped only moderately), caption and text. Its text runs beside the photo and then across
 *     the full width underneath it. It takes only the height it needs.
 *  2. Every other story space then starts where the space above it ended and is given the best
 *     approved story that fits there COMPLETELY (never cut). Spaces at the bottom of their
 *     columns run to the foot of the page; when a story leaves room, further stories are stacked
 *     under it.
 *  3. Left-over room goes to larger photos and a little paragraph spacing; type never grows
 *     beyond the design and never shrinks below readability limits.
 *  4. Only the lead may continue on another page, and only when it cannot fit even at the
 *     smallest readable setting (the overflow is reported, the text is never dropped).
 *
 * Pure function: measuring goes through `Measurer` (the browser's own text engine in the designer,
 * so Devanagari is shaped and measured exactly as it prints).
 */
import { fitHeadline, flowText, PT_PER_MM } from './flow.js';
import { bodyVariants, headlineRange, type Rect } from './autofit.js';
import type { Lang, Measurer, Paragraph, TextStyleLike } from './types.js';

export type StoryPattern = 'side' | 'stack' | 'imageTop' | 'text';
export type ComposeRole = 'kicker' | 'headline' | 'deck' | 'byline' | 'quote' | 'image' | 'caption' | 'text1' | 'text2';

export interface ComposeStyles {
  kicker?: TextStyleLike | null;
  headline: TextStyleLike;
  deck?: TextStyleLike | null;
  byline?: TextStyleLike | null;
  caption?: TextStyleLike | null;
  /** The design's pull-quote style (used only to fill a gap with a line from the story itself). */
  quote?: TextStyleLike | null;
  body: TextStyleLike;
}

export interface ComposeStory {
  id: string;
  headline: string;
  deck?: string | null;
  kicker?: string | null;
  byline?: string | null;
  caption?: string | null;
  paragraphs: Paragraph[];
  photo?: { widthPx: number; heightPx: number } | null;
  dropCap?: boolean;
  /** Room for a "Continued from page …" line above the text (continued stories). */
  jumpTopMm?: number;
}

export interface ComposeSlot {
  group: string;
  /** The design's box for this story space. */
  rect: Rect;
  pattern: StoryPattern;
  imageRight?: boolean;
  /** Photo width ÷ space width in the design (side and stack patterns). */
  photoRatio?: number;
  /** The design's photo box: the photo is set at this size (cropped to fit, never enlarged beyond it). */
  photoBox?: { widthMm: number; heightMm: number } | null;
  /** Elements the design shows in this space (kicker, deck, byline are optional extras). */
  hasKicker?: boolean;
  styles: ComposeStyles;
  lead?: boolean;
  /** The story placed here now (tried first; reserved for this space). */
  storyId?: string | null;
  /** Stories stacked under this space's story last time (tried first for stacking; reserved). */
  stackedIds?: string[];
  /** The space holds a fixed story (the rest of a story continued from another page): it always
   *  stays here; if even it does not fit, the overflow is reported (it continues further). */
  fixed?: boolean;
}

export interface ComposeInput {
  lang: Lang;
  /** Left edge and width of every grid column (mm). */
  columns: { xMm: number; widthMm: number }[];
  gutterMm: number;
  slots: ComposeSlot[];
  /** Visible blocks that stay where they are (masthead, adverts, folio, opinion, briefs…). */
  obstacles: Rect[];
  /** Lowest printable line of the page (page height − bottom margin). */
  bottomMm: number;
  /** Candidate stories, most important first; the lead slot's story should be first. */
  stories: ComposeStory[];
  /** Styles for further stories stacked in a space (default: that space's own). */
  stackStyles?: ComposeStyles | null;
}

export interface PlacedBlock {
  role: ComposeRole;
  rect: Rect;
  /** Text of a pull quote (a sentence of the story). */
  text?: string;
  style?: TextStyleLike;
  columns?: number;
  imageFit?: 'fit' | 'smart';
}

export interface ComposedStory {
  storyId: string;
  /** The design's space this story uses (null: an extra story stacked under `baseGroup`'s story). */
  group: string | null;
  baseGroup: string;
  pattern: StoryPattern;
  rect: Rect;
  blocks: PlacedBlock[];
  /** Lines that could not be placed (lead only; continue it on another page). */
  overflowLines: number;
}

export interface ComposeResult {
  stories: ComposedStory[];
  /** Holes no complete story could fill (15 mm or more): filled with the paper's own house ad. */
  fillers: Rect[];
  /** Spaces left without a story (nothing suitable fitted). */
  emptyGroups: string[];
  notes: string[];
}

const mm = (pt: number) => pt / PT_PER_MM;
const r2 = (n: number) => Math.round(n * 100) / 100;
const GAP = 1.6; // between header elements
const PHOTO_GAP = 3; // photo block → text below
const STORY_GAP = 5; // between stories in a column
const MIN_STACK = 32; // smallest room worth trying another story in
const MIN_BELOW_LEAD = 45; // below this, the lead takes the whole column height

interface Tune {
  body: TextStyleLike;
  /** Largest photo height as a share of the available height. */
  photoShare: number;
  /** Photo height may grow up to this many mm (fill); null = natural / share rule. */
  photoGrowMm: number;
  paraExtraPt: number;
  headlineMin: boolean;
  /** Headline may go up to 115 % of the design size (only to use spare room). */
  headlineBig?: boolean;
  /** The text beside the photo runs on below it instead of spilling a few lines across the width. */
  sideOnly?: boolean;
  /** Extra body leading (pt), only to fill spare room: the text is set more openly, never smaller. */
  leadingExtraPt?: number;
  /** Show a pull quote (a sentence of the story) under the headline — only to fill a real gap. */
  quote?: boolean;
}

/** A sentence of the story fit to be pulled out (8–45 words, not from the opening paragraph). */
export function pullQuoteOf(story: { paragraphs: Paragraph[] }): string | null {
  const sentences = story.paragraphs.slice(1).filter((p) => (p.kind ?? 'p') === 'p').flatMap((p) => p.text.split(/(?<=[.!?।])\s+/u));
  const ok = sentences.map((t) => t.trim()).filter((t) => {
    const n = t.split(/\s+/u).length;
    return n >= 8 && n <= 45;
  });
  const best = ok.find((t) => /[“"]|\bsaid\b|ने कहा/u.test(t)) ?? ok[0];
  return best ? `“${best.replace(/^[“"]|[”"]$/gu, '')}”` : null;
}

interface StoryLayout {
  heightMm: number;
  blocks: PlacedBlock[];
  overflowLines: number;
}

/** Lays one story out in a box of columns. `targetH` null = as short as possible (≤ maxH). */
function layoutStory(story: ComposeStory, slot: ComposeSlot, styles: ComposeStyles, box: { xMm: number; yMm: number; widthMm: number; cols: number }, maxH: number, m: Measurer, lang: Lang, gutter: number, opts: { lead: boolean; pattern: StoryPattern; fillTo?: number; allowOverflow?: boolean }): StoryLayout | null {
  const { xMm: x, yMm: top, widthMm: W, cols } = box;
  const colW = (W - gutter * (cols - 1)) / cols;
  const span = (n: number) => n * colW + (n - 1) * gutter;
  const aspect = story.photo && story.photo.widthPx > 0 && story.photo.heightPx > 0 ? story.photo.heightPx / story.photo.widthPx : null;
  let pattern = opts.pattern;
  if (!aspect && pattern !== 'text') pattern = 'text';
  if (pattern === 'side' && cols < 3) pattern = 'imageTop';
  const quoteText = styles.quote ? pullQuoteOf(story) : null;
  const upper = (s: string, st: TextStyleLike) => (lang === 'en' && st.transform === 'uppercase' ? s.toUpperCase() : s);
  const linesOf = (text: string, st: TextStyleLike, w: number) => (text.trim() ? m.lines(upper(text, st), st, w, { lang, indentFirst: false }).length : 0);
  const textH = (text: string, st: TextStyleLike, w: number, pad = 0.4) => {
    const n = linesOf(text, st, w);
    return n ? n * mm(st.leadingPt) + pad : 0;
  };

  /** Largest headline size in the style's range within `budget` mm (or a line limit). */
  function headlineStyle(w: number, tune: Tune, budget?: number): { style: TextStyleLike; h: number } {
    const base = styles.headline;
    const range = headlineRange(base, lang, Boolean(tune.headlineBig));
    const maxLines = opts.lead ? 3 : 3;
    // At most three lines, and never more than about a fifth of the story's room.
    const height = budget ?? Math.min(maxLines * mm(range.max * (base.leadingPt / base.fontSizePt)), Math.max(mm(range.min * (base.leadingPt / base.fontSizePt)) * 2, maxH * 0.2));
    const size = tune.headlineMin ? range.min : fitHeadline(upper(story.headline, base), { ...base, fit: { minSizePt: range.min, maxSizePt: range.max } }, { widthMm: w, heightMm: height }, m, lang).fontSizePt;
    const style: TextStyleLike = { ...base, fontSizePt: size, leadingPt: r2(size * (base.leadingPt / base.fontSizePt)), fit: { minSizePt: size, maxSizePt: size } };
    return { style, h: Math.max(mm(style.leadingPt), textH(story.headline, style, w, 0.6)) };
  }

  /** Kicker / headline / deck / byline stacked from `y` in width `w`. */
  function header(hx: number, y: number, w: number, tune: Tune, budget?: number) {
    const out: PlacedBlock[] = [];
    let cy = y;
    if (slot.hasKicker && story.kicker && styles.kicker) {
      const h = Math.max(mm(styles.kicker.leadingPt), textH(story.kicker, styles.kicker, w));
      out.push({ role: 'kicker', rect: { xMm: hx, yMm: cy, widthMm: w, heightMm: h } });
      cy += h + 0.8;
    }
    const hd = headlineStyle(w, tune, budget);
    out.push({ role: 'headline', rect: { xMm: hx, yMm: cy, widthMm: w, heightMm: hd.h }, style: hd.style });
    cy += hd.h + GAP;
    if (story.deck?.trim() && styles.deck) {
      const h = textH(story.deck, styles.deck, w);
      out.push({ role: 'deck', rect: { xMm: hx, yMm: cy, widthMm: w, heightMm: h } });
      cy += h + GAP;
    }
    if (story.byline?.trim() && styles.byline) {
      const h = textH(story.byline, styles.byline, w);
      out.push({ role: 'byline', rect: { xMm: hx, yMm: cy, widthMm: w, heightMm: h } });
      cy += h + GAP;
    }
    if (tune.quote && quoteText && styles.quote) {
      const h = textH(quoteText, styles.quote, w) + 2.5;
      out.push({ role: 'quote', rect: { xMm: hx, yMm: cy + 1, widthMm: w, heightMm: h }, text: quoteText });
      cy += h + 1 + GAP;
    }
    return { blocks: out, bottom: cy };
  }

  /**
   * Photo (width `pw`) + caption from `y`. Its height depends only on the room available (`room`),
   * never on the height being tried, so making the story shorter only ever shortens the text.
   * Proportions are kept: at most a third of the picture's height is cropped, never stretched.
   */
  function photo(px: number, y: number, pw: number, room: number, tune: Tune) {
    const natural = pw * aspect!;
    let ph: number;
    if (slot.photoBox) {
      // The design's photo box, at this width: the photo fills it (cropped around its subject).
      ph = Math.min(slot.photoBox.heightMm * (pw / slot.photoBox.widthMm), room * 0.8);
    } else {
      ph = Math.min(natural, Math.max(25, room * tune.photoShare));
      if (tune.photoGrowMm > 0) ph = Math.min(natural, Math.max(ph, tune.photoGrowMm));
      ph = Math.max(ph, Math.min(natural, natural * 0.66));
      ph = Math.min(ph, room * 0.8);
    }
    // The photo fills its frame: shown whole when the shapes match, otherwise cropped around its subject.
    const blocks: PlacedBlock[] = [{ role: 'image', rect: { xMm: px, yMm: y, widthMm: pw, heightMm: ph }, imageFit: Math.abs(ph - natural) < 0.5 ? 'fit' : 'smart' }];
    let bottom = y + ph;
    if (story.caption?.trim() && styles.caption) {
      const ch = textH(story.caption, styles.caption, pw);
      blocks.push({ role: 'caption', rect: { xMm: px, yMm: bottom + 0.8, widthMm: pw, heightMm: ch } });
      bottom += 0.8 + ch;
    }
    return { blocks, bottom };
  }

  /** The whole story at total height H; returns blocks and flow overflow. */
  function at(H: number, tune: Tune) {
    const blocks: PlacedBlock[] = [];
    const frames: { role: ComposeRole; rect: Rect; columns: number }[] = [];
    const bodyLine = mm(tune.body.leadingPt);
    const bottomEdge = top + H;
    let textTop: number;
    // A headline too long to sit beside the photo (it would push the text out) goes across the top.
    let effective = pattern;
    // Columns of the design's photo box (when the design gives one).
    const boxCols = slot.photoBox ? Math.max(1, Math.min(cols, Math.round((slot.photoBox.widthMm + gutter) / (colW + gutter)))) : null;
    if (pattern === 'side') {
      const ratio0 = slot.photoRatio ?? 0.6;
      let pc0 = boxCols ? Math.min(cols - 1, boxCols) : Math.min(cols - 1, Math.max(1, Math.round(cols * ratio0)));
      while (!boxCols && pc0 > 1 && span(pc0) * aspect! > maxH * 0.75) pc0--;
      const ph0 = slot.photoBox ? slot.photoBox.heightMm * (span(pc0) / slot.photoBox.widthMm) : Math.min(span(pc0) * aspect!, Math.max(25, maxH * tune.photoShare));
      const budget = Math.max(18, ph0 * 0.45);
      const probe = headlineStyle(W - span(pc0) - gutter, tune, budget);
      if (probe.h > budget + 1) effective = 'stack';
    }
    if (effective === 'side') {
      const ratio = slot.photoRatio ?? 0.6;
      let pc = boxCols ? Math.min(cols - 1, boxCols) : Math.min(cols - 1, Math.max(1, Math.round(cols * ratio)));
      // A tall (portrait) photo gets fewer columns so it is not cropped heavily (no design box).
      while (!boxCols && pc > 1 && span(pc) * aspect! > maxH * 0.75) pc--;
      const pw = span(pc);
      const sideW = W - pw - gutter;
      const px = slot.imageRight ? x + W - pw : x;
      const sx = slot.imageRight ? x : x + pw + gutter;
      const ph = photo(px, top, pw, maxH, tune);
      blocks.push(...ph.blocks);
      // Beside the photo the headline may use about 45 % of the photo's height, so the text starts beside it.
      const hd = header(sx, top, sideW, tune, Math.max(18, (ph.bottom - top) * 0.45));
      blocks.push(...hd.blocks);
      const sideTextH = tune.sideOnly ? bottomEdge - hd.bottom : ph.bottom - hd.bottom;
      if (sideTextH >= bodyLine * 3) frames.push({ role: 'text1', rect: { xMm: sx, yMm: hd.bottom, widthMm: sideW, heightMm: Math.min(sideTextH, bottomEdge - hd.bottom) }, columns: cols - pc });
      textTop = tune.sideOnly && frames.length ? bottomEdge : Math.max(ph.bottom, hd.bottom) + PHOTO_GAP;
    } else if (effective === 'stack' || (pattern === 'imageTop' && !slot.photoBox && cols >= 2 && W * aspect! * 0.66 > maxH * 0.5)) {
      // Headline across, photo with text beside it, text across underneath. (A photo-on-top story
      // whose photo would be too tall for the room is set this way, with a narrower photo.)
      const hd = header(x, top, W, tune);
      blocks.push(...hd.blocks);
      const ratio = slot.photoRatio ?? 0.66;
      let pc = boxCols ? Math.min(cols, boxCols) : cols >= 4 ? Math.min(cols - 1, Math.max(2, Math.round(cols * ratio))) : pattern === 'imageTop' ? Math.max(1, cols - 1) : cols;
      const room = maxH - (hd.bottom - top);
      while (!boxCols && pc > 1 && span(pc) * aspect! * 0.66 > room * 0.55) pc--;
      const pw = span(pc);
      const ph = photo(x, hd.bottom, pw, maxH - (hd.bottom - top), tune);
      blocks.push(...ph.blocks);
      if (pc < cols) {
        const sx = x + pw + gutter;
        const sideH = tune.sideOnly ? bottomEdge - hd.bottom : ph.bottom - hd.bottom;
        if (sideH >= bodyLine * 3) frames.push({ role: 'text1', rect: { xMm: sx, yMm: hd.bottom, widthMm: W - pw - gutter, heightMm: Math.min(sideH, bottomEdge - hd.bottom) }, columns: cols - pc });
      }
      textTop = tune.sideOnly && frames.length ? bottomEdge : ph.bottom + PHOTO_GAP;
    } else if (pattern === 'imageTop') {
      const ph = photo(x, top, W, maxH, tune);
      blocks.push(...ph.blocks);
      const hd = header(x, ph.bottom + GAP, W, tune);
      blocks.push(...hd.blocks);
      textTop = hd.bottom;
    } else {
      const hd = header(x, top, W, tune);
      blocks.push(...hd.blocks);
      textTop = hd.bottom;
    }
    const restH = bottomEdge - textTop;
    if (restH >= bodyLine * 1.5 || !frames.length) frames.push({ role: frames.length ? 'text2' : 'text1', rect: { xMm: x, yMm: textTop, widthMm: W, heightMm: Math.max(0, restH) }, columns: cols });
    const body = { ...tune.body, leadingPt: r2(tune.body.leadingPt + (tune.leadingExtraPt ?? 0)), paragraphSpacePt: r2((tune.body.paragraphSpacePt ?? 0) + tune.paraExtraPt) };
    const flow = flowText(
      story.paragraphs,
      frames.map((f, i) => ({ id: String(i), widthMm: f.rect.widthMm, heightMm: Math.max(0, f.rect.heightMm - (i === 0 ? (story.jumpTopMm ?? 0) : 0)), columns: f.columns, gutterMm: gutter })),
      body,
      m,
      { lang, dropCap: Boolean(story.dropCap) },
    );
    for (const [i, f] of frames.entries()) blocks.push({ role: f.role, rect: f.rect, columns: f.columns, ...(i === 0 ? { style: body } : {}) });
    const structuralBottom = Math.max(...blocks.filter((b) => b.role !== 'text1' && b.role !== 'text2').map((b) => b.rect.yMm + b.rect.heightMm), top);
    const fitsBox = structuralBottom <= bottomEdge + 0.01 && frames.every((f) => f.rect.heightMm >= 0);
    return { blocks, overflowLines: flow.overflow ? flow.overflow.lines : 0, ok: fitsBox && !flow.overflow };
  }

  const base: Tune = { body: styles.body, photoShare: opts.lead ? 0.5 : 0.4, photoGrowMm: 0, paraExtraPt: 0, headlineMin: false };
  /** Smallest height (≤ maxH) at which the story fits completely with this tuning. */
  const minHeight = (tune: Tune): number | null => {
    if (!at(maxH, tune).ok) return null;
    let lo = 10;
    let hi = maxH;
    for (let i = 0; i < 14 && hi - lo > 0.3; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid, tune).ok) hi = mid;
      else lo = mid;
    }
    // A little air so rounding in the saved geometry can never push a last line out.
    return Math.min(maxH, hi + 1);
  };

  let tune = base;
  let h = minHeight(tune);
  if (h === null && (opts.lead || opts.allowOverflow)) {
    // Too long: tighten within readability limits, smaller photo, smallest headline in range.
    const plan: Tune[] = [];
    for (const v of bodyVariants(styles.body, lang).slice(1)) plan.push({ ...base, body: v });
    const tight = plan[plan.length - 1]?.body ?? styles.body;
    for (const s of [0.4, 0.32, 0.25]) plan.push({ ...base, body: tight, photoShare: s });
    plan.push({ ...base, body: tight, photoShare: 0.25, headlineMin: true });
    for (const t of plan) {
      h = minHeight(t);
      if (h !== null) {
        tune = t;
        break;
      }
    }
  }
  if (h === null) {
    if (!opts.allowOverflow) return null;
    // The lead continues on another page: set in the design's type at the full height.
    const r = at(maxH, base);
    return { heightMm: maxH, blocks: r.blocks, overflowLines: r.overflowLines };
  }
  // Fill: use the room given (bigger photo first, then a little paragraph spacing).
  if (opts.fillTo && opts.fillTo > h + 1) {
    const H = Math.min(opts.fillTo, maxH);
    if (aspect && pattern !== 'text') {
      let lo = 0;
      let hi = H;
      for (let i = 0; i < 10 && hi - lo > 0.5; i++) {
        const mid = (lo + hi) / 2;
        if (at(H, { ...tune, photoGrowMm: mid, photoShare: Math.max(tune.photoShare, 0.6) }).ok) lo = mid;
        else hi = mid;
      }
      if (lo > 0) tune = { ...tune, photoGrowMm: lo, photoShare: Math.max(tune.photoShare, 0.6) };
    }
    if (at(H, { ...tune, headlineBig: true }).ok) tune = { ...tune, headlineBig: true };
    // A real gap (22 mm or more) gets a pull quote — one sentence of the story, in the design's style.
    const roomLeft = H - (minHeight(tune) ?? H);
    if (quoteText && roomLeft >= 18 && at(H, { ...tune, quote: true }).ok) tune = { ...tune, quote: true };
    for (const extra of [4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5]) {
      if (at(H, { ...tune, paraExtraPt: extra }).ok) {
        tune = { ...tune, paraExtraPt: extra };
        break;
      }
    }
    // Then the text set a little more openly (more leading, same type size) to fill the column.
    const maxLead = Math.max(0.25, Math.min(2.25, tune.body.leadingPt * 0.18));
    for (let extra = maxLead; extra > 0.01; extra -= 0.25) {
      if (at(H, { ...tune, leadingExtraPt: r2(extra) }).ok) {
        tune = { ...tune, leadingExtraPt: r2(extra) };
        break;
      }
    }
    // Text frames end where the text ends (balanced columns), not at the bottom of the room.
    const used = minHeight(tune) ?? H;
    const w = widowFree(used, tune);
    return { heightMm: H, blocks: w.blocks, overflowLines: 0 };
  }
  const w = widowFree(h, tune);
  return { heightMm: w.h, blocks: w.blocks, overflowLines: 0 };

  /**
   * Widow control: a few stray lines spilling across the width under the photo look broken — the
   * photo grows (never beyond its natural size), or the text beside it runs on below the photo.
   */
  function widowFree(h0: number, t0: Tune): { h: number; blocks: PlacedBlock[] } {
    const short = at(h0, t0);
    const spill = short.blocks.find((b) => b.role === 'text2');
    const beside = short.blocks.find((b) => b.role === 'text1');
    if (spill && beside && aspect && spill.rect.heightMm < mm(t0.body.leadingPt + (t0.leadingExtraPt ?? 0)) * 6) {
      for (const alt of [{ ...t0, photoGrowMm: maxH, photoShare: Math.max(t0.photoShare, 0.8) }, { ...t0, sideOnly: true }] as Tune[]) {
        const h2 = minHeight(alt);
        if (h2 === null || h2 > h0 + 12) continue;
        const r2 = at(h2, alt);
        if (!r2.blocks.some((b) => b.role === 'text2')) return { h: h2, blocks: r2.blocks };
      }
    }
    return { h: h0, blocks: short.blocks };
  }
}

const overlapX = (a: Rect, b: Rect) => Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);

export function composePage(input: ComposeInput, m: Measurer): ComposeResult {
  const { columns, gutterMm: gutter, lang } = input;
  const notes: string[] = [];
  const colOf = (x: number) => columns.reduce((best, c, i) => (Math.abs(c.xMm - x) < Math.abs(columns[best]!.xMm - x) ? i : best), 0);
  const spanOf = (r: Rect): number[] => {
    const a = colOf(r.xMm);
    const right = r.xMm + r.widthMm;
    let b = a;
    for (let i = a; i < columns.length; i++) if (columns[i]!.xMm + columns[i]!.widthMm <= right + gutter * 0.6) b = i;
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  };
  const boxOf = (span: number[]) => {
    const first = columns[span[0]!]!;
    const last = columns[span[span.length - 1]!]!;
    return { xMm: first.xMm, widthMm: last.xMm + last.widthMm - first.xMm, cols: span.length };
  };
  // Spaces holding the rest of a story continued from an earlier page stay where they are: the
  // other spaces flow around them like fixed blocks (else a story above could run into them).
  const fixedRects = input.slots.filter((s) => s.fixed).map((s) => ({ group: s.group, rect: s.rect }));
  /** Lowest point a story in these columns may reach when starting at `from`. */
  const bottomFor = (span: number[], from: number, self?: string) => {
    const box = boxOf(span);
    const r = { xMm: box.xMm, yMm: from, widthMm: box.widthMm, heightMm: 1 };
    const fixed = [...input.obstacles, ...fixedRects.filter((f) => f.group !== self).map((f) => f.rect)];
    // Fixed blocks below — or reaching down past — the starting line stop the column.
    const below = fixed.filter((o) => overlapX(o, r) > 0.5 && o.yMm + o.heightMm > from + 0.5).map((o) => o.yMm - 3);
    return Math.min(input.bottomMm, ...below);
  };

  const slots = [...input.slots].sort((a, b) => a.rect.yMm - b.rect.yMm || a.rect.xMm - b.rect.xMm);
  const lead = slots.find((s) => s.lead) ?? slots[0];
  const order = lead ? [lead, ...slots.filter((s) => s !== lead)] : slots;
  const spans = new Map(order.map((s) => [s.group, spanOf(s.rect)]));
  const cursor = columns.map(() => Infinity);
  for (const s of order) for (const c of spans.get(s.group)!) cursor[c] = Math.min(cursor[c]!, s.rect.yMm);

  const pool = [...input.stories];
  const take = (id: string) => {
    const i = pool.findIndex((p) => p.id === id);
    return i >= 0 ? pool.splice(i, 1)[0]! : null;
  };
  const stories: ComposedStory[] = [];
  const fillers: Rect[] = [];
  const emptyGroups: string[] = [];
  /** Stories that belong to a space not yet composed: other spaces leave them alone (stable results). */
  const reservedBy = new Map<string, string>();
  for (const sl of order) for (const id of [sl.storyId, ...(sl.stackedIds ?? [])]) if (id && !reservedBy.has(id)) reservedBy.set(id, sl.group);
  const free = (p: ComposeStory, group: string) => !reservedBy.has(p.id) || reservedBy.get(p.id) === group;

  /** Where each processed space started and what it placed (for merging an empty neighbour). */
  const done = new Map<string, { top: number; span: number[]; stories: ComposedStory[]; reachesFoot: boolean; filler?: Rect }>();
  const merged = new Set<string>();
  const queue = [...order];
  for (let idx = 0; idx < queue.length; idx++) {
    const slot = queue[idx]!;
    if (merged.has(slot.group)) continue;
    const span = spans.get(slot.group)!;
    const box0 = boxOf(span);
    const top = slot.fixed ? slot.rect.yMm : Math.max(...span.map((c) => cursor[c]!));
    const bottom = bottomFor(span, top, slot.group);
    const later = queue.slice(idx + 1).some((o) => !merged.has(o.group) && spans.get(o.group)!.some((c) => span.includes(c)));
    const avail = bottom - top;
    const isLead = slot === lead;
    if (avail < 20) {
      emptyGroups.push(slot.group);
      continue;
    }
    const box = { ...box0, yMm: top };
    const tryStory = (s: ComposeStory, maxH: number, fillTo?: number) => layoutStory(s, slot, slot.styles, box, maxH, m, lang, gutter, { lead: isLead, pattern: slot.fixed ? 'text' : slot.pattern, fillTo, allowOverflow: isLead || Boolean(slot.fixed) });

    // Choose the story: the one placed here first, then the most important that fits completely.
    const preferred = slot.storyId ? pool.find((p) => p.id === slot.storyId) : null;
    const candidates = slot.fixed ? ([preferred].filter(Boolean) as ComposeStory[]) : isLead ? ([preferred ?? pool[0]].filter(Boolean) as ComposeStory[]) : [...(preferred ? [preferred] : []), ...pool.filter((p) => p !== preferred && free(p, slot.group))];
    let chosen: { story: ComposeStory; lay: StoryLayout } | null = null;
    if (isLead || later || slot.fixed) {
      for (const s of candidates) {
        const lay = tryStory(s, avail);
        if (lay && (isLead || slot.fixed || !lay.overflowLines)) {
          chosen = { story: s, lay };
          break;
        }
      }
    } else {
      // A space that runs to the foot of the page: weigh importance against wasted room. Room
      // too small for another story counts as waste; each step down the priority list costs 6 mm.
      let best: { story: ComposeStory; lay: StoryLayout; score: number } | null = null;
      let tried = 0;
      // The story already in this space stays when it still fits completely (editor's choice; stable).
      const kept = preferred ? tryStory(preferred, avail) : null;
      if (preferred && kept && !kept.overflowLines) best = { story: preferred, lay: kept, score: -Infinity };
      for (const [rank, s] of best ? [] : candidates.entries()) {
        if (tried >= 6) break;
        const lay = tryStory(s, avail);
        if (!lay || lay.overflowLines) continue;
        tried++;
        const left = avail - lay.heightMm;
        // Room left counts as waste unless another story really fits in it.
        const room = left - STORY_GAP;
        const fillable = room >= MIN_STACK && pool.filter((p) => p !== s).slice(0, 8).some((p) => {
          const pat: StoryPattern = p.photo && span.length <= 3 ? 'imageTop' : p.photo ? 'stack' : 'text';
          const l = layoutStory(p, { ...slot, hasKicker: false }, input.stackStyles ?? slot.styles, { ...box0, yMm: top + lay.heightMm + STORY_GAP }, room, m, lang, gutter, { lead: false, pattern: pat });
          return Boolean(l && !l.overflowLines);
        });
        const waste = fillable ? 0 : left;
        const score = waste + (s === preferred ? 0 : rank * 6);
        if (!best || score < best.score) best = { story: s, lay, score };
      }
      if (best) chosen = { story: best.story, lay: best.lay };
    }
    if (!chosen) {
      // No complete story fits this space: rather than leave it blank, give its columns to a
      // neighbouring space in the same row that runs to the foot of the page.
      const adjacent = (o: ComposeSlot) => {
        const os = spans.get(o.group)!;
        return Math.min(...os) === Math.max(...span) + 1 || Math.max(...os) + 1 === Math.min(...span);
      };
      const nextSlot = !later ? queue.slice(idx + 1).find((o) => !merged.has(o.group) && adjacent(o) && Math.abs(o.rect.yMm - slot.rect.yMm) < 12 && !queue.slice(queue.indexOf(o) + 1).some((q) => !merged.has(q.group) && spans.get(q.group)!.some((c) => spans.get(o.group)!.includes(c)))) : undefined;
      if (nextSlot) {
        spans.set(nextSlot.group, [...new Set([...spans.get(nextSlot.group)!, ...span])].sort((p, q) => p - q));
        merged.add(slot.group);
        notes.push(`The space “${slot.group}” was joined to “${nextSlot.group}” (no story fitted it on its own).`);
        continue;
      }
      const prev = [...done.entries()].find(([g, d]) => d.reachesFoot && !later && (Math.min(...d.span) === Math.max(...span) + 1 || Math.max(...d.span) + 1 === Math.min(...span)) && Math.abs(d.top - top) < 12 && g !== slot.group);
      if (prev && !merged.has(slot.group)) {
        const [g, d] = prev;
        // Undo the neighbour and lay it out again across both spaces.
        if (d.filler) fillers.splice(fillers.indexOf(d.filler), 1);
        for (const st of d.stories) {
          stories.splice(stories.indexOf(st), 1);
          const orig = input.stories.find((x) => x.id === st.storyId);
          if (orig) pool.splice(Math.min(pool.length, input.stories.indexOf(orig)), 0, orig);
        }
        pool.sort((p, q) => input.stories.indexOf(p) - input.stories.indexOf(q));
        spans.set(g, [...new Set([...d.span, ...span])].sort((p, q) => p - q));
        for (const c of spans.get(g)!) cursor[c] = d.top;
        merged.add(slot.group);
        done.delete(g);
        notes.push(`The space “${slot.group}” was joined to “${g}” (no story fitted it on its own).`);
        queue.splice(idx + 1, 0, order.find((o) => o.group === g)!);
        continue;
      }
      emptyGroups.push(slot.group);
      notes.push(`No remaining story fits completely in the space “${slot.group}” (${Math.round(avail)} mm high).`);
      continue;
    }
    take(chosen.story.id);
    let { lay } = chosen;
    // The lead takes the whole height when too little would be left below it; spaces at the
    // bottom of their columns run to the foot of the page.
    const roomBelow = bottom - (top + lay.heightMm);
    const fillAll = !later || (isLead && roomBelow < MIN_BELOW_LEAD);
    const placed: ComposedStory[] = [{ storyId: chosen.story.id, group: slot.group, baseGroup: slot.group, pattern: slot.pattern, rect: { ...box0, yMm: top, heightMm: lay.heightMm }, blocks: lay.blocks, overflowLines: lay.overflowLines }];
    if (lay.overflowLines) notes.push(slot.fixed ? `The continued story is still longer than its space here: ${lay.overflowLines} more lines — it continues on a later page.` : `The lead story is longer than the page allows even at the smallest readable size: ${lay.overflowLines} more lines — use “Continue article” to carry it to another page.`);
    let y = top + lay.heightMm;
    if (fillAll && !lay.overflowLines) {
      // Stack further stories in the room left (complete stories only).
      const stackStyles = input.stackStyles ?? slot.styles;
      const stackSlot: ComposeSlot = { ...slot, hasKicker: false, styles: stackStyles };
      for (;;) {
        const room = bottom - (y + STORY_GAP);
        if (room < MIN_STACK || !pool.length) break;
        let next: { story: ComposeStory; lay: StoryLayout } | null = null;
        const mine = (slot.stackedIds ?? []).map((id) => pool.find((p) => p.id === id)).filter(Boolean) as ComposeStory[];
        // Stories stacked here last time come back first (stable); otherwise the best fit for the
        // room left wins — importance still counts (6 mm per step down the list).
        let bestScore = Infinity;
        let tried = 0;
        for (const [rank, s] of [...mine, ...pool.filter((p) => !mine.includes(p) && free(p, slot.group))].entries()) {
          if (tried >= 8) break;
          const pat: StoryPattern = s.photo && span.length <= 3 ? 'imageTop' : s.photo ? 'stack' : 'text';
          const l = layoutStory(s, stackSlot, stackStyles, { ...box0, yMm: y + STORY_GAP }, room, m, lang, gutter, { lead: false, pattern: pat });
          if (!l || l.overflowLines) continue;
          tried++;
          if (mine.includes(s)) {
            next = { story: s, lay: l };
            break;
          }
          const score = room - l.heightMm + rank * 6;
          if (score < bestScore) {
            bestScore = score;
            next = { story: s, lay: l };
          }
        }
        if (!next) break;
        take(next.story.id);
        const pat: StoryPattern = next.story.photo && span.length <= 3 ? 'imageTop' : next.story.photo ? 'stack' : 'text';
        placed.push({ storyId: next.story.id, group: null, baseGroup: slot.group, pattern: pat, rect: { ...box0, yMm: y + STORY_GAP, heightMm: next.lay.heightMm }, blocks: next.lay.blocks, overflowLines: 0 });
        y += STORY_GAP + next.lay.heightMm;
      }
      // Use what is still left: first a bigger photo (the story in this column with the largest
      // photo), then the rest spread evenly between the stories, so the column ends at the foot.
      const shiftFrom = (i: number, d: number) => {
        for (const p of placed.slice(i)) {
          p.rect = { ...p.rect, yMm: p.rect.yMm + d };
          p.blocks = p.blocks.map((bk) => ({ ...bk, rect: { ...bk.rect, yMm: bk.rect.yMm + d } }));
        }
      };
      let left = bottom - y;
      // Every story in the column takes a share of the spare room, in proportion to its height
      // (bigger photos, then more open text); two passes give what one story cannot use to the next.
      for (let pass = 0; pass < 2 && left > 1.5; pass++) {
        const total = placed.reduce((sum, p) => sum + p.rect.heightMm, 0);
        for (let i = 0; i < placed.length && left > 1.5; i++) {
          const cur = placed[i]!;
          const share = pass === 0 ? (left * cur.rect.heightMm) / total : left;
          const st = input.stories.find((s) => s.id === cur.storyId)!;
          const isFirst = i === 0;
          const stSlot = isFirst ? slot : { ...slot, hasKicker: false, styles: input.stackStyles ?? slot.styles };
          const target = cur.rect.heightMm + share;
          const grown = layoutStory(st, stSlot, stSlot.styles, { ...box0, yMm: cur.rect.yMm }, target, m, lang, gutter, { lead: isLead && isFirst, pattern: cur.pattern, fillTo: target });
          if (!grown || grown.overflowLines) continue;
          const usedH = Math.max(...grown.blocks.map((bk) => bk.rect.yMm + bk.rect.heightMm)) - cur.rect.yMm;
          const shift = Math.max(0, Math.min(share, usedH - cur.rect.heightMm));
          if (shift < 0.3) continue;
          placed[i] = { ...cur, rect: { ...cur.rect, heightMm: cur.rect.heightMm + shift }, blocks: grown.blocks };
          shiftFrom(i + 1, shift);
          y += shift;
          left -= shift;
        }
      }
      if (left > 1.5) {
        if (placed.length > 1 && left > 1.5) {
          const per = Math.min(14, left / (placed.length - 1));
          for (let i = 1; i < placed.length; i++) shiftFrom(i, per);
          y += per * (placed.length - 1);
        }
      }
    }
    stories.push(...placed);
    // A hole that no complete story could fill gets the paper's own house ad (like an unsold ad space).
    let filler: Rect | undefined;
    if (fillAll && !lay.overflowLines && bottom - y - STORY_GAP >= 15) {
      filler = { xMm: box0.xMm, yMm: y + STORY_GAP, widthMm: box0.widthMm, heightMm: bottom - y - STORY_GAP };
      fillers.push(filler);
      y = bottom;
    }
    for (const [id, g] of [...reservedBy]) if (g === slot.group) reservedBy.delete(id);
    done.set(slot.group, { top, span, stories: placed, reachesFoot: fillAll, filler });
    for (const c of span) cursor[c] = y + STORY_GAP;
  }
  const unused = pool.length;
  if (unused && emptyGroups.length === 0) notes.push(`${unused} other approved stor${unused === 1 ? 'y was' : 'ies were'} not needed on this page.`);
  return { stories: stories.map((s) => ({ ...s, rect: roundRect(s.rect), blocks: s.blocks.map((b) => ({ ...b, rect: roundRect(b.rect) })) })), fillers: fillers.map(roundRect), emptyGroups, notes };
}

const roundRect = (r: Rect): Rect => ({ xMm: r2(r.xMm), yMm: r2(r.yMm), widthMm: r2(r.widthMm), heightMm: r2(r.heightMm) });
