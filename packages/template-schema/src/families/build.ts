import { TEMPLATE_SCHEMA_VERSION, type FamilySpecInput, type LibraryCategory, type TemplateCategory } from '../schema.js';
import { backPage, frontPage, insidePage, mulberry32, type Shape } from './archetypes.js';
import { buildPage, type Lang, type PageRecipe } from './grammar.js';
import { theme as getTheme } from './themes.js';
import { DRAWN_FOR, HOUSE_COLUMNS, HOUSE_TRIM, scaleDisplay } from './scale.js';

export interface FamilyDef {
  key: string;
  name: string;
  category: TemplateCategory;
  theme: number;
  seed: number;
}

const PT_MM = 25.4 / 72;
/** Modules are sized on the page the designs were drawn for, then laid out at the house trim (see scale.ts). */
const DRAWN = { ...DRAWN_FOR, bleedMm: 3 };
const TRIM = HOUSE_TRIM;

const COLUMN_CHOICES: Record<LibraryCategory, number[]> = {
  TRADITIONAL_INDIAN: [6, 6, 5],
  CLASSIC_ENGLISH: [6, 6, 5],
  MODERN: [5, 5, 4, 6],
  PREMIUM_EDITORIAL: [4, 5, 5],
  HINDI_REGIONAL: [6, 5, 6],
  HINDI_TRADITIONAL: [6, 6, 5],
  BOLD_HEADLINE: [5, 6, 4],
  BUSINESS_FINANCIAL: [6, 5, 6],
  SPORTS: [5, 6, 4],
  POLITICAL_NATIONAL: [6, 5],
  MINIMAL: [4, 4, 5],
  WEEKEND_SPECIAL: [4, 5],
  EVENING: [6, 5],
};

/** Deterministically builds the recipes (language-independent) for a family. */
export function familyRecipes(def: FamilyDef, attempt = 0) {
  const r = mulberry32(def.seed + attempt * 7919);
  const cs = COLUMN_CHOICES[def.category as LibraryCategory];
  // The family's own column count is still drawn (keeps every later choice the same), but every
  // design is laid out in the house column count.
  void cs[Math.floor(r() * cs.length)];
  const columns = HOUSE_COLUMNS;
  const rows = [48, 52, 56, 60, 64][Math.floor(r() * 5)]!;
  const wide = def.category === 'MINIMAL' || def.category === 'PREMIUM_EDITORIAL';
  const margins = wide ? { top: 16, right: 14, bottom: 14, left: 14 } : { top: 12, right: 10, bottom: 12, left: 10 };
  const gutterMm = [3.5, 4, 4, 4.5, 5][Math.floor(r() * 5)]! + (wide ? 1 : 0);
  const liveH = DRAWN.trimHeightMm - margins.top - margins.bottom;
  const shape: Shape = { columns, rows, gutterMm, rowH: liveH / rows };
  const pages: PageRecipe[] = [frontPage(r, shape, def.category), insidePage(r, shape, def.category, 'NATIONAL_STATE', true), insidePage(r, shape, def.category, 'CITY_REGIONAL', false), backPage(r, shape, def.category)];
  return { shape, margins, pages };
}

/**
 * Builds a family. A drawn arrangement that does not work in the house column count (e.g. a
 * one-column lead whose headline leaves no room for text) is drawn again from the next seed —
 * same theme, fonts and category; deterministic.
 */
export function buildFamily(def: FamilyDef): FamilySpecInput {
  let last: unknown;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      return buildFamilyOnce(def, attempt);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

export function buildFamilyOnce(def: FamilyDef, attempt: number): FamilySpecInput {
  const t = getTheme(def.category, def.theme);
  const { shape, margins, pages } = familyRecipes(def, attempt);
  const liveW = DRAWN.trimWidthMm - margins.left - margins.right;
  const colW = (liveW - shape.gutterMm * (shape.columns - 1)) / shape.columns;
  /** Headline module height in rows for a cell `w` columns wide (lines × leading). */
  const headRows = (w: number, lead: boolean) => {
    const width = w * colW + (w - 1) * shape.gutterMm;
    const size = lead ? t.leadPt : w >= 3 ? t.headPt : t.smallPt;
    const lines = lead ? (width >= 150 ? 2 : width >= 90 ? 3 : 4) : width >= 110 ? 2 : 3;
    return Math.max(2, Math.ceil((lines * size * (lead ? 1.05 : 1.1) * PT_MM) / shape.rowH));
  };
  const variant = (lang: Lang) => ({
    language: lang,
    page: { ...TRIM, margins },
    palette: t.palette,
    typography: scaleDisplay(lang === 'hi' ? t.hi : t.en),
    pages: pages.map((p, i) => buildPage(p, lang, i + 1, headRows)),
  });
  const front = pages[0]!.note ?? 'lead story';
  const en = variant('en');
  const mast = en.pages[0]!.blocks.find((b) => b.type === 'MASTHEAD');
  const comp = String(mast?.props?.['composition'] ?? 'centred-with-ears').replace(/-/g, ' ');
  const rule = String(mast?.props?.['rule'] ?? 'hairline-below').replace(/-/g, ' ');
  return {
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    familyKey: def.key,
    name: def.name,
    category: def.category,
    description: `${shape.columns}-column ${def.category.toLowerCase().replace(/_/g, ' ')} design: ${front}; ${t.description}.`,
    styleTags: [`${shape.columns}-column`, def.category.toLowerCase().replace(/_/g, '-'), ...front.split(', ').map((x) => x.replace(/\s+/g, '-')).slice(0, 2)],
    identity: {
      mastheadComposition: `Logo ${comp}, ${rule}; ${mast ? Math.round(mast.frame.rowSpan * shape.rowH) : 0} mm deep, with section and registration ears from the publication profile.`,
      headlineHierarchy: `Lead ${t.leadPt.toFixed(0)} pt, secondary ${t.headPt.toFixed(0)} pt, briefs ${t.smallPt} pt; headline modules sized from line count × leading.`,
      gridStrategy: `${shape.columns} columns × ${shape.rows} rows, ${shape.gutterMm} mm gutters, margins ${margins.top}/${margins.right}/${margins.bottom}/${margins.left} mm.`,
      imageStrategy: `Front: ${front}. Inside: ${pages[1]!.note} and ${pages[2]!.note} layouts.`,
      whitespaceStrategy: shape.columns <= 4 ? 'Generous: four wide columns and enlarged margins.' : shape.columns === 5 ? 'Balanced: five measured columns.' : 'Dense traditional broadsheet spacing with hairline rules.',
      adStrategy: 'Labelled, protected advertisement zones on every page: front strip or partial, inside strip or partial beside briefs, back half with classifieds.',
    },
    version: 1,
    variants: { en, hi: variant('hi') },
  };
}
