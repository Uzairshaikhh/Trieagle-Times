import { materializePage, type MaterializedPage, type VariantSpec } from '@trieagle/template-schema';

/** An empty page with the design's size, margins and column grid — nothing placed on it. */
export function blankPage(variant: VariantSpec, role: MaterializedPage['role']): MaterializedPage {
  const base = materializePage(variant, variant.pages[Math.min(1, variant.pages.length - 1)]!);
  return { ...base, role, language: null, background: null, sectionLabel: null, blocks: [] };
}
