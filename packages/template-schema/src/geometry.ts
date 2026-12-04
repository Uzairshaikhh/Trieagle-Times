import type { BlockSpec, GridFrame, PageSpec, VariantSpec } from './schema.js';

export interface RectMm {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Safe (live) area in trim coordinates (origin = top-left of trim box). */
export function safeArea(variant: VariantSpec): RectMm {
  const { trimWidthMm, trimHeightMm, margins } = variant.page;
  return {
    x: margins.left,
    y: margins.top,
    width: trimWidthMm - margins.left - margins.right,
    height: trimHeightMm - margins.top - margins.bottom,
  };
}

export function columnWidthMm(variant: VariantSpec, page: PageSpec): number {
  const { columns, gutterMm } = page.grid;
  return (safeArea(variant).width - gutterMm * (columns - 1)) / columns;
}

export function rowHeightMm(variant: VariantSpec, page: PageSpec): number {
  const { rows, rowGutterMm } = page.grid;
  return (safeArea(variant).height - rowGutterMm * (rows - 1)) / rows;
}

/** Converts a grid frame into millimetres in trim coordinates. */
export function resolveFrame(variant: VariantSpec, page: PageSpec, f: GridFrame): RectMm {
  const area = safeArea(variant);
  const cw = columnWidthMm(variant, page);
  const rh = rowHeightMm(variant, page);
  const { gutterMm, rowGutterMm } = page.grid;
  return {
    x: area.x + f.col * (cw + gutterMm),
    y: area.y + f.row * (rh + rowGutterMm),
    width: f.span * cw + (f.span - 1) * gutterMm,
    height: f.rowSpan * rh + (f.rowSpan - 1) * rowGutterMm,
  };
}

export function framesOverlap(a: GridFrame, b: GridFrame): boolean {
  return a.col < b.col + b.span && b.col < a.col + a.span && a.row < b.row + b.rowSpan && b.row < a.row + a.rowSpan;
}

/** A block's rectangle in trim millimetres: its exact `mm` frame if it has one, else the grid frame. */
export function blockRect(variant: VariantSpec, page: PageSpec, b: Pick<BlockSpec, 'frame' | 'mm'>): RectMm {
  return b.mm ? { ...b.mm } : resolveFrame(variant, page, b.frame);
}

export function rectsOverlap(a: RectMm, b: RectMm, toleranceMm = 0.3): boolean {
  return a.x + toleranceMm < b.x + b.width && b.x + toleranceMm < a.x + a.width && a.y + toleranceMm < b.y + b.height && b.y + toleranceMm < a.y + a.height;
}
