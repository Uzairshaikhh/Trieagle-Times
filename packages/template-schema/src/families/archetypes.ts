/**
 * Page archetypes for the template library. Each archetype is a newspaper layout idea
 * (lead with rail, centred lead, banner photograph, magazine cover…) whose proportions
 * come from a seeded random source, so one archetype yields many distinct, valid pages.
 */
import type { TemplateCategory } from '../schema.js';
import { cols, leaf, rows, type Node, type PageRecipe } from './grammar.js';

export type Rng = () => number;
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (r: Rng, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
const chance = (r: Rng, p: number) => r() < p;

/** Splits `total` into integer parts proportional to `weights`, each ≥ `min`. */
export function splitInt(total: number, weights: number[], min = 1): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => Math.max(min, Math.floor((w / sum) * total)));
  let diff = total - raw.reduce((a, b) => a + b, 0);
  for (let i = 0; diff !== 0; i = (i + 1) % raw.length) {
    if (diff > 0) {
      raw[i]!++;
      diff--;
    } else if (raw[i]! > min) {
      raw[i]!--;
      diff++;
    }
  }
  return raw;
}

export interface Shape {
  columns: number;
  rows: number;
  gutterMm: number;
  rowH: number; // mm per row (approx, for proportions)
}

/** A vertical stack of secondary modules to fill a column region of `w` × `h`. */
function stack(r: Rng, w: number, h: number, flavour: TemplateCategory, opts: { allowAd?: boolean; allowIndex?: boolean } = {}): Node {
  const kinds: Node[] = [];
  const sizes: number[] = [];
  let left = h;
  const minStory = 9;
  while (left > 0) {
    if (left < minStory + 2) {
      // Close the stack with something that fits a small space.
      if (left >= 6 && opts.allowAd && chance(r, 0.5)) kinds.push(leaf('ad'));
      else if (left >= 5) kinds.push(leaf('briefs', { priority: 7 }));
      else if (left >= 3) kinds.push(leaf(opts.allowIndex !== false ? 'index' : 'quote'));
      else {
        sizes[sizes.length - 1]! += left;
        break;
      }
      sizes.push(left);
      break;
    }
    const roll = r();
    let k: Node;
    let s: number;
    if (opts.allowIndex !== false && roll < 0.14 && left >= 8) {
      k = flavour === 'BUSINESS_FINANCIAL' || flavour === 'SPORTS' ? leaf('data', flavour === 'SPORTS' ? { title: 'SCOREBOARD', titleHi: 'स्कोरबोर्ड' } : {}) : leaf('index');
      s = int(r, 6, 9);
    } else if (roll < 0.42 && left >= 16) {
      k = leaf('storyImg', { priority: int(r, 2, 5) });
      s = int(r, 14, Math.min(22, left));
    } else if (roll < 0.55 && w >= 2 && left >= 10) {
      k = leaf('quote');
      s = int(r, 4, 6);
    } else {
      k = leaf('story', { priority: int(r, 2, 6), deck: w >= 2 && chance(r, 0.35) });
      s = int(r, minStory, Math.min(18, left));
    }
    if (left - s > 0 && left - s < 3) s = left;
    kinds.push(k);
    sizes.push(s);
    left -= s;
  }
  if (kinds.length === 1) return kinds[0]!;
  return rows(...kinds.map((k, i) => [sizes[i]!, k] as [number, Node]));
}

/** A horizontal band of `n` stories across `w` columns. */
function band(r: Rng, w: number, h: number, flavour: TemplateCategory, withImages: boolean): Node {
  const n = Math.max(1, Math.min(w, int(r, 2, Math.min(4, w))));
  const widths = splitInt(w, Array.from({ length: n }, () => 0.7 + r() * 0.6));
  return cols(...widths.map((cw, i) => [cw, withImages && (i % 2 === 0 || chance(r, 0.4)) && h >= 16 ? leaf('storyImg', { priority: 3 + i }) : leaf('story', { priority: 3 + i, deck: chance(r, 0.25) && cw >= 2 })] as [number, Node]));
}

function adBottom(r: Rng, s: Shape): { h: number; node: Node } | null {
  const h = Math.round((int(r, 30, 70) / s.rowH));
  if (h < 4) return null;
  if (chance(r, 0.5)) return { h, node: leaf('ad', { placement: 'bottom-strip' }) };
  const aw = int(r, Math.ceil(s.columns / 3), Math.ceil(s.columns * 0.6));
  const left = chance(r, 0.5);
  const ad = leaf('ad', { placement: 'bottom-partial' });
  const rest = leaf('briefs', { priority: 8 });
  return { h: Math.max(h, 7), node: left ? cols([aw, ad], [s.columns - aw, rest]) : cols([s.columns - aw, rest], [aw, ad]) };
}

/* ── Front page ───────────────────────────────────────────────── */
export function frontPage(r: Rng, s: Shape, flavour: TemplateCategory): PageRecipe {
  const C = s.columns;
  const mast = Math.max(4, Math.round(int(r, 38, 64) / s.rowH));
  const parts: [number, Node][] = [[mast, leaf('masthead', { composition: pick(r, ['centred-with-ears', 'left-flag', 'centred-plain', 'compact-band']), rule: pick(r, ['double-hairline-below', 'heavy-rule-below', 'hairline-below']) })]];
  const breaking = flavour === 'EVENING' || chance(r, 0.45);
  if (breaking) parts.push([1, leaf('breaking')]);
  const promo = flavour !== 'MINIMAL' && chance(r, 0.35);
  if (promo) parts.push([int(r, 3, 4), leaf('promo')]);
  const ad = flavour === 'MINIMAL' && chance(r, 0.5) ? null : adBottom(r, s);
  const used = parts.reduce((a, [n]) => a + n, 0) + (ad?.h ?? 0);
  const H = s.rows - used;
  const arche = flavour === 'WEEKEND_SPECIAL' ? pick(r, ['overlay', 'overlay', 'banner', 'side']) : flavour === 'SPORTS' ? pick(r, ['banner', 'side', 'overlay', 'rail']) : flavour === 'MINIMAL' ? pick(r, ['stacked', 'side', 'rail']) : flavour === 'POLITICAL_NATIONAL' ? pick(r, ['twin', 'centre', 'rail']) : pick(r, ['rail', 'centre', 'banner', 'twin', 'side', 'stacked', 'briefsLeft', 'overlay']);
  let body: Node;
  let note = '';
  const lowH = Math.round(H * (0.28 + r() * 0.12));
  const topH = H - lowH;
  const bold = flavour === 'BOLD_HEADLINE';
  switch (arche) {
    case 'rail': {
      note = 'lead with a stacked news rail';
      const lw = Math.max(3, Math.min(C - 1, Math.round(C * (0.55 + r() * 0.15))));
      const lead = leaf('lead', { imgRows: Math.round(topH * (bold ? 0.35 : 0.45)), deck: chance(r, 0.5), dropCap: chance(r, 0.4), imageFirst: chance(r, 0.3) });
      const right = chance(r, 0.6);
      const top = right ? cols([lw, lead], [C - lw, stack(r, C - lw, topH, flavour)]) : cols([C - lw, stack(r, C - lw, topH, flavour)], [lw, lead]);
      body = rows([topH, top], [lowH, band(r, C, lowH, flavour, chance(r, 0.5))]);
      break;
    }
    case 'centre': {
      note = 'centred lead between two rails';
      const side = Math.max(1, Math.floor((C - 2) / 2));
      const lw = C - 2 * side;
      body = rows([topH, cols([side, stack(r, side, topH, flavour)], [lw, leaf('lead', { imgRows: Math.round(topH * 0.45), deck: true })], [side, stack(r, side, topH, flavour)])], [lowH, band(r, C, lowH, flavour, false)]);
      break;
    }
    case 'banner': {
      note = 'full-width banner photograph over the lead';
      const ph = Math.round(H * (0.32 + r() * 0.1));
      const rest = H - ph;
      const lw = Math.max(2, Math.round(C * 0.5));
      body = rows([ph, leaf('photo', { priority: 1, head: false })], [rest, cols([lw, leaf('story', { priority: 1, deck: true })], [C - lw, stack(r, C - lw, rest, flavour)])]);
      break;
    }
    case 'twin': {
      note = 'twin leads side by side';
      const a = Math.ceil(C / 2);
      body = rows([topH, cols([a, leaf('lead', { imgRows: Math.round(topH * 0.4), priority: 1 })], [C - a, leaf('lead', { imgRows: Math.round(topH * 0.3), priority: 2, imageFirst: true })])], [lowH, band(r, C, lowH, flavour, true)]);
      break;
    }
    case 'side': {
      note = 'photo-beside-headline lead';
      const sh = Math.round(H * (0.38 + r() * 0.1));
      body = rows([sh, leaf('leadSide', { imgCols: Math.max(2, Math.round(C * (0.5 + r() * 0.15))), imageRight: chance(r, 0.5) })], [H - sh, band(r, C, H - sh, flavour, true)]);
      break;
    }
    case 'stacked': {
      note = 'stacked lead with photo on top and drop cap';
      const lh = Math.round(H * (0.55 + r() * 0.1));
      body = rows([lh, leaf('lead', { imgRows: Math.round(lh * 0.5), imageFirst: true, deck: true, dropCap: true })], [H - lh, band(r, C, H - lh, flavour, false)]);
      break;
    }
    case 'briefsLeft': {
      note = 'briefs column beside the lead';
      const bw = 1;
      const main = C - bw;
      body = cols([bw, rows([Math.round(H * 0.6), leaf('briefs', { text: 'News in Brief', textHi: 'संक्षिप्त समाचार' })], [H - Math.round(H * 0.6), leaf('index')])], [main, rows([topH, leaf('lead', { imgRows: Math.round(topH * 0.45), deck: true })], [lowH, band(r, main, lowH, flavour, chance(r, 0.5))])]);
      break;
    }
    default: {
      // overlay
      note = 'magazine cover with headline over the photograph';
      const oh = Math.round(H * (0.58 + r() * 0.1));
      body = rows([oh, leaf('leadOverlay', { imgRows: Math.round(oh * 0.68), deck: true })], [H - oh, band(r, C, H - oh, flavour, false)]);
    }
  }
  parts.push([H, body]);
  if (ad) parts.push([ad.h, ad.node]);
  return { role: 'FRONT', note: `${note}${breaking ? ', breaking strip' : ''}${promo ? ', promo skybox' : ''}${ad ? ', bottom advertisement' : ''}`, section: 'Front Page', sectionHi: 'मुख पृष्ठ', columns: C, rows: s.rows, gutterMm: s.gutterMm, tree: rows(...parts) };
}

/* ── Inside pages ─────────────────────────────────────────────── */
const INSIDE = {
  NATIONAL_STATE: { en: 'National & State', hi: 'देश-प्रदेश' },
  CITY_REGIONAL: { en: 'City & Region', hi: 'शहर एवं क्षेत्र' },
} as const;

export function insidePage(r: Rng, s: Shape, flavour: TemplateCategory, role: 'NATIONAL_STATE' | 'CITY_REGIONAL', withCorrections: boolean): PageRecipe {
  const C = s.columns;
  const parts: [number, Node][] = [[1, leaf('folio', { rule: pick(r, ['below-hairline', 'below-heavy']) })]];
  const adH = Math.round(int(r, 60, 140) / s.rowH);
  const H = s.rows - 1 - adH;
  const arche = pick(r, ['leadOpinion', 'threeCol', 'feature', 'grid', 'investigation', 'photoLed']);
  const opW = Math.max(1, Math.round(C / 3));
  const corr = withCorrections ? 5 : 0;
  let body: Node;
  switch (arche) {
    case 'leadOpinion': {
      const mw = C - opW;
      const right = rows(...([[H - corr, leaf('opinion', { text: 'Editorial', textHi: 'संपादकीय' })]] as [number, Node][]).concat(corr ? [[corr, leaf('corrections')]] : []));
      body = cols([mw, rows([Math.round(H * 0.55), leaf('lead', { imgRows: Math.round(H * 0.22) })], [H - Math.round(H * 0.55), band(r, mw, H - Math.round(H * 0.55), flavour, false)])], [opW, right]);
      break;
    }
    case 'threeCol': {
      const ws = splitInt(C, [1, 1, 1]);
      body = cols([ws[0]!, stack(r, ws[0]!, H, flavour)], [ws[1]!, rows([Math.round(H * 0.6), leaf('lead', { imgRows: Math.round(H * 0.25), imageFirst: true })], [H - Math.round(H * 0.6), stack(r, ws[1]!, H - Math.round(H * 0.6), flavour)])], [ws[2]!, corr ? rows([H - corr, stack(r, ws[2]!, H - corr, flavour)], [corr, leaf('corrections')]) : stack(r, ws[2]!, H, flavour)]);
      break;
    }
    case 'feature': {
      const fh = Math.round(H * 0.5);
      const lower = H - fh;
      body = rows([fh, leaf('leadSide', { imgCols: Math.max(2, Math.round(C * 0.6)), imageRight: chance(r, 0.5) })], [lower, corr ? cols([C - opW, band(r, C - opW, lower, flavour, false)], [opW, rows([lower - corr, leaf('briefs')], [corr, leaf('corrections')])]) : band(r, C, lower, flavour, true)]);
      break;
    }
    case 'grid': {
      const h1 = Math.round(H / 2);
      const top = band(r, C, h1, flavour, true);
      const bottom = corr ? cols([C - opW, band(r, C - opW, H - h1, flavour, false)], [opW, rows([H - h1 - corr, leaf('briefs')], [corr, leaf('corrections')])]) : band(r, C, H - h1, flavour, true);
      body = rows([h1, top], [H - h1, bottom]);
      break;
    }
    case 'investigation': {
      const ph = Math.round(H * 0.34);
      const rest = H - ph;
      const qw = Math.max(1, Math.round(C / 3));
      body = rows([1, leaf('label', { text: 'Investigation', textHi: 'अन्वेषण' })], [ph, cols([C - qw, leaf('photo', { priority: 1 })], [qw, rows([Math.round(ph * 0.55), leaf('story', { priority: 1, deck: true })], [ph - Math.round(ph * 0.55), leaf('quote')])])], [rest - 1, corr ? cols([C - opW, leaf('story', { priority: 1 })], [opW, rows([rest - 1 - corr, leaf('briefs')], [corr, leaf('corrections')])]) : leaf('story', { priority: 1 })]);
      break;
    }
    default: {
      // photoLed
      const ph = Math.round(H * 0.4);
      const half = Math.ceil(C / 2);
      body = rows([ph, cols([half, leaf('photo', { priority: 1, head: true })], [C - half, leaf('story', { priority: 1, deck: true })])], [H - ph, corr ? cols([C - opW, band(r, C - opW, H - ph, flavour, false)], [opW, rows([H - ph - corr, leaf('briefs')], [corr, leaf('corrections')])]) : band(r, C, H - ph, flavour, false)]);
    }
  }
  parts.push([H, body]);
  const aw = pick(r, [C, Math.ceil(C / 2), Math.ceil((C * 2) / 3)]);
  parts.push([adH, aw === C ? leaf('ad', { placement: 'inside-strip' }) : chance(r, 0.5) ? cols([aw, leaf('ad', { placement: 'inside-partial' })], [C - aw, leaf('briefs', { text: 'Around the Region', textHi: 'आसपास' })]) : cols([C - aw, leaf('briefs', { text: 'Around the Region', textHi: 'आसपास' })], [aw, leaf('ad', { placement: 'inside-partial' })])]);
  return { role, note: arche, section: INSIDE[role].en, sectionHi: INSIDE[role].hi, columns: C, rows: s.rows, gutterMm: s.gutterMm, tree: rows(...parts) };
}

/* ── Back page ────────────────────────────────────────────────── */
export function backPage(r: Rng, s: Shape, flavour: TemplateCategory): PageRecipe {
  const C = s.columns;
  const imprint = 2;
  const classH = chance(r, 0.6) ? Math.round(int(r, 50, 90) / s.rowH) : 0;
  const H = s.rows - 1 - imprint - classH;
  const sw = Math.max(2, Math.round(C * (0.55 + r() * 0.15)));
  const sportsLead = flavour === 'SPORTS' ? leaf('leadOverlay', { imgRows: Math.round(H * 0.45), priority: 1 }) : leaf('lead', { imgRows: Math.round(H * 0.38), imageFirst: chance(r, 0.6), priority: 1 });
  const rail = rows([1, leaf('label', { text: 'Business', textHi: 'व्यापार' })], [8, leaf('data')], [H - 9, stack(r, C - sw, H - 9, flavour, { allowAd: true })]);
  const left = rows([1, leaf('label', { text: 'Sport', textHi: 'खेल' })], [H - 1, sportsLead]);
  const top = chance(r, 0.5) ? cols([sw, left], [C - sw, rail]) : cols([C - sw, rail], [sw, left]);
  const parts: [number, Node][] = [[1, leaf('folio')], [H, top]];
  if (classH) {
    const cw = int(r, Math.ceil(C / 3), Math.ceil(C / 2));
    parts.push([classH, chance(r, 0.5) ? cols([cw, leaf('classifieds')], [C - cw, leaf('ad', { placement: 'back-bottom' })]) : cols([C - cw, leaf('ad', { placement: 'back-bottom' })], [cw, leaf('classifieds')])]);
  }
  parts.push([imprint, leaf('imprint')]);
  return { role: 'BACK', section: 'Sport • Business • Technology', sectionHi: 'खेल • व्यापार • तकनीक', columns: C, rows: s.rows, gutterMm: s.gutterMm, tree: rows(...parts) };
}
