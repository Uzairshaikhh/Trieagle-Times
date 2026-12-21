import type { FamilySpecInput } from '../schema.js';

type Variant = FamilySpecInput['variants']['en'];
type Page = Variant['pages'][number];
type Block = Page['blocks'][number];

/**
 * Re-lays a grid-built design page in `target` columns. Each column edge the page uses is moved to
 * the nearest of the target edges, keeping order, so every block keeps its place, neighbours and
 * proportions as closely as the target grid allows. When the page has more side-by-side parts than
 * target columns, one part is merged into its neighbour — only where the blocks that disappear are
 * extra frames of a threaded story (its text then runs on in the story's other frames).
 */
export function pageToColumns(page: Page, target: number): Page {
  const N = page.grid.columns;
  if (N === target) return page;
  const edges = [...new Set(page.blocks.flatMap((b) => [b.frame.col, b.frame.col + b.frame.span]))].sort((a, b) => a - b);
  if (edges[0] !== 0) edges.unshift(0);
  if (edges[edges.length - 1] !== N) edges.push(N);
  let best: { map: Map<number, number>; cost: number; drop: Set<Block> } | null = null;
  const inner = edges.slice(1, -1);
  const choose = (i: number, prev: number, acc: number[]) => {
    if (i === inner.length) {
      const map = new Map<number, number>([[0, 0], [N, target], ...inner.map((e, k) => [e, acc[k]!] as [number, number])]);
      const drop = new Set<Block>();
      for (const b of page.blocks) {
        if (map.get(b.frame.col + b.frame.span)! > map.get(b.frame.col)!) continue;
        if (b.type !== 'TEXT_FLOW' || !b.thread || b.thread.order === 0) return; // only extra story frames may go
        drop.add(b);
      }
      const cost = drop.size * 1000 + edges.reduce((s, e) => s + (map.get(e)! - (e * target) / N) ** 2, 0);
      if (!best || cost < best.cost) best = { map, cost, drop };
      return;
    }
    for (let v = prev; v <= target; v++) choose(i + 1, v, [...acc, v]);
  };
  choose(0, 0, []);
  if (!best) throw new Error(`Page cannot be laid out in ${target} columns`);
  const { map, drop } = best as { map: Map<number, number>; drop: Set<Block> };
  const blocks = page.blocks
    .filter((b) => !drop.has(b))
    .map((b) => {
      const col = map.get(b.frame.col)!;
      const span = map.get(b.frame.col + b.frame.span)! - col;
      // A text frame set in one text column per grid column keeps doing so on the new grid.
      const cols = b.type === 'TEXT_FLOW' ? Number(b.props?.['columns'] ?? 0) : 0;
      const props = cols > 1 ? { ...b.props, columns: Math.max(1, cols === b.frame.span ? span : Math.min(cols, span)) } : b.props;
      return { ...b, props, frame: { ...b.frame, col, span } };
    });
  // Threads keep consecutive order after a frame was merged away.
  const byThread = new Map<string, Block[]>();
  for (const b of blocks) if (b.thread) byThread.set(b.thread.id, [...(byThread.get(b.thread.id) ?? []), b]);
  for (const bs of byThread.values()) bs.sort((a, b) => a.thread!.order - b.thread!.order).forEach((b, i) => (b.thread = { ...b.thread!, order: i }));
  return { ...page, grid: { ...page.grid, columns: target }, blocks };
}

export function familyToColumns(f: FamilySpecInput, target: number): FamilySpecInput {
  const v = (x: Variant): Variant => ({ ...x, pages: x.pages.map((p) => pageToColumns(p, target)) });
  return { ...f, variants: { en: v(f.variants.en), hi: v(f.variants.hi) } };
}
