import { describe, expect, it } from 'vitest';
import { TT_REF_001_OFFICIAL, familyFromPages, materializePage, validateFamily, variantSpecSchema } from './index.js';

describe('familyFromPages', () => {
  const v = variantSpecSchema.parse(validateFamily(TT_REF_001_OFFICIAL).spec!.variants.en);
  const pages = v.pages.map((p) => {
    const m = materializePage(v, p);
    const byId = new Map(m.blocks.map((b) => [b.id, b.name]));
    return { role: m.role, language: null as 'en' | 'hi' | null, columns: m.grid.columns, gutterMm: m.grid.gutterMm, blocks: m.blocks.map((b) => ({ type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, style: b.style, props: b.content.props, slot: b.content.slot, layer: b.content.layer, next: b.nextBlockId ? byId.get(b.nextBlockId) : null })) };
  });
  pages[2]!.language = 'hi';
  const { family } = familyFromPages({ familyKey: 'TT-CUS-0001', name: 'Saved issue', category: 'CUSTOM', description: 'Saved from an issue for reuse', language: 'en', page: v.page, palette: v.palette, pages });
  const r = validateFamily(family);
  it('round-trips the official design into a valid family', () => expect(r.issues.filter((i) => i.level === 'error')).toEqual([]));
  it('keeps exact positions', () => {
    const lead = r.spec!.variants.en.pages[0]!.blocks.find((b) => b.id === 'lead-image')!;
    const orig = pages[0]!.blocks.find((b) => b.name === 'lead-image')!;
    expect(lead.mm).toEqual({ x: orig.xMm, y: orig.yMm, width: orig.widthMm, height: orig.heightMm });
  });
  it('keeps text threads', () => expect(r.spec!.variants.en.pages[1]!.blocks.filter((b) => b.thread?.id === 'top-text-1').map((b) => b.thread!.order)).toEqual([0, 1, 2]));
  it('keeps a Hindi page in an English design', () => expect(r.spec!.variants.en.pages[2]!.language).toBe('hi'));
  it('derives a Hindi variant with Devanagari faces', () => expect(Object.values(r.spec!.variants.hi.typography).every((s) => /Devanagari/.test(s.fontFamily))).toBe(true));
  it('materialises to the same geometry', () => {
    const v2 = variantSpecSchema.parse(r.spec!.variants.en);
    const a = materializePage(v2, v2.pages[0]!).blocks.map((b) => [b.name, b.xMm, b.yMm, b.widthMm, b.heightMm]).sort();
    const b = materializePage(v, v.pages[0]!).blocks.map((b) => [b.name, b.xMm, b.yMm, b.widthMm, b.heightMm]).sort();
    expect(a).toEqual(b);
  });
});
