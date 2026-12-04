import { describe, expect, it } from 'vitest';
import { TT_CLE_001_LEDGER, materializePage, validateFamily } from './index.js';

const fam = validateFamily(TT_CLE_001_LEDGER).spec!;

describe('materializePage', () => {
  for (const lang of ['en', 'hi'] as const) {
    const v = fam.variants[lang];
    const pages = v.pages.map((p) => materializePage(v, p));
    it(`${lang}: four pages with blocks inside the live area`, () => {
      expect(pages).toHaveLength(4);
      for (const p of pages) {
        for (const b of p.blocks) {
          expect(b.xMm).toBeGreaterThanOrEqual(v.page.margins.left - 0.01);
          expect(b.yMm).toBeGreaterThanOrEqual(v.page.margins.top - 0.01);
          expect(b.xMm + b.widthMm).toBeLessThanOrEqual(v.page.trimWidthMm - v.page.margins.right + 0.01);
          expect(b.yMm + b.heightMm).toBeLessThanOrEqual(v.page.trimHeightMm - v.page.margins.bottom + 0.01);
        }
      }
    });
    it(`${lang}: masthead, imprint and ad zones are protected; text styles copied`, () => {
      const all = pages.flatMap((p) => p.blocks);
      for (const t of ['MASTHEAD', 'IMPRINT', 'AD_ZONE', 'CORRECTIONS'] as const) expect(all.filter((b) => b.type === t).every((b) => b.isProtected && b.protectedReason)).toBe(true);
      const head = all.find((b) => b.name === 'lead-head')!;
      expect(head.style.text?.fontFamily).toBe(lang === 'hi' ? v.typography['headlineLead']!.fontFamily : 'Source Serif 4');
    });
    it(`${lang}: the lead text thread is linked in order`, () => {
      const front = pages[0]!.blocks;
      const t1 = front.find((b) => b.name === 'lead-text-1')!;
      const t2 = front.find((b) => b.name === 'lead-text-2')!;
      expect(t1.nextBlockId).toBe(t2.id);
      expect(t2.nextBlockId).toBeNull();
    });
  }
});
