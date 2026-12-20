import { materializePage, type MaterializedPage, type VariantSpec } from '@trieagle/template-schema';

/** An empty page with the design's size, margins and column grid — nothing placed on it. */
/** What a blank page keeps: the masthead (front page), page strip, imprint and corrections box. */
export const ESSENTIAL_BLOCKS = new Set(['MASTHEAD', 'FOLIO', 'IMPRINT', 'CORRECTIONS']);

/** An empty page on the design's grid, keeping only its essentials (page strip, and on the front page the masthead). */
export function blankPage(variant: VariantSpec, role: MaterializedPage['role']): MaterializedPage {
  const src = role === 'FRONT' ? 0 : role === 'BACK' ? variant.pages.length - 1 : Math.min(1, variant.pages.length - 1);
  const base = materializePage(variant, { ...variant.pages[src]!, role });
  return { ...base, role, language: null, background: null, sectionLabel: null, blocks: base.blocks.filter((b) => ESSENTIAL_BLOCKS.has(b.type)).map((b) => ({ ...b, nextBlockId: null })) };
}

/**
 * Thread head of a story's text frames: the frame no other frame flows into. When frames were
 * unlinked (e.g. the composer used one frame of two), several qualify: the frame holding the
 * story's text wins, then the start of a chain, then a visible frame — never an empty leftover.
 */
export function threadHead<T extends { id: string; type: string; nextBlockId: string | null; isHidden?: boolean; content?: unknown }>(blocks: T[]): T | null {
  const texts = blocks.filter((b) => b.type === 'TEXT_FLOW');
  const heads = texts.filter((t) => !texts.some((o) => o.nextBlockId === t.id));
  const paras = (b: T) => ((b.content as { paragraphs?: unknown[] } | null)?.paragraphs?.length ?? 0) > 0;
  return heads.find(paras) ?? heads.find((h) => h.nextBlockId) ?? heads.find((h) => !h.isHidden) ?? heads[0] ?? texts[0] ?? null;
}
