/**
 * Builds a template family from concrete pages in millimetres — an issue saved as a
 * reusable design, or a layout reconstructed from an uploaded reference. Blocks keep their
 * exact positions (`mm` frames) and also get an approximate grid frame for structure
 * checks. The other language's variant is derived with that script's own faces (never a
 * Latin face for Devanagari) and Devanagari-safe leading.
 */
import { DEVANAGARI_FONTS, LATIN_FONTS, PAGE_ROLES, TEMPLATE_SCHEMA_VERSION, type BlockSpec, type FamilySpecInput, type TemplateCategory, type TextStyle } from './schema.js';

export interface SourceBlock {
  type: BlockSpec['type'];
  name: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  zIndex?: number;
  isProtected?: boolean;
  /** Resolved style; `key` is the style's name in the source design. */
  style?: { key: string | null; text: TextStyle | null } | null;
  props?: Record<string, unknown>;
  slot?: BlockSpec['slot'] | null;
  layer?: 'base' | 'overlay';
  /** Name of the block this text frame continues into. */
  next?: string | null;
}
export interface SourcePage {
  role?: (typeof PAGE_ROLES)[number];
  language?: 'en' | 'hi' | null;
  columns: number;
  gutterMm: number;
  background?: string | null;
  blocks: SourceBlock[];
}
export interface FamilyFromPagesInput {
  familyKey: string;
  name: string;
  category: TemplateCategory;
  description: string;
  language: 'en' | 'hi';
  page: { trimWidthMm: number; trimHeightMm: number; bleedMm: number; margins: { top: number; right: number; bottom: number; left: number } };
  palette: Record<string, string>;
  pages: SourcePage[];
  styleTags?: string[];
}

const ROWS = 96;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'block';
const isDeva = (f: string) => (DEVANAGARI_FONTS as readonly string[]).includes(f);
const SERIF = /Serif|Merriweather|Playfair|Tinos|Tiro/;

const DEFAULT_STYLE: TextStyle = { fontFamily: 'Source Serif 4', fontWeight: 400, italic: false, fontSizePt: 10, leadingPt: 12.5, trackingEm: 0, align: 'left', transform: 'none', color: '#171717', paragraphSpacePt: 0, firstLineIndentEm: 0, dropCapLines: 0 };

/** The same style for the other script: matching face class, Devanagari-safe leading, no caps/tracking in Hindi. */
export function styleForScript(s: TextStyle, to: 'en' | 'hi', name: string): TextStyle {
  const serif = SERIF.test(s.fontFamily);
  if (to === 'hi') {
    const family = isDeva(s.fontFamily) ? s.fontFamily : serif ? 'Noto Serif Devanagari' : 'Noto Sans Devanagari';
    const size = isDeva(s.fontFamily) ? s.fontSizePt : Math.round(s.fontSizePt * 0.95 * 10) / 10;
    const minRatio = name.startsWith('body') ? 1.38 : 1.22;
    const fit = s.fit ? { minSizePt: Math.max(5, Math.round(s.fit.minSizePt * 0.95)), maxSizePt: Math.max(Math.round(s.fit.maxSizePt * 0.95), Math.round(s.fit.minSizePt * 0.95)) } : undefined;
    return { ...s, fontFamily: family, fontWeight: Math.max(400, Math.min(900, s.fontWeight)), fontSizePt: size, leadingPt: Math.max(s.leadingPt, Math.ceil(size * minRatio * 10) / 10), trackingEm: 0, transform: 'none', ...(fit ? { fit } : {}) };
  }
  const family = !isDeva(s.fontFamily) ? s.fontFamily : serif ? 'Source Serif 4' : 'Arimo';
  return { ...s, fontFamily: family };
}

function gridFrame(r: { x: number; y: number; w: number; h: number }, page: FamilyFromPagesInput['page'], columns: number, gutter: number) {
  const liveW = page.trimWidthMm - page.margins.left - page.margins.right;
  const liveH = page.trimHeightMm - page.margins.top - page.margins.bottom;
  const colPitch = (liveW + gutter) / columns;
  const rowH = liveH / ROWS;
  const col = Math.min(columns - 1, Math.max(0, Math.round((r.x - page.margins.left) / colPitch)));
  const span = Math.min(columns - col, Math.max(1, Math.round((r.w + gutter) / colPitch)));
  const row = Math.min(ROWS - 1, Math.max(0, Math.round((r.y - page.margins.top) / rowH)));
  const rowSpan = Math.min(ROWS - row, Math.max(1, Math.round(r.h / rowH)));
  return { col, span, row, rowSpan };
}

export function familyFromPages(input: FamilyFromPagesInput): { family: FamilySpecInput; notes: string[] } {
  const notes: string[] = [];
  const typography: Record<string, TextStyle> = {};
  const styleKey = (st: SourceBlock['style'], fallback: string): string | undefined => {
    if (!st?.text) return undefined;
    let key = slug(st.key ?? fallback).replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
    if (!/^[a-zA-Z]/.test(key)) key = `s${key}`;
    const same = (a: TextStyle, b: TextStyle) => JSON.stringify(a) === JSON.stringify(b);
    let k = key;
    for (let i = 2; typography[k] && !same(typography[k]!, st.text); i++) k = `${key}${i}`;
    typography[k] = { ...DEFAULT_STYLE, ...st.text };
    return k;
  };
  const roles = input.pages.map((p, i) => p.role ?? (i === 0 ? 'FRONT' : i === input.pages.length - 1 && input.pages.length >= 4 ? 'BACK' : (['NATIONAL_STATE', 'CITY_REGIONAL'] as const)[Math.min(i - 1, 1)] ?? 'INSIDE'));
  const pages = input.pages.map((p, pi) => {
    const ids = new Map<string, string>();
    const used = new Set<string>();
    for (const b of p.blocks) {
      let id = slug(b.name);
      for (let i = 2; used.has(id); i++) id = `${slug(b.name)}-${i}`;
      used.add(id);
      ids.set(b.name, id);
    }
    // Threads from `next` links.
    const thread = new Map<string, { id: string; order: number }>();
    const heads = p.blocks.filter((b) => b.type === 'TEXT_FLOW' && !p.blocks.some((o) => o.next === b.name));
    for (const h of heads) {
      if (!h.next) continue;
      let order = 0;
      for (let cur: SourceBlock | undefined = h, guard = 0; cur && guard < 50; cur = p.blocks.find((x) => x.name === cur!.next), guard++) thread.set(cur.name, { id: ids.get(h.name)!, order: order++ });
    }
    const sorted = [...p.blocks].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const blocks = sorted.map((b) => {
      const r = { x: b.xMm, y: b.yMm, w: b.widthMm, h: b.heightMm };
      let layer = b.layer ?? 'base';
      // Base blocks may not overlap in a template; anything drawn on top becomes an overlay.
      if (layer === 'base' && placed.some((o) => r.x + 0.3 < o.x + o.w && o.x + 0.3 < r.x + r.w && r.y + 0.3 < o.y + o.h && o.y + 0.3 < r.y + r.h)) {
        layer = 'overlay';
        notes.push(`Page ${pi + 1}: “${b.name}” overlaps another block and was kept as an overlay.`);
      }
      if (layer === 'base') placed.push(r);
      const style = styleKey(b.style, `${b.type.toLowerCase()}`);
      const props = { ...(b.props ?? {}) };
      if (b.type === 'AD_ZONE' && (typeof props['label'] !== 'string' || !String(props['label']).trim())) props['label'] = input.language === 'hi' ? 'विज्ञापन' : 'ADVERTISEMENT';
      return {
        id: ids.get(b.name)!,
        type: b.type,
        frame: gridFrame(r, input.page, p.columns, p.gutterMm),
        mm: { x: Math.round(b.xMm * 100) / 100, y: Math.round(b.yMm * 100) / 100, width: Math.round(b.widthMm * 100) / 100, height: Math.round(b.heightMm * 100) / 100 },
        ...(style ? { style } : {}),
        ...(b.slot ? { slot: b.slot } : {}),
        ...(thread.get(b.name) ? { thread: thread.get(b.name) } : {}),
        layer,
        isProtected: Boolean(b.isProtected) || ['MASTHEAD', 'IMPRINT', 'CORRECTIONS', 'AD_ZONE'].includes(b.type),
        props,
      } satisfies BlockSpec;
    });
    return { role: roles[pi]!, ...(p.language && p.language !== input.language ? { language: p.language } : {}), grid: { columns: p.columns, gutterMm: p.gutterMm, rows: ROWS, rowGutterMm: 0 }, ...(p.background ? { background: p.background } : {}), blocks };
  });
  if (!Object.keys(typography).length) typography['bodyText'] = DEFAULT_STYLE;
  const other = input.language === 'en' ? 'hi' : 'en';
  const variantFor = (lang: 'en' | 'hi') => ({
    language: lang,
    page: input.page,
    palette: input.palette,
    typography: Object.fromEntries(Object.entries(typography).map(([k, v]) => [k, lang === input.language ? v : styleForScript(v, lang, k)])),
    pages: pages.map((p) => ({ ...p, ...(p.language ? { language: p.language } : {}) })),
  });
  // A Hindi page inside an English design keeps Devanagari faces in both variants (and vice versa).
  const own = variantFor(input.language);
  const derived = variantFor(other);
  if (other === 'hi') for (const [k, v] of Object.entries(derived.typography)) if (!isDeva(v.fontFamily)) derived.typography[k] = styleForScript(v, 'hi', k);
  return {
    family: {
      schemaVersion: TEMPLATE_SCHEMA_VERSION,
      familyKey: input.familyKey,
      name: input.name,
      category: input.category,
      description: input.description.length >= 20 ? input.description : `${input.description} — reusable newspaper design.`.padEnd(20, '.'),
      styleTags: input.styleTags?.length ? input.styleTags : ['custom'],
      identity: {
        mastheadComposition: 'As designed (see the design reference).',
        headlineHierarchy: 'As designed (see the design reference).',
        gridStrategy: `${pages[0]?.grid.columns ?? 0} columns; exact frames kept from the source.`,
        imageStrategy: 'As designed (see the design reference).',
        whitespaceStrategy: 'As designed (see the design reference).',
        adStrategy: 'As designed (see the design reference).',
      },
      version: 1,
      variants: { [input.language]: own, [other]: derived } as unknown as FamilySpecInput['variants'],
    },
    notes,
  };
}

export const ALL_FONTS = [...LATIN_FONTS, ...DEVANAGARI_FONTS] as const;
