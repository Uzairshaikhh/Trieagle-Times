import { cssText, textCss } from './css.js';
import type { Lang, LineBox, MeasureOptions, Measurer, TextStyleLike } from './types.js';

const PX_PER_MM = 96 / 25.4;

/** First grapheme of a paragraph (the drop-cap letter) and the rest. */
export function dropCapParts(text: string): { letter: string; rest: string } {
  const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const first = seg.segment(text)[Symbol.iterator]().next().value?.segment ?? '';
  return { letter: first, rest: text.slice(first.length) };
}

/** CSS for the floated drop-cap box (must match between measuring and rendering). */
export function dropCapCss(style: TextStyleLike, dc: { lines: number; widthMm: number }): Record<string, string> {
  const h = dc.lines * style.leadingPt;
  return {
    float: 'left',
    width: `${dc.widthMm}mm`,
    height: `${h}pt`,
    fontSize: `${(h * 0.92).toFixed(2)}pt`,
    lineHeight: `${h}pt`,
    fontWeight: '700',
    textIndent: '0',
    margin: '0',
  };
}

/**
 * Measures line breaks with the browser's own text engine (HarfBuzz shaping, Devanagari
 * clusters, hyphenation). Works in the designer and in headless Chromium for print.
 * Line ends are found by binary search over grapheme boundaries comparing glyph tops,
 * so a Devanagari conjunct or matra is never split.
 */
export class DomMeasurer implements Measurer {
  private host: HTMLElement;
  private el: HTMLElement;
  private range: Range;

  constructor(private doc: Document = document, private palette?: Record<string, string>) {
    this.host = doc.createElement('div');
    this.host.setAttribute('aria-hidden', 'true');
    this.host.style.cssText = 'position:absolute;left:-100000px;top:0;visibility:hidden;contain:layout style;';
    this.el = doc.createElement('div');
    this.host.appendChild(this.el);
    doc.body.appendChild(this.host);
    this.range = doc.createRange();
  }

  dispose() {
    this.host.remove();
  }

  lines(text: string, style: TextStyleLike, widthMm: number, opts: MeasureOptions): LineBox[] {
    if (!text) return [];
    const el = this.el;
    el.lang = opts.lang;
    el.style.cssText = cssText({ ...textCss(style, opts.lang, this.palette), width: `${widthMm}mm`, textIndent: opts.indentFirst ? `${style.firstLineIndentEm ?? 0}em` : '0' });
    let node: Text;
    let base = 0;
    if (opts.dropCap) {
      const { letter, rest } = dropCapParts(text);
      const cap = this.doc.createElement('span');
      cap.style.cssText = cssText(dropCapCss(style, opts.dropCap));
      cap.textContent = letter;
      node = this.doc.createTextNode(rest);
      el.replaceChildren(cap, node);
      base = letter.length;
    } else {
      node = this.doc.createTextNode(text);
      el.replaceChildren(node);
    }
    const t = node.data;
    if (!t) return [{ start: 0, end: text.length, hyphenated: false }];

    // Candidate break points: grapheme starts.
    const bounds: number[] = [];
    for (const s of new Intl.Segmenter(opts.lang, { granularity: 'grapheme' }).segment(t)) bounds.push(s.index);
    const n = bounds.length;
    const endOf = (i: number) => (i + 1 < n ? bounds[i + 1]! : t.length);
    const tops = new Map<number, number>();
    const topAt = (i: number): number => {
      const hit = tops.get(i);
      if (hit !== undefined) return hit;
      this.range.setStart(node, bounds[i]!);
      this.range.setEnd(node, endOf(i));
      const rects = this.range.getClientRects();
      // A collapsed space has no box: it belongs to the line it follows.
      const v = rects.length ? rects[rects.length - 1]!.top : i > 0 ? topAt(i - 1) : 0;
      tops.set(i, v);
      return v;
    };
    const tol = (style.leadingPt * (96 / 72)) / 2;
    const out: LineBox[] = [];
    let i = 0;
    while (i < n) {
      const top = topAt(i);
      let lo = i;
      let hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (topAt(mid) <= top + tol) lo = mid;
        else hi = mid - 1;
      }
      const end = endOf(lo);
      const last = t.slice(bounds[lo]!, end);
      const next = end < t.length ? t.slice(end, endOf(lo + 1)) : '';
      const hyphenated = /[\p{L}\p{M}\p{N}]$/u.test(last) && /^[\p{L}\p{M}\p{N}]/u.test(next);
      out.push({ start: (out.length === 0 ? 0 : base + bounds[i]!), end: base + end, hyphenated });
      i = lo + 1;
    }
    return out;
  }

  dropCapWidthMm(letter: string, style: TextStyleLike, lines: number, lang: Lang): number {
    const span = this.doc.createElement('span');
    const h = lines * style.leadingPt;
    span.style.cssText = cssText({ ...textCss(style, lang, this.palette), fontSize: `${(h * 0.92).toFixed(2)}pt`, lineHeight: `${h}pt`, fontWeight: '700', display: 'inline-block', width: 'auto', textIndent: '0' });
    span.textContent = letter;
    this.el.replaceChildren(span);
    const wPx = span.getBoundingClientRect().width;
    return +(wPx / PX_PER_MM + 1.2).toFixed(2); // + 1.2 mm breathing space before the text
  }
}
