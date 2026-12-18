import { framesOverlap, columnWidthMm, blockRect, rectsOverlap } from './geometry.js';
import {
  DEFAULT_PAGE_ROLE_ORDER,
  DEVANAGARI_FONTS,
  PROTECTED_BLOCK_TYPES,
  familySpecSchema,
  type FamilySpec,
  type VariantSpec,
} from './schema.js';

export interface TemplateIssue {
  level: 'error' | 'warning';
  code: string;
  message: string;
  path: string;
}

export interface TemplateValidationResult {
  ok: boolean;
  spec?: FamilySpec;
  issues: TemplateIssue[];
}

/** Minimum readable column width for body text (publisher design standard). */
/** Narrowest body column: six columns on the 10-inch house trim are ~35–36 mm, usual for Indian dailies. */
const MIN_BODY_COLUMN_MM = 34;
/** Devanagari needs extra leading for matras above the headline and conjuncts below. */
const MIN_DEVANAGARI_BODY_LEADING_RATIO = 1.3;
const MIN_LATIN_BODY_LEADING_RATIO = 1.12;

function validateVariant(v: VariantSpec, lang: 'en' | 'hi', issues: TemplateIssue[], pageDesign = false) {
  const base = `variants.${lang}`;
  const err = (code: string, message: string, path: string) => issues.push({ level: 'error', code, message, path: `${base}.${path}` });
  const warn = (code: string, message: string, path: string) => issues.push({ level: 'warning', code, message, path: `${base}.${path}` });

  if (v.language !== lang) err('LANGUAGE_MISMATCH', `Variant under "${lang}" declares language "${v.language}"`, 'language');

  // Page structure: the default four-page issue, extendable in multiples of four.
  // A "page design" (fewer than four pages, custom uploads only) is applied to individual pages.
  if (v.pages.length % 4 !== 0 && !pageDesign) err('PAGE_COUNT', 'Page count must be a multiple of four', 'pages');
  if (!pageDesign) DEFAULT_PAGE_ROLE_ORDER.forEach((role, i) => {
    if (i === 3) {
      if (v.pages[v.pages.length - 1]?.role !== 'BACK') err('PAGE_ROLE', 'Last page must be the BACK page', `pages[${v.pages.length - 1}]`);
    } else if (v.pages[i]?.role !== role) err('PAGE_ROLE', `Page ${i + 1} must have role ${role}`, `pages[${i}]`);
  });

  // Typography.
  for (const [name, style] of Object.entries(v.typography)) {
    const isDeva = (DEVANAGARI_FONTS as readonly string[]).includes(style.fontFamily);
    if (lang === 'hi' && !isDeva)
      err('HINDI_FONT', `Style "${name}" uses ${style.fontFamily}, which lacks Devanagari shaping support`, `typography.${name}`);
    if (lang === 'hi' && style.transform === 'uppercase')
      warn('HINDI_UPPERCASE', `Style "${name}" sets uppercase, which has no effect on Devanagari`, `typography.${name}`);
    const ratio = style.leadingPt / style.fontSizePt;
    if (name.startsWith('body')) {
      const min = lang === 'hi' ? MIN_DEVANAGARI_BODY_LEADING_RATIO : MIN_LATIN_BODY_LEADING_RATIO;
      if (ratio < min) err('BODY_LEADING', `Body style "${name}" leading ratio ${ratio.toFixed(2)} < ${min}`, `typography.${name}`);
    }
    if (!style.color.startsWith('#') && !(style.color in v.palette))
      err('UNKNOWN_COLOUR', `Style "${name}" references unknown palette colour "${style.color}"`, `typography.${name}.color`);
  }

  let imprints = 0;
  v.pages.forEach((page, pi) => {
    const ids = new Set<string>();
    const cw = columnWidthMm(v, page);
    page.blocks.forEach((b, bi) => {
      const path = `pages[${pi}].blocks[${bi}]`;
      if (ids.has(b.id)) err('DUPLICATE_BLOCK_ID', `Duplicate block id "${b.id}"`, path);
      ids.add(b.id);
      if (b.mm) {
        const r = b.mm;
        const bl = v.page.bleedMm;
        if (r.x < -bl - 0.01 || r.y < -bl - 0.01 || r.x + r.width > v.page.trimWidthMm + bl + 0.01 || r.y + r.height > v.page.trimHeightMm + bl + 0.01)
          err('FRAME_OUT_OF_PAGE', `Block "${b.id}" extends beyond the page and bleed`, path);
      }
      if (b.frame.col + b.frame.span > page.grid.columns) err('FRAME_OUT_OF_GRID', `Block "${b.id}" exceeds ${page.grid.columns} columns`, path);
      if (b.frame.row + b.frame.rowSpan > page.grid.rows) err('FRAME_OUT_OF_GRID', `Block "${b.id}" exceeds ${page.grid.rows} rows`, path);
      if (b.style && !(b.style in v.typography)) err('UNKNOWN_STYLE', `Block "${b.id}" references unknown style "${b.style}"`, path);
      if (PROTECTED_BLOCK_TYPES.includes(b.type) && !b.isProtected)
        err('UNPROTECTED_ZONE', `${b.type} block "${b.id}" must be marked isProtected`, path);
      if (b.type === 'AD_ZONE') {
        const label = b.props['label'];
        if (typeof label !== 'string' || !label.trim()) err('AD_LABEL', `Ad zone "${b.id}" needs a visible advertisement label`, path);
        if (!b.isProtected) err('UNPROTECTED_ZONE', `Ad zone "${b.id}" label must be protected`, path);
      }
      if (b.type === 'TEXT_FLOW' && b.style?.startsWith('body') && cw < MIN_BODY_COLUMN_MM)
        warn('NARROW_COLUMN', `Column width ${cw.toFixed(1)} mm is below ${MIN_BODY_COLUMN_MM} mm for body text`, path);
      if (b.type === 'IMPRINT') imprints++;
    });

    // Base-layer blocks must not overlap; overlays (captions on photos, etc.) may.
    const base = page.blocks.filter((b) => b.layer === 'base');
    for (let i = 0; i < base.length; i++)
      for (let j = i + 1; j < base.length; j++)
        if (base[i]!.mm || base[j]!.mm ? rectsOverlap(blockRect(v, page, base[i]!), blockRect(v, page, base[j]!)) : framesOverlap(base[i]!.frame, base[j]!.frame))
          err('OVERLAP', `Blocks "${base[i]!.id}" and "${base[j]!.id}" overlap`, `pages[${pi}]`);

    // Threads must have contiguous order.
    const threads = new Map<string, number[]>();
    for (const b of page.blocks) if (b.thread) threads.set(b.thread.id, [...(threads.get(b.thread.id) ?? []), b.thread.order]);
    for (const [id, orders] of threads) {
      const sorted = [...orders].sort((a, b) => a - b);
      if (sorted.some((o, i) => o !== i)) err('THREAD_ORDER', `Thread "${id}" order must be 0..n without gaps`, `pages[${pi}]`);
    }
  });

  v.pages.forEach((page, pi) => {
    if (page.role === 'FRONT' && !page.blocks.some((b) => b.type === 'MASTHEAD')) err('MASTHEAD_MISSING', 'A front page must contain the masthead', `pages[${pi}]`);
  });
  if (!pageDesign && v.pages[0]?.role !== 'FRONT') err('MASTHEAD_MISSING', 'Front page must contain the masthead', 'pages[0]');
  if (imprints === 0 && !pageDesign) err('IMPRINT_MISSING', 'At least one page must carry the protected imprint block', 'pages');
  for (const [pi, page] of v.pages.entries()) {
    if (pi > 0 && !page.blocks.some((b) => b.type === 'FOLIO')) warn('FOLIO_MISSING', 'Inside pages should carry a folio', `pages[${pi}]`);
  }
}

/** Parses and validates a template family. Never throws. */
export function validateFamily(input: unknown): TemplateValidationResult {
  const parsed = familySpecSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({ level: 'error', code: 'SCHEMA', message: i.message, path: i.path.join('.') })),
    };
  }
  const issues: TemplateIssue[] = [];
  // Custom designs with fewer than four pages are page designs, applied to individual issue pages.
  const pageDesign = parsed.data.category === 'CUSTOM' && parsed.data.variants.en.pages.length < 4;
  validateVariant(parsed.data.variants.en, 'en', issues, pageDesign);
  validateVariant(parsed.data.variants.hi, 'hi', issues, pageDesign);
  if (parsed.data.variants.en.pages.length !== parsed.data.variants.hi.pages.length)
    issues.push({ level: 'error', code: 'VARIANT_PAGES', message: 'English and Hindi variants must have the same page count', path: 'variants' });
  return { ok: !issues.some((i) => i.level === 'error'), spec: parsed.data, issues };
}
