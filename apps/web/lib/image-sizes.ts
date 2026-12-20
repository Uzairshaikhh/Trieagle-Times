/**
 * Phones with very sharp screens (about 3× pixels) would otherwise fetch photos at 3× their width;
 * at 2× a photo looks the same on a phone and is about half the download. This adds a phone rule in
 * front of a `sizes` value whose last part is "N vw", asking for two thirds of that width there.
 */
export function phoneSizes(sizes: string | undefined): string | undefined {
  if (!sizes) return sizes;
  const m = /(?:^|,\s*)(\d+(?:\.\d+)?)vw\s*$/.exec(sizes);
  if (!m) return sizes;
  return `(max-width:639px) and (min-resolution:2.5dppx) ${Math.round(Number(m[1]) * 0.67)}vw, ${sizes}`;
}
