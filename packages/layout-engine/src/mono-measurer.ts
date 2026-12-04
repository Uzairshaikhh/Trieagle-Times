import type { LineBox, MeasureOptions, Measurer, TextStyleLike } from './types.js';

/**
 * Deterministic measurer for tests and server-side estimates: every character is
 * `0.5 × font size` wide, breaks only at spaces (or inside words longer than a line).
 */
export class MonoMeasurer implements Measurer {
  constructor(private charEm = 0.5) {}
  private charMm(style: TextStyleLike) {
    return style.fontSizePt * this.charEm * (25.4 / 72);
  }
  lines(text: string, style: TextStyleLike, widthMm: number, opts: MeasureOptions): LineBox[] {
    const cw = this.charMm(style);
    const out: LineBox[] = [];
    let start = 0;
    let lineNo = 0;
    while (start < text.length) {
      while (text[start] === ' ') start++;
      if (start >= text.length) break;
      let width = widthMm;
      if (lineNo === 0 && opts.indentFirst) width -= (style.firstLineIndentEm ?? 0) * style.fontSizePt * (25.4 / 72);
      if (opts.dropCap && lineNo < opts.dropCap.lines) width -= opts.dropCap.widthMm;
      const max = Math.max(1, Math.floor(width / cw));
      if (text.length - start <= max) {
        out.push({ start: lineNo === 0 ? 0 : start, end: text.length, hyphenated: false });
        break;
      }
      const slice = text.slice(start, start + max + 1);
      const sp = slice.lastIndexOf(' ');
      const end = sp > 0 ? start + sp : start + max;
      out.push({ start: lineNo === 0 ? 0 : start, end, hyphenated: sp <= 0 });
      start = end;
      lineNo++;
    }
    return out;
  }
  dropCapWidthMm(_l: string, style: TextStyleLike, lines: number) {
    return lines * style.leadingPt * 0.6 * (25.4 / 72);
  }
}
