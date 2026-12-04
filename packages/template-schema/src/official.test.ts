import { describe, expect, it } from 'vitest';
import { OFFICIAL_DESIGNS, TT_REF_001_OFFICIAL, validateFamily, materializePage, variantSpecSchema } from './index.js';

describe('TT-REF-001 official design', () => {
  const r = validateFamily(TT_REF_001_OFFICIAL);
  it('is valid with no errors', () => {
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(r.ok).toBe(true);
  });
  it('has the reference structure', () => {
    const en = r.spec!.variants.en;
    expect(en.pages.map((p) => p.role)).toEqual(['FRONT', 'NATIONAL_STATE', 'CITY_REGIONAL', 'BACK']);
    const mast = en.pages[0]!.blocks.find((b) => b.type === 'MASTHEAD')!;
    expect(mast.props['composition']).toBe('trieagle-official');
    expect(mast.props['infoStrip']).toBe(true);
    expect(en.pages[0]!.blocks.find((b) => b.id === 'lead-head')!.layer).toBe('overlay');
    expect(en.pages.slice(1).every((p) => p.blocks.some((b) => b.type === 'FOLIO' && b.props['variant'] === 'blue-bar'))).toBe(true);
    expect(en.pages[3]!.blocks.some((b) => b.type === 'IMPRINT' && b.isProtected)).toBe(true);
  });
  it('uses Unicode Devanagari faces for Hindi', () => {
    const hi = r.spec!.variants.hi;
    expect(Object.values(hi.typography).every((s) => /Devanagari|Mukta|Hind/.test(s.fontFamily))).toBe(true);
  });
  it('materialises every page inside the trim', () => {
    const v = variantSpecSchema.parse(r.spec!.variants.en);
    for (const p of v.pages) for (const b of materializePage(v, p).blocks) {
      expect(b.xMm).toBeGreaterThanOrEqual(0);
      expect(b.xMm + b.widthMm).toBeLessThanOrEqual(280.01);
      expect(b.yMm + b.heightMm).toBeLessThanOrEqual(430.01);
    }
  });
  it('is exported as an official design', () => expect(OFFICIAL_DESIGNS.map((f) => f.familyKey)).toEqual(['TT-REF-001']));
});
