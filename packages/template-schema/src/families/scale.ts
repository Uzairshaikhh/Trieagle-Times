import type { TextStyle } from '../schema.js';

/**
 * The library's designs were drawn for a 280 × 430 mm page. They are laid out on the same grid
 * (columns × rows) at the house trim — 10 × 15 in (254 × 381 mm) — so every module shrinks in
 * proportion. Display type (headlines, decks: above 12 pt) shrinks by the same factor, so a
 * headline keeps its number of lines in its smaller box; reading text, captions, kickers and
 * labels keep their size.
 */
export const DRAWN_FOR = { trimWidthMm: 280, trimHeightMm: 430 } as const;
export const HOUSE_TRIM = { trimWidthMm: 254, trimHeightMm: 381, bleedMm: 3 } as const;
export const DISPLAY_SCALE = Math.min(HOUSE_TRIM.trimWidthMm / DRAWN_FOR.trimWidthMm, HOUSE_TRIM.trimHeightMm / DRAWN_FOR.trimHeightMm);

const half = (n: number) => Math.round(n * 2) / 2;

export function scaleDisplay<T extends Record<string, TextStyle>>(typography: T, k = DISPLAY_SCALE): T {
  if (k === 1) return typography;
  const out: Record<string, TextStyle> = {};
  for (const [key, s] of Object.entries(typography)) {
    out[key] =
      s.fontSizePt > 12
        ? { ...s, fontSizePt: half(s.fontSizePt * k), leadingPt: half(s.leadingPt * k), ...(s.fit ? { fit: { ...s.fit, minSizePt: half(s.fit.minSizePt * k), maxSizePt: half(s.fit.maxSizePt * k) } } : {}) }
        : s;
  }
  return out as T;
}

/** Every page of every library design is laid out in this many columns (the publisher's choice). */
export const HOUSE_COLUMNS = 4;
