import { materializePage, type MaterializedPage, type VariantSpec } from '@trieagle/template-schema';

/** An empty page with the design's size, margins and column grid — nothing placed on it. */
/** What a blank page keeps: the masthead (front page), page strip, imprint and corrections box. */
export const ESSENTIAL_BLOCKS = new Set(['MASTHEAD', 'FOLIO', 'IMPRINT', 'CORRECTIONS']);

/** An empty page on the design's grid, keeping only its essentials (page strip, and on the front page the masthead). */
export function blankPage(variant: VariantSpec, role: MaterializedPage['role']): MaterializedPage {
  const src = role === 'FRONT' ? 0 : role === 'BACK' ? variant.pages.length - 1 : Math.min(1, variant.pages.length - 1);
  const base = materializePage(variant, { ...variant.pages[src]!, role });
  return withBanner({ ...base, role, language: null, background: null, sectionLabel: null, blocks: base.blocks.filter((b) => ESSENTIAL_BLOCKS.has(b.type)).map((b) => ({ ...b, nextBlockId: null })) });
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

/**
 * The publisher's masthead banner (designed by the publisher, 2026-12-24): used on every front page,
 * full width at its natural shape (never stretched), with a thin strip under it for the issue's date,
 * number, pages and price. Served by the admin app (`/brand/masthead-banner-v2.jpg`, 1706 × 568 px; v2 of 31 Dec 2026).
 */
// Banner art: the sharp design of the publisher's file 3.0.png (pixels 430–2330 of 2764; the blurred filler at
// both sides is left out), 1900 × 632 px — drawn at its true shape (~161 × 53.55 mm, centred) in the box.
// Full width (publisher's choice, option 1): 234 mm wide at its true shape → 234 × 632 / 1900 = 77.84 mm tall (≈ 206 dpi);
// a 7 mm navy date bar under it.
export const MASTHEAD_BANNER = { path: '/brand/masthead-banner-v2.jpg', widthPx: 1706, heightPx: 568, boxWidthMm: 234, boxHeightMm: 77.84, stripMm: 7, gapMm: 1.5 } as const;
/** Height of the banner box for a masthead `w` mm wide (53.55 mm at the house width of 234 mm). */
export const bannerHeightMm = (w: number) => Math.round(((w * MASTHEAD_BANNER.boxHeightMm) / MASTHEAD_BANNER.boxWidthMm) * 100) / 100;
/** The publisher's banner (2026-12-24, from 3.0.png) is in place. */
export const MASTHEAD_BANNER_ON = true;

type R = { id: string; type: string; xMm: number; yMm: number; widthMm: number; heightMm: number };

/**
 * Makes room for the banner: the masthead takes the banner's height (width ÷ aspect + strip), and
 * everything below it keeps its arrangement, moved down and set into the remaining height in proportion
 * (stories then refit in their spaces — type is never shrunk). Returns the new rectangles by id, or null
 * when the page has no masthead or it already has the right height.
 */
export function bannerLayout<T extends R>(blocks: T[], page: { heightMm: number; margins: { bottom: number } }): Map<string, { xMm: number; yMm: number; widthMm: number; heightMm: number }> | null {
  if (!MASTHEAD_BANNER_ON) return null;
  const m = blocks.find((b) => b.type === 'MASTHEAD');
  if (!m) return null;
  const want = Math.round((bannerHeightMm(m.widthMm) + MASTHEAD_BANNER.stripMm + MASTHEAD_BANNER.gapMm) * 100) / 100;
  if (Math.abs(want - m.heightMm) < 0.5) return null;
  return moveBelow(blocks, m, want, page.heightMm - page.margins.bottom);
}

/**
 * Elements that keep their exact size when the room under the masthead changes: headlines, labels,
 * captions, bylines, rules, icons and advertisement spaces. Story text frames, photos and other boxes
 * give up (or take) the room instead — text that then does not fit is reported, never printed over.
 */
const FIXED_SIZE = new Set(['HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'CAPTION', 'SECTION_LABEL', 'PULL_QUOTE', 'RULE', 'AD_ZONE', 'FOLIO', 'IMPRINT', 'CORRECTIONS', 'BREAKING_STRIP']);

/**
 * Gives the masthead height `want` and moves everything below it: a vertical map in which the bands
 * covered by fixed-size elements keep their length and the rest stretches or shrinks to absorb the
 * difference (falls back to an even scale when nothing can give room).
 */
function moveBelow<T extends R>(blocks: T[], m: T, want: number, limit: number) {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const oldBottom = m.yMm + m.heightMm;
  const newBottom = m.yMm + want;
  const below = blocks.filter((b) => b.id !== m.id && b.yMm >= oldBottom - 0.5 && b.yMm < limit);
  // Bands (y-intervals, clipped to the type area) that must keep their length.
  const fixed = below
    .filter((b) => FIXED_SIZE.has(b.type) || (b.type === 'BOX' && !(b as unknown as { content?: { props?: { background?: boolean } } }).content?.props?.background))
    .map((b) => [Math.max(oldBottom, b.yMm), Math.min(limit, b.yMm + b.heightMm)] as [number, number])
    .filter(([a, c]) => c > a)
    .sort((p, q) => p[0] - q[0]);
  const bands: [number, number][] = [];
  for (const [a, c] of fixed) {
    const last = bands[bands.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], c);
    else bands.push([a, c]);
  }
  const L = limit - oldBottom;
  const F = bands.reduce((t, [a, c]) => t + (c - a), 0);
  const S = L - F;
  const target = limit - newBottom;
  const k = S > 1 && target - F > 0 ? (target - F) / S : null; // slope outside fixed bands
  const kAll = target / Math.max(1, L);
  /** Where a point `y` (below the old masthead) lands. */
  const at = (y: number) => {
    if (y <= oldBottom) return newBottom - (oldBottom - y);
    if (k === null) return newBottom + (Math.min(y, limit) - oldBottom) * kAll + Math.max(0, y - limit);
    let out = newBottom;
    let cur = oldBottom;
    for (const [a, c] of bands) {
      if (y <= a) break;
      out += (Math.min(y, a) - cur) * k; // free stretch before this band
      out += Math.min(y, c) - a; // the band keeps its length
      cur = c;
      if (y <= c) return out;
    }
    return out + (Math.min(y, limit) - cur) * k + Math.max(0, y - limit);
  };
  const out = new Map<string, { xMm: number; yMm: number; widthMm: number; heightMm: number }>();
  out.set(m.id, { xMm: m.xMm, yMm: m.yMm, widthMm: m.widthMm, heightMm: want });
  for (const b of below) {
    const y = at(b.yMm);
    const keep = FIXED_SIZE.has(b.type);
    const h = keep ? b.heightMm : at(b.yMm + b.heightMm) - y;
    out.set(b.id, { xMm: b.xMm, yMm: r2(y), widthMm: b.widthMm, heightMm: r2(Math.max(2, Math.min(h, limit - y))) });
  }
  return out;
}

/** The same for a page about to be written from a design (new issues, a design applied to page 1). */
export function withBanner(m: MaterializedPage): MaterializedPage {
  const map = bannerLayout(m.blocks.map((b) => ({ ...b, id: b.id })), { heightMm: m.heightMm, margins: m.grid.margins });
  if (!map) return m;
  return { ...m, blocks: m.blocks.map((b) => (map.has(b.id) ? { ...b, ...map.get(b.id)! } : b)) };
}
