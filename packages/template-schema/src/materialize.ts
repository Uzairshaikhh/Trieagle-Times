import { PROTECTED_BLOCK_TYPES, type BlockSpec, type PageSpec, type TextStyle, type VariantSpec } from './schema.js';
import { blockRect } from './geometry.js';

/** Isomorphic UUID: Node ≥ 19 and browsers both expose `crypto.randomUUID`. */
const randomUUID = () => (globalThis as unknown as { crypto: { randomUUID(): string } }).crypto.randomUUID();

export interface MaterializedBlock {
  id: string;
  type: BlockSpec['type'];
  name: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  zIndex: number;
  isProtected: boolean;
  protectedReason: string | null;
  style: { key: string | null; text: TextStyle | null };
  content: { props: Record<string, unknown>; slot: BlockSpec['slot'] | null; thread: BlockSpec['thread'] | null; layer: 'base' | 'overlay' };
  nextBlockId: string | null;
}

export interface MaterializedPage {
  role: PageSpec['role'];
  /** Set only when the page's language differs from the variant's. */
  language: 'en' | 'hi' | null;
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  grid: { columns: number; gutterMm: number; rows: number; rowGutterMm: number; margins: VariantSpec['page']['margins'] };
  background: string | null;
  sectionLabel: string | null;
  blocks: MaterializedBlock[];
}

const REASON: Partial<Record<BlockSpec['type'], string>> = {
  MASTHEAD: 'Masthead carries the registered title and publisher particulars.',
  IMPRINT: 'Imprint line required by law (printer, publisher, place of printing).',
  CORRECTIONS: 'Corrections & clarifications column.',
  AD_ZONE: 'Advertisement zone: must stay identifiable as advertising.',
  CLASSIFIEDS: 'Classified advertisements.',
};
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Turns one template page into concrete blocks in millimetres (trim coordinates).
 * The resolved text style is copied onto each block, so later template edits never
 * change an issue that was already built from an earlier version.
 */
export function materializePage(variant: VariantSpec, page: PageSpec): MaterializedPage {
  const ids = new Map(page.blocks.map((b) => [b.id, randomUUID()]));
  const blocks: MaterializedBlock[] = page.blocks.map((b) => {
    const r = blockRect(variant, page, b);
    const isProtected = b.isProtected || PROTECTED_BLOCK_TYPES.includes(b.type);
    return {
      id: ids.get(b.id)!,
      type: b.type,
      name: b.id,
      xMm: round(r.x),
      yMm: round(r.y),
      widthMm: round(r.width),
      heightMm: round(r.height),
      zIndex: b.layer === 'overlay' ? 10 : 0,
      isProtected,
      protectedReason: isProtected ? (REASON[b.type] ?? 'Protected by the template.') : null,
      style: { key: b.style ?? null, text: b.style ? (variant.typography[b.style] ?? null) : null },
      content: { props: b.props ?? {}, slot: b.slot ?? null, thread: b.thread ?? null, layer: b.layer ?? 'base' },
      nextBlockId: null,
    };
  });
  // Link text threads in order.
  const threads = new Map<string, BlockSpec[]>();
  for (const b of page.blocks) if (b.thread) threads.set(b.thread.id, [...(threads.get(b.thread.id) ?? []), b]);
  for (const list of threads.values()) {
    list.sort((a, b) => a.thread!.order - b.thread!.order);
    for (let i = 0; i + 1 < list.length; i++) blocks.find((x) => x.name === list[i]!.id)!.nextBlockId = ids.get(list[i + 1]!.id)!;
  }
  return {
    role: page.role,
    language: page.language && page.language !== variant.language ? page.language : null,
    widthMm: variant.page.trimWidthMm,
    heightMm: variant.page.trimHeightMm,
    bleedMm: variant.page.bleedMm,
    grid: { columns: page.grid.columns, gutterMm: page.grid.gutterMm, rows: page.grid.rows, rowGutterMm: page.grid.rowGutterMm ?? 0, margins: variant.page.margins },
    background: page.background ?? null,
    sectionLabel: page.sectionLabel ?? null,
    blocks,
  };
}
