import { describe, expect, it } from 'vitest';
import { MonoMeasurer, PT_PER_MM, bodyVariants, fitGroup, flowText, headlineRange, type AutoBlock } from './index.js';
import type { Paragraph, TextStyleLike } from './types.js';

const m = new MonoMeasurer();
const body: TextStyleLike = { fontFamily: 'Source Serif 4', fontWeight: 400, fontSizePt: 9.5, leadingPt: 12, align: 'justify', paragraphSpacePt: 2 };
const headSt: TextStyleLike = { fontFamily: 'Source Serif 4', fontWeight: 700, fontSizePt: 36, leadingPt: 38 };
const small: TextStyleLike = { fontFamily: 'Inter', fontWeight: 600, fontSizePt: 8, leadingPt: 10 };
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i % 7}`).join(' ');
const paras = (count: number, w = 40): Paragraph[] => Array.from({ length: count }, () => ({ text: words(w) }));

/** The lead slot of a front page: kicker, headline, photo, caption, two threaded 2-column text frames. */
function lead(opts: { paragraphs: Paragraph[]; photo?: boolean; headline?: string; lockImage?: boolean }): AutoBlock[] {
  const blk = (id: string, type: string, x: number, y: number, w: number, h: number, extra: Partial<AutoBlock> = {}): AutoBlock => ({ id, type, xMm: x, yMm: y, widthMm: w, heightMm: h, base: { xMm: x, yMm: y, widthMm: w, heightMm: h }, locked: false, hidden: false, baseStyle: null, ...extra });
  return [
    blk('kicker', 'KICKER', 10, 50, 170, 5, { text: 'NATIONAL', baseStyle: small }),
    blk('head', 'HEADLINE', 10, 56, 170, 28, { text: opts.headline ?? 'Council approves the revised budget after a long debate', baseStyle: headSt }),
    blk('img', 'IMAGE', 10, 86, 170, 95, { image: opts.photo === false ? null : { widthPx: 3000, heightPx: 2000 }, locked: Boolean(opts.lockImage) }),
    blk('cap', 'CAPTION', 10, 182, 170, 5, { text: 'Councillors during the debate (Photo: Staff)', baseStyle: small }),
    blk('t1', 'TEXT_FLOW', 10, 190, 83, 120, { nextId: 't2', paragraphs: opts.paragraphs, columns: 2, baseStyle: body }),
    blk('t2', 'TEXT_FLOW', 97, 190, 83, 120, { paragraphs: null, columns: 2, baseStyle: body }),
  ];
}
const bottomOf = (r: { yMm: number; heightMm: number }) => r.yMm + r.heightMm;
const SLOT_BOTTOM = 310;

describe('fitGroup', () => {
  it('a story that fits as designed keeps the design type', () => {
    const r = fitGroup(lead({ paragraphs: paras(14) }), m, { lang: 'en', gutterMm: 4 });
    expect(r.overflow).toBeNull();
    expect(r.changes.find((c) => c.id === 't1')!.style!.fontSizePt).toBe(9.5);
  });

  it('a long story keeps the design type (size, line spacing, spacing); what does not fit is reported, never dropped', () => {
    const long = paras(60);
    const r = fitGroup(lead({ paragraphs: long }), m, { lang: 'en', gutterMm: 4 });
    const st = r.changes.find((c) => c.id === 't1')!.style ?? body;
    expect(st.fontSizePt).toBe(9.5);
    expect(st.leadingPt).toBe(body.leadingPt);
    expect(st.paragraphSpacePt ?? 0).toBe(body.paragraphSpacePt ?? 0);
    expect(r.overflow).not.toBeNull();
    expect(r.split).toEqual({ paragraph: r.overflow!.paragraph, offset: r.overflow!.offset });
    // Text before the split + text after = the whole story.
    const geo = new Map(r.changes.map((c) => [c.id, c]));
    const flow = flowText(long, ['t1', 't2'].map((id) => ({ id, widthMm: geo.get(id)!.widthMm, heightMm: geo.get(id)!.heightMm, columns: 2, gutterMm: 4 })), st, m, { lang: 'en' });
    expect(flow.overflow).toEqual(r.overflow);
    expect(r.notes.join(' ')).toMatch(/do not fit — shorten it or continue it on another page/);
  });

  it('a slightly long story is never squeezed: the photo may give room, the type never changes', () => {
    for (let n = 10; n <= 30; n += 2) {
      const r = fitGroup(lead({ paragraphs: paras(n) }), m, { lang: 'en', gutterMm: 4 });
      const st = r.changes.find((c) => c.id === 't1')!.style ?? body;
      expect([st.fontSizePt, st.leadingPt, st.paragraphSpacePt ?? 0]).toEqual([9.5, body.leadingPt, body.paragraphSpacePt ?? 0]);
      const head = r.changes.find((c) => c.id === 'head');
      if (head?.style) expect(head.style.fontSizePt).toBeGreaterThanOrEqual(26); // the headline's own range, never below it
    }
  });

  it('a short story gets a bigger photo and balanced columns, never bigger body text', () => {
    const r = fitGroup(lead({ paragraphs: paras(3) }), m, { lang: 'en', gutterMm: 4 });
    expect(r.overflow).toBeNull();
    const img = r.changes.find((c) => c.id === 'img')!;
    expect(img.heightMm).toBeGreaterThan(95);
    expect(img.heightMm).toBeLessThanOrEqual(170 * (2000 / 3000) + 0.01); // never more than the uncropped photo
    expect(r.changes.find((c) => c.id === 't1')!.style!.fontSizePt).toBe(9.5);
  });

  it('no photograph: no empty photo box, caption hidden, the text moves up under the headline', () => {
    const r = fitGroup(lead({ paragraphs: paras(20), photo: false }), m, { lang: 'en', gutterMm: 4 });
    const c = new Map(r.changes.map((x) => [x.id, x]));
    expect(c.get('img')!.hidden).toBe(true);
    expect(c.get('cap')!.hidden).toBe(true);
    expect(c.get('t1')!.yMm).toBeLessThan(120);
    expect(c.get('t1')!.yMm).toBeGreaterThanOrEqual(bottomOf(c.get('head')!));
  });

  it('photo on top and no photograph: the headline and text move up into its place', () => {
    const blk = (id: string, type: string, y: number, h: number, extra: Partial<AutoBlock> = {}): AutoBlock => ({ id, type, xMm: 10, yMm: y, widthMm: 170, heightMm: h, base: { xMm: 10, yMm: y, widthMm: 170, heightMm: h }, locked: false, hidden: false, baseStyle: null, ...extra });
    const r = fitGroup(
      [
        blk('img', 'IMAGE', 30, 90, { image: null }),
        blk('cap', 'CAPTION', 121, 6, { text: 'Caption', baseStyle: small }),
        blk('head', 'HEADLINE', 128, 25, { text: 'Water supply schedule for the week', baseStyle: headSt }),
        blk('t', 'TEXT_FLOW', 155, 170, { paragraphs: paras(12), columns: 3, baseStyle: body }),
      ],
      m,
      { lang: 'en', gutterMm: 4 },
    );
    const c = new Map(r.changes.map((x) => [x.id, x]));
    expect(c.get('head')!.yMm).toBe(30);
    expect(c.get('t')!.yMm).toBeLessThan(80);
  });

  it('pinned extra photos at the foot: the text stops above them, nothing overlaps', () => {
    const blocks = lead({ paragraphs: paras(8) });
    const pin = (id: string, type: string, y: number, h: number): AutoBlock => ({ id, type, xMm: 10, yMm: y, widthMm: 80, heightMm: h, base: { xMm: 10, yMm: y, widthMm: 80, heightMm: h }, locked: false, hidden: false, baseStyle: type === 'CAPTION' ? small : null, pinned: true, text: type === 'CAPTION' ? 'Extra' : null, image: type === 'IMAGE' ? { widthPx: 1600, heightPx: 1000 } : undefined });
    const r = fitGroup([...blocks, pin('x1', 'IMAGE', 250, 50), pin('x1c', 'CAPTION', 302, 6)], m, { lang: 'en', gutterMm: 4 });
    const t1 = r.changes.find((c) => c.id === 't1')!;
    expect(t1.yMm + t1.heightMm).toBeLessThanOrEqual(248 + 0.01);
    expect(r.changes.some((c) => c.id === 'x1')).toBe(false); // pinned blocks are the caller's
    expect(r.changes.find((c) => c.id === 'img')!.hidden).toBe(false); // the main photo is still the main photo
  });

  it('nothing overlaps and nothing leaves the slot', () => {
    for (const n of [2, 10, 30, 80]) {
      const r = fitGroup(lead({ paragraphs: paras(n) }), m, { lang: 'en', gutterMm: 4 });
      const vis = r.changes.filter((c) => !c.hidden);
      for (const a of vis) {
        expect(bottomOf(a)).toBeLessThanOrEqual(SLOT_BOTTOM + 0.01);
        for (const b of vis) {
          if (a === b) continue;
          const ox = Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);
          const oy = Math.min(bottomOf(a), bottomOf(b)) - Math.max(a.yMm, b.yMm);
          expect(ox > 0.5 && oy > 0.5, `${a.id} overlaps ${b.id} (${n} paragraphs)`).toBe(false);
        }
      }
    }
  });

  it('a locked element is never changed', () => {
    const r = fitGroup(lead({ paragraphs: paras(60), lockImage: true }), m, { lang: 'en', gutterMm: 4 });
    expect(r.changes.some((c) => c.id === 'img')).toBe(false);
  });

  it('a long headline goes down to the minimum size and gets more height, never cut', () => {
    const r = fitGroup(lead({ paragraphs: paras(5), headline: words(40) }), m, { lang: 'en', gutterMm: 4 });
    const h = r.changes.find((c) => c.id === 'head')!;
    expect(h.style!.fontSizePt).toBe(headlineRange(headSt, 'en').min);
    const lines = m.lines(words(40), h.style!, h.widthMm, { lang: 'en', indentFirst: false }).length;
    expect(h.heightMm).toBeGreaterThanOrEqual((lines * h.style!.leadingPt) / PT_PER_MM);
  });

  it('a continued story keeps the design type and reports where the page ends', () => {
    const r = fitGroup(lead({ paragraphs: paras(60) }), m, { lang: 'en', gutterMm: 4, continued: true });
    expect(r.changes.find((c) => c.id === 't1')!.style!.fontSizePt).toBe(9.5);
    expect(r.split).not.toBeNull();
  });

  it('Hindi: larger minimum size and leading', () => {
    const v = bodyVariants({ ...body, fontSizePt: 10, leadingPt: 14 }, 'hi');
    expect(Math.min(...v.map((s) => s.fontSizePt))).toBeGreaterThanOrEqual(8.5);
    for (const s of v) expect(s.leadingPt).toBeGreaterThanOrEqual(s.fontSizePt * 1.28 - 0.01);
    expect(headlineRange(headSt, 'hi').min).toBeGreaterThanOrEqual(12);
  });
});

describe('fitGroup — the fitted frame always holds what the fitter measured', () => {
  it('short and long stories, 1–6 text columns, at house sizes: laying the text out again never overflows', () => {
    const mono = new MonoMeasurer();
    const W = 'The municipal corporation approved the revised budget on Friday after a four-hour debate in which councillors raised questions about roads and drains before the monsoon season began this year'.split(' ');
    const bad: string[] = [];
    for (const [fs, ld] of [[9.5, 11.5], [9.5, 12.5]] as const)
      for (const cols of [1, 3, 4, 6])
        for (const words of [12, 20, 30, 60, 140]) {
          const body = { fontFamily: 'Source Serif 4', fontWeight: 400, fontSizePt: fs, leadingPt: ld, align: 'justify' as const, firstLineIndentEm: 1 };
          const P = Array.from({ length: words }, (_, i) => W[i % W.length]).join(' ');
          const rect = { xMm: 10, yMm: 131, widthMm: 234, heightMm: 89.25 };
          const img = { xMm: 10, yMm: 27, widthMm: 174.5, heightMm: 96.7 };
          const r = fitGroup(
            [
              { id: 'img', type: 'IMAGE', ...img, base: img, locked: false, hidden: false, baseStyle: null, image: { widthPx: 6000, heightPx: 4000 } },
              { id: 'text', type: 'TEXT_FLOW', ...rect, base: rect, locked: false, hidden: false, baseStyle: body, paragraphs: [{ text: P }], columns: cols },
            ],
            mono,
            { lang: 'en', gutterMm: 4, continued: false },
          );
          const t = r.changes.find((c) => c.id === 'text')!;
          const again = flowText([{ text: P }], [{ id: 't', widthMm: t.widthMm, heightMm: t.heightMm, columns: t.columns ?? cols, gutterMm: 4 }], t.style ?? body, mono, { lang: 'en' });
          if (!r.overflow && again.overflow) bad.push(`${fs}/${ld} ${cols} cols ${words} words → ${t.heightMm} mm`);
        }
    expect(bad).toEqual([]);
  });
});
