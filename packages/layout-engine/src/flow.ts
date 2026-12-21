import type { FitResult, Frame, Lang, LineBox, Measurer, Overflow, Paragraph, PlacedColumn, PlacedRun, TextStyleLike, FlowResult } from './types.js';


export const PT_PER_MM = 72 / 25.4;
/** Tolerance (pt) when counting lines that fit: heights are stored to 0.01 mm, so a frame made exactly n lines tall must still hold n lines. */
const EPS = 0.06;

export interface FlowOptions {
  lang: Lang;
  /** Set a drop cap on the first paragraph (uses `style.dropCapLines`). */
  dropCap?: boolean;
  /** Minimum lines of a paragraph left at the foot of a column or carried to the next (default 2). */
  minLines?: number;
  /**
   * Newspaper column finish (default true): the story's last frame is balanced (its columns share
   * the text evenly instead of the last column running short), and columns of a frame that end a
   * line or two above their neighbours get the difference as tiny extra space between paragraphs,
   * so every column ends on the same line.
   */
  balance?: boolean;
}

/** Splits a frame into its internal columns. */
export function frameColumns(f: Frame): { frameId: string; column: number; widthMm: number; heightMm: number }[] {
  const n = Math.max(1, Math.floor(f.columns ?? 1));
  const gutter = n > 1 ? (f.gutterMm ?? 4) : 0;
  const w = (f.widthMm - gutter * (n - 1)) / n;
  return Array.from({ length: n }, (_, column) => ({ frameId: f.id, column, widthMm: w, heightMm: f.heightMm }));
}

/**
 * Style of a paragraph by its role. Used by both measuring and rendering so they agree:
 * sub-headings set bold and unjustified, quotes italic.
 */
export function paragraphStyle(style: TextStyleLike, kind: Paragraph['kind'] = 'p'): TextStyleLike {
  if (kind === 'h') return { ...style, fontWeight: Math.max(style.fontWeight, 700), align: 'left', firstLineIndentEm: 0 };
  if (kind === 'quote') return { ...style, italic: true };
  return style;
}

export const countWords = (s: string) => (s.trim() ? s.trim().split(/\s+/u).length : 0);

/**
 * Flows paragraphs through the frames of a thread, column by column.
 * Fixed leading (every line takes `style.leadingPt`), optional paragraph spacing, first
 * paragraph never indented, headings kept with the following text, and widow/orphan
 * control. Whatever does not fit is reported in `overflow`; nothing is dropped.
 */
export function flowText(paragraphs: Paragraph[], frames: Frame[], style: TextStyleLike, measurer: Measurer, opts: FlowOptions): FlowResult {
  const cache = new Map<string, LineBox[]>();
  const first = flowCore(paragraphs, frames, style, measurer, opts, cache);
  if (opts.balance === false || first.overflow || !frames.length) return first;
  // 1. Balance the last frame that holds text: the smallest column height (in whole lines) at
  //    which the whole story still fits. Frame sizes are unchanged; only where the lines go.
  //    Widow/orphan rules are relaxed only when they alone stop the columns from evening out.
  const leading = style.leadingPt;
  const used = new Set(first.columns.filter((c) => c.linesUsed > 0).map((c) => c.frameId));
  const li = frames.map((f) => used.has(f.id)).lastIndexOf(true);
  const lastFrame = li >= 0 ? frames[li]! : null;
  const spread = (r: FlowResult) => {
    const cols = r.columns.filter((c) => c.frameId === lastFrame?.id);
    return cols.length ? Math.max(...cols.map((c) => c.linesUsed)) - Math.min(...cols.map((c) => c.linesUsed)) : 0;
  };
  let best = first;
  if (lastFrame && Math.max(1, Math.floor(lastFrame.columns ?? 1)) > 1) {
    const fullLines = Math.floor((lastFrame.heightMm * PT_PER_MM + EPS) / leading);
    const real = new Map(first.columns.map((c) => [`${c.frameId}|${c.column}`, c]));
    const balanced = (o: FlowOptions): FlowResult | null => {
      const attempt = (lines: number) => {
        const fr = frames.map((f, i) => (i === li ? { ...f, heightMm: (lines * leading) / PT_PER_MM + 0.001 } : f)).slice(0, li + 1);
        return flowCore(paragraphs, fr, style, measurer, o, cache);
      };
      let lo = 1;
      let hi = fullLines;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (attempt(mid).overflow) lo = mid + 1;
        else hi = mid;
      }
      if (hi >= fullLines) return null;
      const r = attempt(hi);
      if (r.overflow) return null;
      // Report the real frame size and capacity (fill/“short for its space” checks stay honest).
      const cols = [...r.columns.map((c) => ({ ...c, heightMm: real.get(`${c.frameId}|${c.column}`)?.heightMm ?? c.heightMm, lineCapacity: real.get(`${c.frameId}|${c.column}`)?.lineCapacity ?? c.lineCapacity })), ...first.columns.slice(r.columns.length).map((c) => ({ ...c, runs: [], linesUsed: 0 }))];
      return { ...first, columns: cols };
    };
    best = balanced(opts) ?? first;
    if (spread(best) > 1) {
      const relaxed = balanced({ ...opts, minLines: 1 });
      if (relaxed && spread(relaxed) < spread(best)) best = relaxed;
    }
  }
  // 2. Column finish: within each frame, a column that ends above the longest one gets the
  //    difference — first as small extra space at its paragraph breaks (≤ ½ line each), the rest
  //    as slightly more open line spacing in that column (≤ 15 %). Never more: a gap that needs
  //    more is left as it is rather than distorting the type.
  const paraSpace = style.paragraphSpacePt ?? 0;
  const usedPt = (c: PlacedColumn) => c.runs.reduce((h, r) => h + r.spaceBeforePt + r.lineCount * leading, 0);
  const byFrame = new Map<string, PlacedColumn[]>();
  for (const c of best.columns) byFrame.set(c.frameId, [...(byFrame.get(c.frameId) ?? []), c]);
  for (const cols of byFrame.values()) {
    if (cols.length < 2) continue;
    const target = Math.max(...cols.map(usedPt));
    for (const c of cols) {
      const gap = target - usedPt(c);
      if (gap <= EPS || !c.runs.length) continue;
      const breaks = c.runs.filter((r, i) => i > 0 && r.isParagraphStart);
      const perLineMax = leading * 0.15;
      const atBreaks = Math.min(gap, breaks.length * leading * 0.5);
      const rest = gap - atBreaks;
      if (rest > perLineMax * c.linesUsed + EPS) continue;
      if (breaks.length && atBreaks > EPS) {
        const add = Math.round((atBreaks / breaks.length) * 100) / 100;
        for (const r of breaks) r.spaceBeforePt = Math.round((r.spaceBeforePt + add) * 100) / 100;
      }
      if (rest > EPS && c.linesUsed > 0) {
        const extra = Math.round((rest / c.linesUsed) * 1000) / 1000;
        for (const r of c.runs) r.extraLeadingPt = extra;
      }
    }
  }
  return best;
}

/** Measured lines per paragraph/offset/width: shared by the balancing attempts of one flow. */
function flowCore(paragraphs: Paragraph[], frames: Frame[], style: TextStyleLike, measurer: Measurer, opts: FlowOptions, cache: Map<string, LineBox[]>): FlowResult {
  const minLines = Math.max(1, opts.minLines ?? 2);
  const leading = style.leadingPt;
  const paraSpace = style.paragraphSpacePt ?? 0;
  const warnings: string[] = [];
  const paras = paragraphs.filter((p) => p.text.trim().length > 0);

  const dropCapLines = opts.dropCap ? Math.max(0, style.dropCapLines ?? 0) : 0;
  const firstLetter = paras[0]?.text.trim().match(/^\P{M}\p{M}*/u)?.[0] ?? '';
  const dropCapWidth = dropCapLines > 1 && firstLetter && measurer.dropCapWidthMm ? measurer.dropCapWidthMm(firstLetter, style, dropCapLines, opts.lang) : 0;

  /** Typographic treatment of a paragraph start (shared by measuring and rendering). */
  const startOf = (p: number) => {
    const para = paras[p]!;
    const prev = paras[p - 1];
    const indentFirst = p > 0 && (para.kind ?? 'p') === 'p' && (prev?.kind ?? 'p') !== 'h' && (style.firstLineIndentEm ?? 0) > 0;
    const dropCap = p === 0 && dropCapWidth > 0 ? { lines: dropCapLines, widthMm: dropCapWidth } : undefined;
    return { indentFirst, dropCap };
  };

  function measure(p: number, offset: number, widthMm: number): LineBox[] {
    const key = `${p}|${offset}|${widthMm.toFixed(3)}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const para = paras[p]!;
    const isStart = offset === 0;
    const { indentFirst, dropCap } = isStart ? startOf(p) : { indentFirst: false, dropCap: undefined };
    const lines = measurer.lines(para.text.slice(offset), paragraphStyle(style, para.kind), widthMm, { lang: opts.lang, indentFirst, dropCap }).map((l) => ({ ...l, start: l.start + offset, end: l.end + offset }));
    cache.set(key, lines);
    return lines;
  }

  const columns: PlacedColumn[] = [];
  let p = 0;
  let offset = 0;
  let totalCapacity = 0;
  let totalUsed = 0;

  for (const frame of frames) {
    for (const col of frameColumns(frame)) {
      const heightPt = col.heightMm * PT_PER_MM;
      const capacity = Math.floor((heightPt + EPS) / leading);
      totalCapacity += capacity;
      const placed: PlacedColumn = { frameId: col.frameId, column: col.column, widthMm: col.widthMm, heightMm: col.heightMm, runs: [], linesUsed: 0, lineCapacity: capacity };
      columns.push(placed);
      if (capacity === 0) {
        warnings.push(`Frame "${col.frameId}" column ${col.column + 1} is shorter than one line.`);
        continue;
      }
      if (col.widthMm < 8) warnings.push(`Frame "${col.frameId}" column ${col.column + 1} is only ${col.widthMm.toFixed(1)} mm wide.`);
      let usedPt = 0;
      while (p < paras.length) {
        const para = paras[p]!;
        const isStart = offset === 0;
        const spaceBefore = isStart && placed.runs.length > 0 ? paraSpace : 0;
        const maxLines = Math.floor((heightPt - usedPt - spaceBefore + EPS) / leading);
        if (maxLines <= 0) break;
        const lines = measure(p, offset, col.widthMm);
        if (lines.length === 0) {
          p++;
          offset = 0;
          continue;
        }
        let take = Math.min(lines.length, maxLines);
        const columnEmpty = placed.runs.length === 0;
        if (take < lines.length) {
          // Orphan: do not start a paragraph at the foot of a column with too few lines.
          if (isStart && take < Math.min(minLines, lines.length) && !columnEmpty) break;
          // Widow: do not carry fewer than `minLines` lines to the next column.
          const carried = lines.length - take;
          if (carried < minLines) {
            const reduced = take - (minLines - carried);
            const floor = isStart ? minLines : 1;
            if (reduced >= floor) take = reduced;
            else if (!columnEmpty) break;
          }
        } else if ((para.kind ?? 'p') === 'h' && p + 1 < paras.length && !columnEmpty) {
          // Keep a heading with at least `minLines` lines of the next paragraph.
          const roomAfter = Math.floor((heightPt - usedPt - spaceBefore - take * leading - paraSpace + EPS) / leading);
          if (roomAfter < minLines) break;
        }
        if (take <= 0) break;
        const run: PlacedRun = {
          paragraph: p,
          start: lines[0]!.start,
          end: lines[take - 1]!.end,
          lineCount: take,
          endsHyphenated: take < lines.length && lines[take - 1]!.hyphenated,
          isParagraphStart: isStart,
          isParagraphEnd: take === lines.length,
          spaceBeforePt: spaceBefore,
          indentFirst: isStart && startOf(p).indentFirst,
          ...(isStart && startOf(p).dropCap ? { dropCap: startOf(p).dropCap } : {}),
        };
        placed.runs.push(run);
        placed.linesUsed += take;
        usedPt += spaceBefore + take * leading;
        if (take === lines.length) {
          p++;
          offset = 0;
        } else {
          offset = run.end;
          break;
        }
      }
      totalUsed += placed.linesUsed;
    }
  }

  let overflow: Overflow | null = null;
  if (p < paras.length) {
    const rest = [paras[p]!.text.slice(offset), ...paras.slice(p + 1).map((x) => x.text)];
    const last = columns[columns.length - 1];
    let lines = 0;
    if (last && last.widthMm > 0) {
      lines += measure(p, offset, last.widthMm).length;
      for (let q = p + 1; q < paras.length; q++) lines += measure(q, 0, last.widthMm).length;
    }
    overflow = { paragraph: p, offset, words: rest.reduce((n, s) => n + countWords(s), 0), characters: rest.reduce((n, s) => n + s.length, 0), lines };
  }
  if (frames.length === 0) warnings.push('No text frames in this thread.');
  return { paragraphs: paras, columns, overflow, fill: totalCapacity ? totalUsed / totalCapacity : 0, warnings };
}

/**
 * Finds the largest headline size within `style.fit` (0.5 pt steps) at which `text` fits
 * the box. Leading scales with size. Without `fit`, the style's own size is checked.
 * If even the minimum does not fit, returns `ok: false` with the overflowing line count.
 */
export function fitHeadline(text: string, style: TextStyleLike, box: { widthMm: number; heightMm: number }, measurer: Measurer, lang: Lang): FitResult {
  const ratio = style.leadingPt / style.fontSizePt;
  const heightPt = box.heightMm * PT_PER_MM;
  const min = style.fit?.minSizePt ?? style.fontSizePt;
  const max = style.fit?.maxSizePt ?? style.fontSizePt;
  const at = (size: number) => {
    const s = { ...style, fontSizePt: size, leadingPt: +(size * ratio).toFixed(2) };
    const n = measurer.lines(text, s, box.widthMm, { lang, indentFirst: false }).length;
    return { n, leading: s.leadingPt, fits: n * s.leadingPt <= heightPt + EPS };
  };
  const steps = Math.round((max - min) / 0.5);
  let lo = 0;
  let hi = steps;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (at(min + mid * 0.5).fits) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (best >= 0) {
    const size = min + best * 0.5;
    const r = at(size);
    return { ok: true, fontSizePt: size, leadingPt: r.leading, lines: r.n, overflowLines: 0 };
  }
  const r = at(min);
  return { ok: false, fontSizePt: min, leadingPt: r.leading, lines: r.n, overflowLines: r.n - Math.floor((heightPt + EPS) / r.leading) };
}

/** Checks a fixed-size text block (caption, kicker, deck…) and reports overflow lines. */
export function checkBlock(text: string, style: TextStyleLike, box: { widthMm: number; heightMm: number }, measurer: Measurer, lang: Lang): { lines: number; capacity: number; overflowLines: number } {
  const lines = text.trim() ? measurer.lines(text, style, box.widthMm, { lang, indentFirst: false }).length : 0;
  const capacity = Math.floor((box.heightMm * PT_PER_MM + EPS) / style.leadingPt);
  return { lines, capacity, overflowLines: Math.max(0, lines - capacity) };
}
