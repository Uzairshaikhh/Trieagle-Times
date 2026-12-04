import type { BlockType, FamilySpec, PageSpec, VariantSpec } from './schema.js';

/**
 * Structural fingerprinting and similarity, used to enforce that the 100 families are
 * genuinely different designs — not recolours, font swaps or reordered copies.
 *
 * Colour, fonts and text are deliberately ignored. Each page is rasterised onto a
 * resolution-independent occupancy grid by block CLASS, and families are compared
 * with a class-aware intersection-over-union averaged over their pages.
 */
type BlockClass = 'head' | 'text' | 'image' | 'ad' | 'furniture';

const CLASS_OF: Record<BlockType, BlockClass> = {
  MASTHEAD: 'furniture',
  FOLIO: 'furniture',
  IMPRINT: 'furniture',
  SECTION_LABEL: 'furniture',
  RULE: 'furniture',
  BOX: 'furniture',
  INDEX_BOX: 'text',
  HEADLINE: 'head',
  SUBHEADLINE: 'head',
  KICKER: 'head',
  BREAKING_STRIP: 'head',
  PULL_QUOTE: 'head',
  BYLINE: 'text',
  TEXT_FLOW: 'text',
  CORRECTIONS: 'text',
  CLASSIFIEDS: 'ad',
  IMAGE: 'image',
  CAPTION: 'text',
  AD_ZONE: 'ad',
};

const RES_X = 48;
const RES_Y = 64;

const RASTER_CACHE = new WeakMap<PageSpec, (BlockClass | null)[]>();
function rasterise(page: PageSpec): (BlockClass | null)[] {
  const hit = RASTER_CACHE.get(page);
  if (hit) return hit;
  const cells: (BlockClass | null)[] = new Array(RES_X * RES_Y).fill(null);
  for (const b of page.blocks) {
    if (b.layer === 'overlay') continue;
    const x0 = Math.floor((b.frame.col / page.grid.columns) * RES_X);
    const x1 = Math.ceil(((b.frame.col + b.frame.span) / page.grid.columns) * RES_X);
    const y0 = Math.floor((b.frame.row / page.grid.rows) * RES_Y);
    const y1 = Math.ceil(((b.frame.row + b.frame.rowSpan) / page.grid.rows) * RES_Y);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cells[y * RES_X + x] = CLASS_OF[b.type];
  }
  RASTER_CACHE.set(page, cells);
  return cells;
}

/** 0 = nothing in common, 1 = structurally identical. */
export function pageSimilarity(a: PageSpec, b: PageSpec): number {
  const ra = rasterise(a);
  const rb = rasterise(b);
  let inter = 0;
  let union = 0;
  for (let i = 0; i < ra.length; i++) {
    if (ra[i] === null && rb[i] === null) continue;
    union++;
    if (ra[i] === rb[i]) inter++;
  }
  const occupancy = union === 0 ? 1 : inter / union;
  // Column structure is a strong part of a newspaper's identity.
  const columnPenalty = a.grid.columns === b.grid.columns ? 1 : 0.85;
  return occupancy * columnPenalty;
}

export function variantSimilarity(a: VariantSpec, b: VariantSpec): number {
  const n = Math.min(a.pages.length, b.pages.length);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += pageSimilarity(a.pages[i]!, b.pages[i]!);
  return sum / n;
}

/** Families at or above this similarity are treated as duplicates and rejected. */
export const DUPLICATE_THRESHOLD = 0.82;

/** Horizontal mirror of a variant's geometry. */
export function mirrorVariant(v: VariantSpec): VariantSpec {
  return {
    ...v,
    pages: v.pages.map((p) => ({
      ...p,
      blocks: p.blocks.map((b) => ({ ...b, frame: { ...b.frame, col: p.grid.columns - b.frame.col - b.frame.span } })),
    })),
  };
}

/**
 * Highest structural similarity between two families across both languages, also
 * comparing against the mirror image — flipping an existing design left-to-right does
 * not make it a new family.
 */
export function familySimilarity(a: FamilySpec, b: FamilySpec): number {
  return Math.max(
    ...(['en', 'hi'] as const).flatMap((l) => [variantSimilarity(a.variants[l], b.variants[l]), variantSimilarity(a.variants[l], mirrorVariant(b.variants[l]))]),
  );
}

/** Stable hash of geometry only — identical layouts produce identical fingerprints. */
export function variantFingerprint(v: VariantSpec): string {
  const canonical = v.pages.map((p) => ({
    role: p.role,
    cols: p.grid.columns,
    rows: p.grid.rows,
    blocks: p.blocks
      .map((b) => [CLASS_OF[b.type], b.frame.col, b.frame.span, b.frame.row, b.frame.rowSpan, b.layer].join(':'))
      .sort(),
  }));
  return portableHash128(JSON.stringify(canonical));
}

/** Isomorphic (browser + Node) 128-bit non-cryptographic hash: four independently seeded 32-bit lanes. */
function portableHash128(input: string): string {
  const lane = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h1 >>> 0).toString(16).padStart(8, '0');
  };
  return [1, 2, 3, 4].map(lane).join('');
}
