/**
 * Automatic story fitting ("Auto fit article").
 *
 * Works on one story slot of a page (the template's group of blocks: kicker, headline, deck,
 * byline, photo, caption and threaded text frames). The slot keeps its outer frame from the
 * template; inside it the engine
 *  1. hides what the story does not have (no photo → no empty photo box; empty deck, byline…),
 *  2. sizes every element to its content (headline size chosen inside the style's range,
 *     caption/deck/byline to their real line count) and stacks the elements again, keeping the
 *     template's spacing, so the text frames get all remaining height,
 *  3. if the story is too long: tightens paragraph spacing and leading, then gives the text room
 *     from the photo, then reduces body size — each only within readability limits — and reports
 *     what still does not fit (it is never cut: it continues on another page),
 *  4. if the story is short: gives the photo more room (never more than its uncropped height),
 *     raises the headline a little, adds paragraph spacing, and finally balances the columns.
 * Locked blocks are never moved, resized or restyled. The result is a list of changes.
 *
 * Measuring goes through `Measurer` — in the designer and the print renderer that is the
 * browser's own text engine (correct Devanagari shaping), in tests the mono measurer.
 */
import { fitHeadline, flowText, PT_PER_MM, checkBlock } from './flow.js';
import type { Lang, Measurer, Overflow, Paragraph, TextStyleLike } from './types.js';

export interface Rect {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export type ImageFit = 'smart' | 'fit' | 'fill';

export interface AutoBlock extends Rect {
  id: string;
  type: string;
  locked: boolean;
  hidden: boolean;
  /** Geometry to start from (the template's, or the editor's last manual geometry). */
  base: Rect;
  /** The template's text style (limits are relative to it). */
  baseStyle: TextStyleLike | null;
  /** Text of single-text blocks (headline, deck, kicker, byline, caption, pull quote). */
  text?: string | null;
  /** TEXT_FLOW: next frame of the thread; the head carries the paragraphs. */
  nextId?: string | null;
  paragraphs?: Paragraph[] | null;
  columns?: number;
  dropCap?: boolean;
  /** IMAGE: the placed photo's pixel size (null = no photo). */
  image?: { widthPx: number | null; heightPx: number | null } | null;
  imageFit?: ImageFit;
  /** Fixed at the foot of the story (extra photos and their captions): never moved; text frames stop above it. */
  pinned?: boolean;
  /** Reserved height for "Continued from page X" (thread head) / "Continued on page X" (last frame). */
  jumpTopMm?: number;
  jumpBottomMm?: number;
}

export interface FitOptions {
  lang: Lang;
  gutterMm: number;
  /** Smallest body size allowed (pt). Default: template size − 1.5 pt, never below 8 pt (Hindi 8.5 pt). */
  minBodyPt?: number;
  /** The story continues on another page: keep the template's type, report the split, no tightening. */
  continued?: boolean;
}

export interface BlockChange {
  id: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  hidden: boolean;
  /** Full text style to apply (only for text blocks whose type changed). */
  style?: TextStyleLike;
  columns?: number;
}

export interface GroupFitResult {
  changes: BlockChange[];
  /** Text that still does not fit (to continue on another page). */
  overflow: Overflow | null;
  /** Where the text on this page ends (paragraph index into the non-empty paragraphs, character offset). */
  split: { paragraph: number; offset: number } | null;
  /** Share of the text frames' lines used. */
  fill: number;
  /** Height left empty under balanced columns (mm). */
  freeMm: number;
  notes: string[];
}

const TEXT_TYPES = new Set(['KICKER', 'HEADLINE', 'SUBHEADLINE', 'BYLINE', 'CAPTION', 'PULL_QUOTE', 'SECTION_LABEL']);
const mmOf = (pt: number) => pt / PT_PER_MM;
const overlapX = (a: Rect, b: Rect) => Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);
const overlapY = (a: Rect, b: Rect) => Math.min(a.yMm + a.heightMm, b.yMm + b.heightMm) - Math.max(a.yMm, b.yMm);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Body style variants from least to most change (all within readability limits). */
export function bodyVariants(base: TextStyleLike, lang: Lang, minBodyPt?: number): TextStyleLike[] {
  const floor = Math.max(lang === 'hi' ? 8.5 : 8, minBodyPt ?? base.fontSizePt - 1.5);
  const ratio = base.leadingPt / base.fontSizePt;
  const minRatio = lang === 'hi' ? 1.28 : 1.12; // Devanagari needs more room for matras
  const out: TextStyleLike[] = [base];
  const ps = { ...base, paragraphSpacePt: 0 };
  if ((base.paragraphSpacePt ?? 0) > 0) out.push(ps);
  for (let lead = base.leadingPt - 0.25; lead >= Math.max(base.fontSizePt * minRatio, base.leadingPt - 1.5) - 0.001; lead -= 0.25) out.push({ ...ps, leadingPt: r2(lead) });
  for (let size = base.fontSizePt - 0.25; size >= floor - 0.001; size -= 0.25) out.push({ ...ps, fontSizePt: r2(size), leadingPt: r2(Math.max(size * minRatio, size * ratio - 1.5)) });
  return out;
}

/** Headline size range: the style's own fit range, else 72 %–100 % of its size (never under 11 / 12 pt). */
export function headlineRange(base: TextStyleLike, lang: Lang, allowLarger = false): { min: number; max: number } {
  const min = base.fit?.minSizePt ?? Math.max(lang === 'hi' ? 12 : 11, Math.round(base.fontSizePt * 0.72 * 2) / 2);
  const max = (base.fit?.maxSizePt ?? base.fontSizePt) * (allowLarger ? 1.15 : 1);
  return { min: Math.min(min, max), max };
}

interface State {
  body: TextStyleLike | null;
  headlinePt: number | null;
  imageScale: number;
  paraExtraPt: number;
}

export function fitGroup(input: AutoBlock[], measurer: Measurer, opts: FitOptions): GroupFitResult {
  const notes: string[] = [];
  const blocks = input.map((b) => ({ ...b }));
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const flows = blocks.filter((b) => b.type === 'TEXT_FLOW');
  // Several unlinked frames can qualify as the thread head: the one carrying the story's paragraphs wins.
  const heads = flows.filter((f) => !flows.some((o) => o.nextId === f.id));
  const head = heads.find((f) => (f.paragraphs?.length ?? 0) > 0) ?? heads.find((f) => f.nextId) ?? heads[0] ?? flows[0];
  const chain: AutoBlock[] = [];
  for (let cur = head, g = 0; cur && g < 50; cur = cur.nextId ? byId.get(cur.nextId) : undefined, g++) chain.push(cur);
  const paragraphs = (head?.paragraphs ?? []).filter((p) => p.text.trim());

  // 1. What is shown.
  const image = blocks.find((b) => b.type === 'IMAGE' && !b.pinned);
  const photo = image?.image && (image.image.widthPx ?? 0) > 0 ? image.image : null;
  const show = new Map<string, boolean>();
  for (const b of blocks) {
    if (b.pinned) show.set(b.id, true);
    else if (b.locked) show.set(b.id, !b.hidden);
    else if (TEXT_TYPES.has(b.type)) show.set(b.id, Boolean(b.text?.trim()) && !(b.type === 'CAPTION' && image && !photo && !image.locked));
    else if (b.type === 'IMAGE') show.set(b.id, Boolean(photo));
    else if (b.type === 'TEXT_FLOW') show.set(b.id, true);
    else show.set(b.id, !b.hidden);
  }
  if (image && !photo && !image.locked) notes.push('No photograph: the photo space is given to the text.');

  // A hidden photo beside a text frame: the text frame widens into its columns.
  const widen = new Map<string, { xMm: number; widthMm: number; columns: number }>();
  if (image && !show.get(image.id) && !image.locked) {
    const ib = image.base;
    const coveredFromAbove = blocks.some((o) => o !== image && show.get(o.id) && o.type !== 'TEXT_FLOW' && overlapX(o.base, ib) > 1 && o.base.yMm > ib.yMm);
    const side = flows.find((f) => !f.locked && overlapY(f.base, ib) >= Math.min(ib.heightMm, f.base.heightMm) * 0.6 && (Math.abs(f.base.xMm - (ib.xMm + ib.widthMm)) <= opts.gutterMm + 1 || Math.abs(ib.xMm - (f.base.xMm + f.base.widthMm)) <= opts.gutterMm + 1));
    if (side && !coveredFromAbove) {
      const cols = Math.max(1, side.columns ?? 1);
      const colW = (side.base.widthMm - opts.gutterMm * (cols - 1)) / cols;
      const extra = Math.max(1, Math.round((ib.widthMm + opts.gutterMm) / (colW + opts.gutterMm)));
      const x = Math.min(side.base.xMm, ib.xMm);
      widen.set(side.id, { xMm: x, widthMm: Math.max(side.base.xMm + side.base.widthMm, ib.xMm + ib.widthMm) - x, columns: cols + extra });
    }
  }

  const headline = blocks.find((b) => b.type === 'HEADLINE' && show.get(b.id));
  const headBase = headline?.baseStyle ?? null;
  const bodyBase = head?.baseStyle ?? null;
  const aspect = photo && photo.widthPx && photo.heightPx ? photo.heightPx / photo.widthPx : null;

  /** Lays the group out for a state; returns geometry and the text flow. */
  function layout(st: State) {
    const geo = new Map<string, Rect & { hidden: boolean; style?: TextStyleLike; columns?: number }>();
    const order = [...blocks].sort((a, b) => a.base.yMm - b.base.yMm || a.base.xMm - b.base.xMm);
    const placed: { b: AutoBlock; r: Rect }[] = [];
    const pins = blocks.filter((p) => p.pinned);
    for (const b of order) {
      const visible = show.get(b.id)!;
      if (b.locked || b.pinned) {
        const r = { xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm };
        geo.set(b.id, { ...r, hidden: b.hidden });
        if (visible) placed.push({ b, r });
        continue;
      }
      const w = widen.get(b.id);
      const x = w?.xMm ?? b.base.xMm;
      const width = w?.widthMm ?? b.base.widthMm;
      if (!visible) {
        geo.set(b.id, { xMm: b.base.xMm, yMm: b.base.yMm, widthMm: b.base.widthMm, heightMm: b.base.heightMm, hidden: true });
        continue;
      }
      const probe = { xMm: x, yMm: b.base.yMm, widthMm: width, heightMm: b.base.heightMm };
      // Stack under every shown block that was above this one in the template, keeping the template's gaps.
      const above = placed.filter((p) => overlapX(p.r, probe) > 0.5 && p.b.base.yMm + p.b.base.heightMm <= b.base.yMm + 0.5);
      // The gap is the template's gap to the nearest block above (shown or hidden), so hiding a photo closes its space.
      const templateAbove = blocks.filter((o) => o !== b && overlapX(o.base, probe) > 0.5 && o.base.yMm + o.base.heightMm <= b.base.yMm + 0.5);
      const gap = templateAbove.length ? Math.min(6, Math.max(0, b.base.yMm - Math.max(...templateAbove.map((o) => o.base.yMm + o.base.heightMm)))) : 0;
      // Nothing shown above, but hidden blocks were (e.g. a photo with no picture): take their place.
      const hiddenAbove = templateAbove.filter((o) => !show.get(o.id) && !o.locked);
      const y = above.length ? Math.max(...above.map((p) => p.r.yMm + p.r.heightMm)) + gap : hiddenAbove.length ? Math.min(...hiddenAbove.map((o) => o.base.yMm)) : b.base.yMm;
      let h = b.base.heightMm;
      let style: TextStyleLike | undefined;
      if (b.type === 'HEADLINE' && b.baseStyle) {
        const size = st.headlinePt ?? b.baseStyle.fontSizePt;
        style = { ...b.baseStyle, fontSizePt: size, leadingPt: r2(size * (b.baseStyle.leadingPt / b.baseStyle.fontSizePt)) };
        delete style.fit;
        const lines = measurer.lines(b.text ?? '', style, width, { lang: opts.lang, indentFirst: false }).length;
        h = Math.max(mmOf(style.leadingPt), lines * mmOf(style.leadingPt) + 0.6);
      } else if (TEXT_TYPES.has(b.type) && b.baseStyle) {
        const c = checkBlock(b.text ?? '', b.baseStyle, { widthMm: width, heightMm: b.base.heightMm }, measurer, opts.lang);
        h = Math.max(1, c.lines) * mmOf(b.baseStyle.leadingPt) + 0.4;
      } else if (b.type === 'IMAGE') {
        h = b.imageFit === 'fit' && aspect ? width * aspect : b.base.heightMm * st.imageScale;
        h = Math.max(15, h);
      } else if (b.type === 'TEXT_FLOW') {
        // Text frames keep their bottom (they take the remaining height), but stop above pinned extra photos.
        const stops = pins.filter((p) => overlapX(p.base, { xMm: x, yMm: y, widthMm: width, heightMm: 1 }) > 0.5 && p.base.yMm > y).map((p) => p.base.yMm - 2);
        h = Math.min(b.base.yMm + b.base.heightMm, ...stops) - y;
        if (b === head && st.body) style = { ...st.body, paragraphSpacePt: r2((st.body.paragraphSpacePt ?? 0) + st.paraExtraPt) };
      }
      h = Math.max(2, h);
      const r = { xMm: x, yMm: y, widthMm: width, heightMm: h };
      geo.set(b.id, { ...r, hidden: false, ...(style ? { style } : {}), ...(w ? { columns: w.columns } : {}) });
      placed.push({ b, r });
    }
    let flow: ReturnType<typeof flowText> | null = null;
    if (head && chain.length && paragraphs.length) {
      const style = geo.get(head.id)?.style ?? head.baseStyle!;
      flow = flowText(
        paragraphs,
        chain.map((f, i) => {
          const g = geo.get(f.id)!;
          const top = i === 0 ? (f.jumpTopMm ?? 0) : 0;
          const bottom = i === chain.length - 1 ? (f.jumpBottomMm ?? 0) : 0;
          return { id: f.id, widthMm: g.widthMm, heightMm: Math.max(0, g.heightMm - top - bottom), columns: g.columns ?? f.columns ?? 1, gutterMm: opts.gutterMm };
        }),
        style,
        measurer,
        { lang: opts.lang, dropCap: Boolean(head.dropCap) },
      );
    }
    return { geo, flow };
  }

  const canStyleBody = Boolean(head && bodyBase && !head.locked);
  const canImage = Boolean(image && photo && !image.locked && image.imageFit !== 'fit');
  const canHeadline = Boolean(headline && headBase && !headline.locked);
  const range = headBase ? headlineRange(headBase, opts.lang) : null;
  const rangeBig = headBase ? headlineRange(headBase, opts.lang, true) : null;

  // 2. Headline: the largest size in range that fits the template's headline height.
  let headlinePt: number | null = null;
  if (canHeadline && headline && headBase && range) {
    const f = fitHeadline(headline.text ?? '', { ...headBase, fit: { minSizePt: range.min, maxSizePt: range.max } }, { widthMm: widen.get(headline.id)?.widthMm ?? headline.base.widthMm, heightMm: headline.base.heightMm }, measurer, opts.lang);
    headlinePt = f.fontSizePt;
    if (!f.ok) notes.push('The headline is long for its space: set at the smallest allowed size and given more height.');
  }
  let st: State = { body: canStyleBody ? bodyBase : null, headlinePt, imageScale: 1, paraExtraPt: 0 };
  let res = layout(st);
  const over = (r: typeof res) => Boolean(r.flow?.overflow);

  // 3. Too long: tighten step by step (never below the readability limits).
  if (over(res) && !opts.continued) {
    const variants = canStyleBody && bodyBase ? bodyVariants(bodyBase, opts.lang, opts.minBodyPt) : [null];
    const leadOnly = variants.filter((v) => !v || v.fontSizePt === bodyBase!.fontSizePt);
    const sized = variants.filter((v) => v && v.fontSizePt < bodyBase!.fontSizePt);
    const plan: State[] = [];
    for (const v of leadOnly) plan.push({ ...st, body: v });
    const tight = leadOnly[leadOnly.length - 1] ?? null;
    if (canImage) for (const s of [0.9, 0.8]) plan.push({ ...st, body: tight, imageScale: s });
    for (const v of sized) plan.push({ ...st, body: v, imageScale: canImage ? 0.8 : 1 });
    const smallest = sized[sized.length - 1] ?? tight;
    if (canImage) for (const s of [0.7, 0.6]) plan.push({ ...st, body: smallest, imageScale: s });
    if (canHeadline && range) plan.push({ ...st, body: smallest, imageScale: canImage ? 0.6 : 1, headlinePt: range.min });
    for (const p of plan) {
      const r = layout(p);
      st = p;
      res = r;
      if (!over(r)) break;
    }
    if (over(res)) notes.push(`The story is longer than its space even at the smallest readable size: ${res.flow!.overflow!.lines} more lines (${res.flow!.overflow!.words} words) — continue it on another page.`);
    else if (st.body && bodyBase && st.body.fontSizePt < bodyBase.fontSizePt) notes.push(`Body text set at ${st.body.fontSizePt} pt (design: ${bodyBase.fontSizePt} pt) so the whole story fits.`);
  }

  // 4. Short: use the space well without blowing the text up.
  let freeMm = 0;
  if (!over(res) && res.flow && !opts.continued) {
    const fits = (p: State) => {
      const r = layout(p);
      return over(r) ? null : r;
    };
    if (canImage && image && aspect && res.flow.fill < 0.92) {
      const natural = (widen.get(image.id)?.widthMm ?? image.base.widthMm) * aspect;
      const maxScale = Math.max(1, Math.min(1.6, natural / image.base.heightMm));
      let lo = 1;
      let hi = maxScale;
      for (let i = 0; i < 7 && hi - lo > 0.01; i++) {
        const mid = (lo + hi) / 2;
        if (fits({ ...st, imageScale: mid })) lo = mid;
        else hi = mid;
      }
      if (lo > 1.01) {
        st = { ...st, imageScale: lo };
        res = layout(st);
        notes.push('Short story: the photograph was given more room.');
      }
    }
    if (canHeadline && rangeBig && res.flow!.fill < 0.8 && st.headlinePt !== null && st.headlinePt < rangeBig.max) {
      for (let size = rangeBig.max; size > st.headlinePt; size -= 0.5) {
        const r = fits({ ...st, headlinePt: size });
        if (r) {
          st = { ...st, headlinePt: size };
          res = r;
          break;
        }
      }
    }
    if (canStyleBody && res.flow!.fill < 0.85) {
      for (const extra of [2, 1.5, 1, 0.5]) {
        const r = fits({ ...st, paraExtraPt: extra });
        if (r && r.flow!.fill <= 1) {
          st = { ...st, paraExtraPt: extra };
          res = r;
          break;
        }
      }
    }
    // Balanced columns: the text frames end together instead of one full column and an empty one.
    const lastFrames = chain.filter((f) => !f.locked);
    if (res.flow!.fill < 0.97 && lastFrames.length) {
      const geo0 = res.geo;
      const heights = lastFrames.map((f) => geo0.get(f.id)!.heightMm);
      const tryCut = (cut: number) => {
        const r = layout(st);
        for (const [i, f] of lastFrames.entries()) {
          const g = r.geo.get(f.id)!;
          g.heightMm = Math.max(mmOf((st.body ?? bodyBase!).leadingPt) * 2, heights[i]! - cut);
        }
        const flow = flowText(
          paragraphs,
          chain.map((f, i) => {
            const g = r.geo.get(f.id)!;
            const top = i === 0 ? (f.jumpTopMm ?? 0) : 0;
            const bottom = i === chain.length - 1 ? (f.jumpBottomMm ?? 0) : 0;
            return { id: f.id, widthMm: g.widthMm, heightMm: Math.max(0, g.heightMm - top - bottom), columns: g.columns ?? f.columns ?? 1, gutterMm: opts.gutterMm };
          }),
          r.geo.get(head!.id)?.style ?? bodyBase!,
          measurer,
          { lang: opts.lang, dropCap: Boolean(head!.dropCap) },
        );
        return flow.overflow ? null : { geo: r.geo, flow };
      };
      let lo = 0;
      let hi = Math.min(...heights);
      for (let i = 0; i < 8 && hi - lo > 0.5; i++) {
        const mid = (lo + hi) / 2;
        if (tryCut(mid)) lo = mid;
        else hi = mid;
      }
      if (lo >= 2) {
        const r = tryCut(lo);
        if (r) {
          res = r;
          freeMm = lo;
        }
      }
    }
  }

  // 5. Changes.
  const changes: BlockChange[] = [];
  for (const b of blocks) {
    if (b.locked || b.pinned) continue;
    const g = res.geo.get(b.id)!;
    // Heights round up (never lose the last line of a frame made exactly n lines tall).
    const ch: BlockChange = { id: b.id, xMm: r2(g.xMm), yMm: r2(g.yMm), widthMm: r2(g.widthMm), heightMm: Math.ceil(g.heightMm * 100 - 1e-6) / 100, hidden: g.hidden };
    if (g.style) ch.style = g.style;
    if (g.columns) ch.columns = g.columns;
    changes.push(ch);
  }
  const ov = res.flow?.overflow ?? null;
  return { changes, overflow: ov, split: ov ? { paragraph: ov.paragraph, offset: ov.offset } : null, fill: res.flow?.fill ?? 0, freeMm: r2(freeMm), notes };
}
