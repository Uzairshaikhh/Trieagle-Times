/**
 * Re-lays a page's elements on a new column grid (e.g. 6 → 4 columns). Each column edge an element
 * uses moves to the nearest edge of the new grid, in order, so every element keeps its place and
 * neighbours; edges between grid lines (or outside the type area) move in proportion. When the page
 * has more side-by-side parts than new columns, the parts merged away may only be extra frames of a
 * threaded story (their text runs on in the story's other frames); nothing else is removed.
 */
import type { DPage } from './designer';

type Grid = { columns: number; gutterMm: number; margins: { top: number; right: number; bottom: number; left: number } };
export type RelayoutOp = { op: 'update'; id: string; patch: { xMm: number; widthMm: number; content?: { props: Record<string, unknown> } } } | { op: 'delete'; id: string };

const SNAP = 1.5; // mm: an edge this close to a column line sits on it

export function relayoutColumns(data: DPage, to: Grid): { ops: RelayoutOp[]; merged: string[] } | null {
  const from = data.page.grid as Grid;
  const W = data.page.widthMm;
  const N = from.columns;
  const M = to.columns;
  if (N === M && from.gutterMm === to.gutterMm && from.margins.left === to.margins.left && from.margins.right === to.margins.right) return null;
  const live = (g: Grid) => W - g.margins.left - g.margins.right;
  const P0 = (live(from) + from.gutterMm) / N; // column + gutter, old
  const P1 = (live(to) + to.gutterMm) / M;
  // Fractional old edge index of a left edge (x) and of a right edge (x + w: add the gutter back).
  const leftIdx = (x: number) => (x - from.margins.left) / P0;
  const rightIdx = (r: number) => (r + from.gutterMm - from.margins.left) / P0;
  const near = (f: number) => (Math.abs(f - Math.round(f)) * P0 <= SNAP ? Math.round(f) : null);

  const blocks = data.blocks.map((b) => {
    const l = leftIdx(b.xMm);
    const r = rightIdx(b.xMm + b.widthMm);
    return { b, l, r, li: near(l), ri: near(r) };
  });
  // Grid edges in use (aligned elements inside the type area), plus both ends.
  const edges = [...new Set([0, N, ...blocks.flatMap((x) => [x.li, x.ri]).filter((e): e is number => e !== null && e >= 0 && e <= N)])].sort((a, b) => a - b);
  const inner = edges.slice(1, -1);
  const isFollowOn = (id: string) => data.blocks.some((o) => o.nextBlockId === id);

  let best: { map: Map<number, number>; cost: number; drop: Set<string> } | null = null;
  const choose = (i: number, prev: number, acc: number[]) => {
    if (i === inner.length) {
      const map = new Map<number, number>([[0, 0], [N, M], ...inner.map((e, k) => [e, acc[k]!] as [number, number])]);
      const drop = new Set<string>();
      for (const x of blocks) {
        if (x.li === null || x.ri === null || x.li < 0 || x.ri > N || x.ri <= x.li) continue;
        if (map.get(x.ri)! > map.get(x.li)!) continue;
        if (x.b.type !== 'TEXT_FLOW' || !isFollowOn(x.b.id) || x.b.isLocked || x.b.isProtected) return;
        drop.add(x.b.id);
      }
      const cost = drop.size * 1000 + edges.reduce((s, e) => s + (map.get(e)! - (e * M) / N) ** 2, 0);
      if (!best || cost < best.cost) best = { map, cost, drop };
      return;
    }
    for (let v = prev; v <= M; v++) choose(i + 1, v, [...acc, v]);
  };
  if (inner.length <= 12) choose(0, 0, []);
  const chosen = best as { map: Map<number, number>; drop: Set<string> } | null;
  // Too many edges to search, or no clean mapping: every edge moves in proportion.
  const map = chosen?.map ?? new Map(edges.map((e) => [e, Math.round((e * M) / N)] as [number, number]));
  const drop = chosen?.drop ?? new Set<string>();
  // Any fractional old index → new fractional index (piecewise linear between mapped edges).
  const at = (f: number) => {
    if (f <= 0) return (f * P0) / P1;
    if (f >= N) return M + ((f - N) * P0) / P1;
    let k = 0;
    while (k < edges.length - 2 && edges[k + 1]! < f) k++;
    const a = edges[k]!, b = edges[k + 1]!;
    return map.get(a)! + ((f - a) / (b - a)) * (map.get(b)! - map.get(a)!);
  };
  const ops: RelayoutOp[] = [];
  const merged: string[] = [];
  const r2 = (n: number) => Math.round(n * 100) / 100;
  for (const x of blocks) {
    if (drop.has(x.b.id)) {
      ops.push({ op: 'delete', id: x.b.id });
      merged.push(x.b.name);
      continue;
    }
    const l = x.li !== null && x.li >= 0 && x.li <= N ? map.get(x.li) ?? at(x.l) : at(x.l);
    const r = x.ri !== null && x.ri >= 0 && x.ri <= N ? map.get(x.ri) ?? at(x.r) : at(x.r);
    const xMm = r2(to.margins.left + l * P1);
    const widthMm = r2(Math.max(2, (r - l) * P1 - to.gutterMm));
    // A text frame set in one text column per grid column keeps doing so on the new grid.
    const cols = x.b.type === 'TEXT_FLOW' ? Number(x.b.content?.props?.['columns'] ?? 0) : 0;
    const oldSpan = x.li !== null && x.ri !== null ? x.ri - x.li : Math.round(x.r - x.l);
    const newSpan = Math.max(1, Math.round(r - l));
    const newCols = cols > 1 ? Math.max(1, cols === oldSpan ? newSpan : Math.min(cols, newSpan)) : cols;
    const content = cols > 1 && newCols !== cols ? { props: { ...(x.b.content?.props ?? {}), columns: newCols } } : undefined;
    if (Math.abs(xMm - x.b.xMm) > 0.01 || Math.abs(widthMm - x.b.widthMm) > 0.01 || content) ops.push({ op: 'update', id: x.b.id, patch: { xMm, widthMm, ...(content ? { content } : {}) } });
  }
  return { ops, merged };
}
