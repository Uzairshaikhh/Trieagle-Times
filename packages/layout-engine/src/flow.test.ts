import { describe, expect, it } from 'vitest';
import { MonoMeasurer, PT_PER_MM, checkBlock, fitHeadline, flowText, runText } from './index.js';
import type { Paragraph, TextStyleLike } from './types.js';

const body: TextStyleLike = { fontFamily: 'Source Serif 4', fontWeight: 400, fontSizePt: 10, leadingPt: 12, align: 'justify', firstLineIndentEm: 1 };
const m = new MonoMeasurer();
// 10 pt × 0.5 = 1.764 mm per char → a 44.1 mm column holds 25 characters.
const W = 25 * 10 * 0.5 * (25.4 / 72);
const H = (lines: number) => (lines * 12) / PT_PER_MM;
const words = (n: number, w = 'word') => Array.from({ length: n }, () => w).join(' ');
const P = (...t: string[]): Paragraph[] => t.map((text) => ({ text }));

describe('flowText', () => {
  it('fits a short story in one column without overflow', () => {
    const r = flowText(P(words(8)), [{ id: 'a', widthMm: W, heightMm: H(10) }], body, m, { lang: 'en' });
    expect(r.overflow).toBeNull();
    expect(r.columns[0]!.linesUsed).toBe(2);
    expect(r.columns[0]!.runs[0]!.indentFirst).toBe(false); // first paragraph never indented
  });

  it('threads across frames and internal columns in order', () => {
    const r = flowText(P(words(40), words(40)), [{ id: 'a', widthMm: W * 2 + 4, heightMm: H(5), columns: 2, gutterMm: 4 }, { id: 'b', widthMm: W, heightMm: H(10) }], body, m, { lang: 'en' });
    expect(r.columns.map((c) => `${c.frameId}${c.column}`)).toEqual(['a0', 'a1', 'b0']);
    expect(r.overflow).toBeNull();
    const placed = r.columns.flatMap((c) => c.runs);
    // Every character of every paragraph is placed exactly once, in order.
    for (const [pi, para] of r.paragraphs.entries()) {
      const runs = placed.filter((x) => x.paragraph === pi);
      expect(runs[0]!.start).toBe(0);
      expect(runs[runs.length - 1]!.end).toBe(para.text.length);
      for (let k = 1; k < runs.length; k++) expect(runs[k]!.start).toBe(runs[k - 1]!.end);
    }
    expect(placed.find((x) => x.paragraph === 1)!.indentFirst).toBe(true);
  });

  it('balances the last frame: columns share the text instead of the last one running short', () => {
    // 6 paragraphs × 2 lines = 12 lines (+ paragraph breaks) in a 3-column, 20-line frame.
    const frame = { id: 'a', widthMm: W * 3 + 8, heightMm: H(20), columns: 3, gutterMm: 4 };
    const r = flowText(P(...Array.from({ length: 6 }, () => words(9))), [frame], body, m, { lang: 'en' });
    expect(r.overflow).toBeNull();
    const used = r.columns.map((c) => c.linesUsed);
    expect(Math.max(...used) - Math.min(...used)).toBeLessThanOrEqual(2); // was 20/…/0 before balancing
    expect(r.columns.every((c) => c.lineCapacity === 20)).toBe(true); // real frame capacity still reported
    // Every column ends on the same line: shorter columns get the difference between paragraphs.
    const end = (c: (typeof r.columns)[number]) => c.runs.reduce((h, x) => h + x.spaceBeforePt + x.lineCount * (12 + (x.extraLeadingPt ?? 0)), 0);
    const ends = r.columns.map(end);
    expect(Math.max(...ends) - Math.min(...ends)).toBeLessThan(0.05);
    const off = flowText(P(...Array.from({ length: 6 }, () => words(9))), [frame], body, m, { lang: 'en', balance: false });
    expect(off.columns[0]!.linesUsed).toBeGreaterThan(off.columns[2]!.linesUsed); // old behaviour on request
  });

  it('a column a line short is finished with slightly opened spacing , never a big gap (≤ 15 %)', () => {
    // 3 columns, 11 lines of one long paragraph → 4 + 4 + 3: the last column opens by 1 line over 3.
    const frame = { id: 'a', widthMm: W * 3 + 8, heightMm: H(20), columns: 3, gutterMm: 4 };
    const r = flowText(P(words(54)), [frame], body, m, { lang: 'en' });
    expect(r.overflow).toBeNull();
    for (const c of r.columns) for (const x of c.runs) expect(x.extraLeadingPt ?? 0).toBeLessThanOrEqual(12 * 0.15 + 1e-6);
    for (const c of r.columns) for (const x of c.runs) expect(x.spaceBeforePt).toBeLessThanOrEqual(6 + 1e-6);
  });

  it('balancing never changes what fits: a story that overflows is left as it was', () => {
    const frame = { id: 'a', widthMm: W * 2 + 4, heightMm: H(5), columns: 2, gutterMm: 4 };
    const r = flowText(P(words(200)), [frame], body, m, { lang: 'en' });
    expect(r.overflow).not.toBeNull();
    expect(r.columns.map((c) => c.linesUsed)).toEqual([5, 5]);
  });

  it('reports overflow instead of clipping', () => {
    const r = flowText(P(words(200)), [{ id: 'a', widthMm: W, heightMm: H(4) }], body, m, { lang: 'en' });
    expect(r.columns[0]!.linesUsed).toBe(4);
    expect(r.overflow).not.toBeNull();
    expect(r.overflow!.words).toBeGreaterThan(150);
    expect(r.overflow!.lines).toBeGreaterThan(30);
    const shown = r.columns[0]!.runs.map((x) => r.paragraphs[x.paragraph]!.text.slice(x.start, x.end)).join(' ');
    expect(countW(shown) + r.overflow!.words).toBe(200);
  });

  it('avoids orphans: a paragraph does not start with one line at the foot of a column', () => {
    // First paragraph takes 4 of 5 lines; the next (3 lines) must not leave 1 line behind.
    const r = flowText(P(words(19), words(14)), [{ id: 'a', widthMm: W, heightMm: H(5) }, { id: 'b', widthMm: W, heightMm: H(5) }], body, m, { lang: 'en' });
    expect(r.columns[0]!.runs.length).toBe(1);
    expect(r.columns[1]!.runs[0]!.isParagraphStart).toBe(true);
  });

  it('avoids widows: never carries a single line to the next column', () => {
    const r = flowText(P(words(30)), [{ id: 'a', widthMm: W, heightMm: H(5) }, { id: 'b', widthMm: W, heightMm: H(5) }], body, m, { lang: 'en' });
    const total = r.columns.reduce((n, c) => n + c.linesUsed, 0);
    expect(total).toBe(6);
    expect(r.columns[1]!.linesUsed).toBeGreaterThanOrEqual(2);
  });

  it('keeps a heading with its following text', () => {
    const paras: Paragraph[] = [{ text: words(16) }, { text: 'Heading here', kind: 'h' }, { text: words(10) }];
    const r = flowText(paras, [{ id: 'a', widthMm: W, heightMm: H(5) }, { id: 'b', widthMm: W, heightMm: H(5) }], body, m, { lang: 'en' });
    expect(r.columns[1]!.runs[0]!.paragraph).toBe(1);
    expect(r.columns[1]!.runs[1]!.indentFirst).toBe(false); // no indent after a heading
  });

  it('marks continued paragraphs for justified last lines and reports fill', () => {
    const r = flowText(P(words(30)), [{ id: 'a', widthMm: W, heightMm: H(3) }, { id: 'b', widthMm: W, heightMm: H(10) }], body, m, { lang: 'en' });
    expect(r.columns[0]!.runs[0]!.isParagraphEnd).toBe(false);
    expect(r.fill).toBeCloseTo(6 / 13, 2);
  });

  it('narrows the first lines for a drop cap', () => {
    const style = { ...body, dropCapLines: 3 };
    const plain = flowText(P(words(30)), [{ id: 'a', widthMm: W, heightMm: H(20) }], style, m, { lang: 'en' });
    const cap = flowText(P(words(30)), [{ id: 'a', widthMm: W, heightMm: H(20) }], style, m, { lang: 'en', dropCap: true });
    expect(cap.columns[0]!.linesUsed).toBeGreaterThan(plain.columns[0]!.linesUsed);
    expect(cap.columns[0]!.runs[0]!.dropCap?.lines).toBe(3);
  });

  it('warns about frames shorter than one line', () => {
    const r = flowText(P(words(5)), [{ id: 'tiny', widthMm: W, heightMm: 2 }], body, m, { lang: 'en' });
    expect(r.warnings[0]).toMatch(/shorter than one line/);
    expect(r.overflow).not.toBeNull();
  });

  it('draws a hyphen where a word was broken', () => {
    expect(runText('abcdef', { paragraph: 0, start: 0, end: 3, lineCount: 1, endsHyphenated: true, isParagraphStart: true, isParagraphEnd: false, spaceBeforePt: 0, indentFirst: false })).toBe('abc‐');
  });
});

const countW = (s: string) => s.trim().split(/\s+/).length;

describe('fitHeadline', () => {
  const head: TextStyleLike = { fontFamily: 'Source Serif 4', fontWeight: 700, fontSizePt: 30, leadingPt: 32, fit: { minSizePt: 20, maxSizePt: 40 } };
  it('chooses the largest size that fits', () => {
    const r = fitHeadline('Short head', head, { widthMm: 80, heightMm: 20 }, m, 'en');
    expect(r.ok).toBe(true);
    expect(r.fontSizePt).toBe(40);
  });
  it('shrinks a long headline within limits', () => {
    const r = fitHeadline('A considerably longer headline that needs several lines to fit', head, { widthMm: 80, heightMm: 30 }, m, 'en');
    expect(r.ok).toBe(true);
    expect(r.fontSizePt).toBeLessThan(40);
    expect(r.fontSizePt).toBeGreaterThanOrEqual(20);
    expect(r.lines * r.leadingPt).toBeLessThanOrEqual(30 * PT_PER_MM + 0.01);
  });
  it('reports overflow below the minimum size instead of shrinking further', () => {
    const r = fitHeadline(words(40, 'headline'), head, { widthMm: 60, heightMm: 15 }, m, 'en');
    expect(r.ok).toBe(false);
    expect(r.fontSizePt).toBe(20);
    expect(r.overflowLines).toBeGreaterThan(0);
  });
});

describe('checkBlock', () => {
  it('counts overflowing caption lines', () => {
    const cap: TextStyleLike = { fontFamily: 'Inter', fontWeight: 400, fontSizePt: 8, leadingPt: 10 };
    const r = checkBlock(words(30), cap, { widthMm: 40, heightMm: 10 / PT_PER_MM }, m, 'en');
    expect(r.capacity).toBe(1);
    expect(r.overflowLines).toBeGreaterThan(0);
  });
});
