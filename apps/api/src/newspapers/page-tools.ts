import { materializePage, type MaterializedPage, type VariantSpec } from '@trieagle/template-schema';

/** An empty page with the design's size, margins and column grid — nothing placed on it. */
export function blankPage(variant: VariantSpec, role: MaterializedPage['role']): MaterializedPage {
  const base = materializePage(variant, variant.pages[Math.min(1, variant.pages.length - 1)]!);
  return { ...base, role, language: null, background: null, sectionLabel: null, blocks: [] };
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
