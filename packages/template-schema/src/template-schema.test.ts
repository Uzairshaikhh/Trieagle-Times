import { describe, expect, it } from 'vitest';
import {
  CATEGORY_QUOTAS,
  DUPLICATE_THRESHOLD,
  TEMPLATE_LIBRARY,
  OFFICIAL_DESIGNS,
  LIBRARY_DEFS,
  buildFamily,
  TT_CLE_001_LEDGER,
  auditLibrary,
  familySimilarity,
  resolveFrame,
  validateFamily,
  variantFingerprint,
  type FamilySpec,
} from './index.js';

const clone = <T>(x: T): T => structuredClone(x);
const ledger = () => validateFamily(TT_CLE_001_LEDGER).spec!;

describe('quotas', () => {
  it('sum to exactly 100 families', () => {
    expect(Object.values(CATEGORY_QUOTAS).reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe('TT-CLE-001 The Ledger', () => {
  const result = validateFamily(TT_CLE_001_LEDGER);
  it('passes validation with no errors', () => {
    expect(result.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(result.ok).toBe(true);
  });
  it('has four pages in the default role order for both languages', () => {
    for (const lang of ['en', 'hi'] as const)
      expect(result.spec!.variants[lang].pages.map((p) => p.role)).toEqual(['FRONT', 'NATIONAL_STATE', 'CITY_REGIONAL', 'BACK']);
  });
  it('protects masthead, imprint, corrections and ad labels', () => {
    const blocks = result.spec!.variants.en.pages.flatMap((p) => p.blocks);
    for (const t of ['MASTHEAD', 'IMPRINT', 'CORRECTIONS', 'AD_ZONE'] as const) {
      const found = blocks.filter((b) => b.type === t);
      expect(found.length, t).toBeGreaterThan(0);
      expect(found.every((b) => b.isProtected), t).toBe(true);
    }
  });
  it('Hindi variant is adapted, not a word swap', () => {
    const { en, hi } = result.spec!.variants;
    expect(hi.typography.bodyText!.fontFamily).toBe('Noto Serif Devanagari');
    expect(hi.typography.bodyText!.leadingPt / hi.typography.bodyText!.fontSizePt).toBeGreaterThanOrEqual(1.3);
    expect(Object.values(hi.typography).every((s) => s.transform === 'none' && s.trackingEm === 0)).toBe(true);
    // Deeper headline modules change the geometry.
    expect(variantFingerprint(hi)).not.toBe(variantFingerprint(en));
  });
  it('resolves frames inside the trim and safe area', () => {
    const v = result.spec!.variants.en;
    for (const page of v.pages)
      for (const b of page.blocks) {
        const r = resolveFrame(v, page, b.frame);
        expect(r.x).toBeGreaterThanOrEqual(v.page.margins.left - 1e-6);
        expect(r.y).toBeGreaterThanOrEqual(v.page.margins.top - 1e-6);
        expect(r.x + r.width).toBeLessThanOrEqual(v.page.trimWidthMm - v.page.margins.right + 1e-6);
        expect(r.y + r.height).toBeLessThanOrEqual(v.page.trimHeightMm - v.page.margins.bottom + 1e-6);
      }
  });
  it('masthead resolves to the full safe width (234 mm) at 254 × 381 mm', () => {
    const v = result.spec!.variants.en;
    const page = v.pages[0]!;
    const r = resolveFrame(v, page, page.blocks.find((b) => b.type === 'MASTHEAD')!.frame);
    expect(r.width).toBeCloseTo(234, 6);
  });
});

describe('validation rejects broken templates', () => {
  it('rejects a Latin font in the Hindi variant', () => {
    const f = clone(TT_CLE_001_LEDGER) as any;
    f.variants.hi.typography.bodyText.fontFamily = 'Source Serif 4';
    expect(validateFamily(f).issues.map((i) => i.code)).toContain('HINDI_FONT');
  });
  it('rejects tight Devanagari body leading', () => {
    const f = clone(TT_CLE_001_LEDGER) as any;
    f.variants.hi.typography.bodyText.leadingPt = 11;
    expect(validateFamily(f).issues.map((i) => i.code)).toContain('BODY_LEADING');
  });
  it('rejects a missing imprint', () => {
    const f = clone(TT_CLE_001_LEDGER) as any;
    for (const v of [f.variants.en, f.variants.hi]) for (const p of v.pages) p.blocks = p.blocks.filter((b: any) => b.type !== 'IMPRINT');
    expect(validateFamily(f).issues.map((i) => i.code)).toContain('IMPRINT_MISSING');
  });
  it('rejects an unprotected masthead', () => {
    const f = clone(TT_CLE_001_LEDGER) as any;
    f.variants.en.pages[0].blocks[0].isProtected = false;
    expect(validateFamily(f).issues.map((i) => i.code)).toContain('UNPROTECTED_ZONE');
  });
  it('rejects an unlabelled ad zone', () => {
    const f = clone(TT_CLE_001_LEDGER) as any;
    f.variants.en.pages[0].blocks.find((b: any) => b.type === 'AD_ZONE').props.label = '';
    expect(validateFamily(f).issues.map((i) => i.code)).toContain('AD_LABEL');
  });
  it('rejects overlapping base blocks', () => {
    const f = clone(TT_CLE_001_LEDGER) as any;
    f.variants.en.pages[0].blocks.push({ id: 'intruder', type: 'IMAGE', frame: { col: 0, span: 2, row: 12, rowSpan: 2 } });
    expect(validateFamily(f).issues.map((i) => i.code)).toContain('OVERLAP');
  });
  it('rejects a three-page issue', () => {
    const f = clone(TT_CLE_001_LEDGER) as any;
    f.variants.en.pages.pop();
    expect(validateFamily(f).ok).toBe(false);
  });
});

describe('duplicate detection', () => {
  it('flags a recoloured, renamed, font-swapped copy as a duplicate', () => {
    const copy = clone(ledger()) as FamilySpec;
    copy.familyKey = 'TT-CLE-002';
    copy.name = 'Totally New Design';
    copy.variants.en.palette.accent = '#0055AA';
    copy.variants.en.typography.bodyText!.fontFamily = 'Merriweather';
    expect(familySimilarity(ledger(), copy)).toBeGreaterThanOrEqual(DUPLICATE_THRESHOLD);
    const report = auditLibrary([TT_CLE_001_LEDGER, copy]);
    expect(report.duplicates).toHaveLength(1);
  });
  it('flags a mirror image of an existing family as a duplicate', () => {
    const mirrored = clone(ledger()) as FamilySpec;
    mirrored.familyKey = 'TT-CLE-004';
    for (const v of [mirrored.variants.en, mirrored.variants.hi])
      for (const p of v.pages) for (const b of p.blocks) b.frame = { ...b.frame, col: p.grid.columns - b.frame.col - b.frame.span };
    expect(familySimilarity(ledger(), mirrored)).toBeGreaterThanOrEqual(DUPLICATE_THRESHOLD);
  });
  it('does not flag a structurally different composition', () => {
    // Same page furniture, but the front page is recomposed: 5-column grid, photo-led
    // top half across the full width, text and ads re-zoned below.
    const other = clone(ledger()) as FamilySpec;
    other.familyKey = 'TT-MOD-001';
    for (const v of [other.variants.en, other.variants.hi]) {
      for (const p of v.pages) {
        p.grid.columns = 5;
        p.blocks = [
          { ...p.blocks.find((b) => b.type === 'MASTHEAD' || b.type === 'FOLIO')!, frame: { col: 0, span: 5, row: 0, rowSpan: 3 } },
          { id: 'hero', type: 'IMAGE', frame: { col: 0, span: 5, row: 3, rowSpan: 20 }, layer: 'base', isProtected: false, props: {} },
          { id: 'hed', type: 'HEADLINE', frame: { col: 0, span: 3, row: 23, rowSpan: 5 }, layer: 'base', isProtected: false, props: {} },
          { id: 'txt', type: 'TEXT_FLOW', frame: { col: 3, span: 2, row: 23, rowSpan: 17 }, layer: 'base', isProtected: false, props: {} },
          { id: 'ad', type: 'AD_ZONE', frame: { col: 0, span: 3, row: 28, rowSpan: 20 }, layer: 'base', isProtected: true, props: { label: 'AD' } },
        ];
      }
    }
    expect(familySimilarity(ledger(), other)).toBeLessThan(DUPLICATE_THRESHOLD);
  });
});

describe('library audit', () => {
  const report = auditLibrary([...TEMPLATE_LIBRARY]);
  it('has 100 valid families meeting every category quota', () => {
    expect(report.totalFamilies).toBe(100);
    expect(report.validFamilies).toBe(100);
    expect(report.quotaMet).toBe(true);
    for (const c of Object.values(report.byCategory)) expect(c.have).toBe(c.required);
  });
  it('contains no structural near-duplicates (mirror images included)', () => {
    expect(report.duplicates).toEqual([]);
    expect(report.complete).toBe(true);
  });
  it('builds deterministically from its definitions', () => {
    const def = LIBRARY_DEFS[17]!;
    expect(JSON.stringify(buildFamily(def))).toBe(JSON.stringify(buildFamily({ ...def })));
  });
  it('keys, names and both language variants are unique and complete', () => {
    expect(new Set(TEMPLATE_LIBRARY.map((f) => f.familyKey)).size).toBe(100);
    expect(new Set(TEMPLATE_LIBRARY.map((f) => f.name)).size).toBe(100);
    for (const f of TEMPLATE_LIBRARY) {
      const r = validateFamily(f);
      expect(r.issues.filter((i) => i.level === 'warning')).toEqual([]);
      expect(r.spec!.variants.hi.pages.flatMap((p) => p.blocks).length).toBe(r.spec!.variants.en.pages.flatMap((p) => p.blocks).length);
    }
  });
  it('text frames never have more text columns than the grid columns they span (4-column house grid)', () => {
    for (const f of [...OFFICIAL_DESIGNS, ...TEMPLATE_LIBRARY])
      for (const l of ['en', 'hi'] as const)
        for (const p of f.variants[l].pages) {
          expect(p.grid.columns).toBe(4);
          for (const b of p.blocks) if (b.type === 'TEXT_FLOW') expect(Number(b.props?.['columns'] ?? 1)).toBeLessThanOrEqual(b.frame.span);
        }
  });
  it('text frames are set at the house size (9.5 pt; 11.5 pt English, 12.5 pt Hindi)', () => {
    for (const f of [...OFFICIAL_DESIGNS, ...TEMPLATE_LIBRARY])
      for (const l of ['en', 'hi'] as const) {
        const t = f.variants[l].typography['bodyText']!;
        expect([t.fontSizePt, t.leadingPt]).toEqual(l === 'en' ? [9.5, 11.5] : [9.5, 12.5]);
      }
  });
  it('Hindi variants give headlines more room than English', () => {
    const f = validateFamily(TEMPLATE_LIBRARY[42]!).spec!;
    const h = (l: 'en' | 'hi') => f.variants[l].pages[0]!.blocks.filter((b) => b.type === 'HEADLINE').reduce((n, b) => n + b.frame.rowSpan, 0);
    expect(h('hi')).toBeGreaterThan(h('en'));
  });
});
