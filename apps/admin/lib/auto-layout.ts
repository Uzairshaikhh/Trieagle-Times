/**
 * Automatic layout in the designer: turns story spaces on a page into `fitGroup` jobs (layout
 * engine) and the results into ordinary page operations with their inverses, so automatic
 * changes save, undo/redo and print exactly like manual ones.
 *
 * Measuring uses the browser's own text engine (DomMeasurer) once the design's fonts are loaded,
 * so English and Hindi (Devanagari shaping) are measured exactly as they print.
 */
import { fitGroup, type AutoBlock, type GroupFitResult, type Measurer, type Rect, type TextStyleLike } from '@trieagle/layout-engine';
import { styleFor, type AutoBackupBlock, type DBlock, type DPage } from './designer';

/** Height reserved for a jump line ("Continued on page 5" / "Continued from page 1"), mm. */
export const JUMP_MM = 4.5;

type Op = Record<string, unknown> & { op: 'update' | 'create' | 'delete' | 'link' };

export interface StoryGroup {
  name: string;
  blocks: DBlock[];
  head: DBlock | null;
  chain: DBlock[];
}

const textOf = (b: DBlock) => (b.content?.text ?? (typeof b.content?.props?.['text'] === 'string' ? (b.content.props['text'] as string) : null)) || null;
const near = (a: number, b: number) => Math.abs(a - b) < 0.06;

/** Deep equality that ignores key order (the database stores JSON with its keys reordered). */
export function sameJson(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, norm(x)])) : v);
  return JSON.stringify(norm(a ?? null)) === JSON.stringify(norm(b ?? null));
}
const rectOf = (b: { xMm: number; yMm: number; widthMm: number; heightMm: number }): Rect => ({ xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm });

/** Story spaces of a page (the template's slot groups, advertisements excluded). */
export function storyGroups(data: DPage): StoryGroup[] {
  const map = new Map<string, DBlock[]>();
  for (const b of data.blocks) {
    const g = b.content?.slot?.group;
    if (!g || b.content?.slot?.kind === 'ad' || b.type === 'AD_ZONE') continue;
    map.set(g, [...(map.get(g) ?? []), b]);
  }
  return [...map.entries()].map(([name, blocks]) => {
    const flows = blocks.filter((b) => b.type === 'TEXT_FLOW');
    // The thread head has no incoming link. When frames were unlinked (e.g. the composer used one
    // frame), several qualify: the one holding the story's text wins, never an empty leftover frame.
    const heads = flows.filter((f) => !flows.some((o) => o.nextBlockId === f.id));
    const rank = (f: DBlock) => [(f.content?.paragraphs?.length ?? 0) > 0 ? 0 : 1, f.nextBlockId ? 0 : 1, f.isHidden ? 1 : 0, f.content?.thread?.order ?? 99];
    const cmp = (a: DBlock, b: DBlock) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!; return a.name.localeCompare(b.name); };
    const head = [...heads].sort(cmp)[0] ?? flows[0] ?? null;
    const chain: DBlock[] = [];
    const byId = new Map(blocks.map((b) => [b.id, b]));
    for (let cur = head ?? undefined, g = 0; cur && g < 50; cur = cur.nextBlockId ? byId.get(cur.nextBlockId) : undefined, g++) chain.push(cur);
    return { name, blocks, head, chain };
  });
}

/** The group has content to lay out (a placed or written story, or a continuation). */
export const hasStory = (g: StoryGroup) => g.blocks.some((b) => b.articleId || textOf(b) || (b.content?.paragraphs?.length ?? 0) > 0 || b.content?.continuation?.fromBlockId);

export const groupOfBlock = (data: DPage, blockId: string) => storyGroups(data).find((g) => g.blocks.some((b) => b.id === blockId)) ?? null;

/** Where the automatic layout starts from: the last manual geometry, or — if nothing was changed by hand since — the previous base. */
function baseRect(b: DBlock): Rect {
  const p = b.content?.props ?? {};
  const applied = p['autoApplied'] as (Rect & { hidden?: boolean }) | undefined;
  const base = p['autoBase'] as Rect | undefined;
  if (base && applied && near(applied.xMm, b.xMm) && near(applied.yMm, b.yMm) && near(applied.widthMm, b.widthMm) && near(applied.heightMm, b.heightMm)) return base;
  return rectOf(b);
}

/** The style limits are relative to: the template's style, or the editor's own manual style. */
function baseStyle(b: DBlock, data: DPage): TextStyleLike | null {
  if (!['TEXT_FLOW', 'HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'CAPTION', 'PULL_QUOTE', 'SECTION_LABEL'].includes(b.type)) return null;
  const autoStyle = b.content?.props?.['autoStyle'];
  const cur = b.style?.text ?? null;
  const template = (b.style?.key ? data.typography[b.style.key] : null) ?? null;
  if (cur && (!autoStyle || !sameJson(cur, autoStyle))) return cur; // styled by hand
  if (autoStyle && b.content?.props?.['autoBaseStyle']) return b.content.props['autoBaseStyle'] as TextStyleLike;
  return template ?? styleFor(b, data.typography);
}

export interface StoryFit {
  group: StoryGroup;
  result: GroupFitResult;
  ops: Op[];
  inverse: Op[];
  /** Text left over (needs "Continue article"). */
  needsContinuation: boolean;
  /** Extra photos placed by this fit. */
  extrasPlaced: number;
}

/** Fits one story space ("Auto fit article"). */
export interface ExtraPhoto {
  mediaId: string;
  widthPx: number | null;
  heightPx: number | null;
  caption: string | null;
  credit: string | null;
}
/** The story's other photos (stored on its text frame when it was placed). */
export const extraPhotosOf = (g: StoryGroup) => ((g.head?.content?.props?.['extraPhotos'] as ExtraPhoto[] | undefined) ?? []).filter((x) => x.widthPx && x.heightPx);
const isExtra = (b: DBlock) => Boolean(b.content?.props?.['extraPhoto']);

/**
 * Where the story's extra photos go: across the bottom of its text columns, in the room the story
 * leaves ('auto': only if there is at least 35 mm; 'force': makes room — up to 40 % of the text height).
 * Each photo keeps its proportions (shown whole, never cropped or stretched) with its caption below.
 */
function planExtras(data: DPage, group: StoryGroup, r0: GroupFitResult, mode: 'auto' | 'force'): { photo: ExtraPhoto; img: Rect; cap: Rect }[] {
  const extras = extraPhotosOf(group);
  const frames = group.chain.filter((b) => !isExtra(b));
  if (!extras.length || !frames.length) return [];
  const geo = new Map(r0.changes.map((c) => [c.id, c]));
  const rect = (b: DBlock) => geo.get(b.id) ?? rectOf(b);
  const bottom = Math.max(...frames.map((b) => baseRect(b).yMm + baseRect(b).heightMm));
  const band = frames.filter((b) => Math.abs(baseRect(b).yMm + baseRect(b).heightMm - bottom) < 1);
  const x0 = Math.min(...band.map((b) => rect(b).xMm));
  const x1 = Math.max(...band.map((b) => rect(b).xMm + rect(b).widthMm));
  const top = Math.min(...band.map((b) => rect(b).yMm));
  const avail = mode === 'force' ? Math.max(r0.freeMm, (bottom - top) * 0.4) : r0.freeMm;
  const CAP = 6;
  const GAP = 2.5;
  if (avail < (mode === 'force' ? 25 : 35)) return [];
  const W = x1 - x0;
  const k = Math.min(extras.length, W >= 120 ? 2 : 1);
  const gutter = data.page.grid.gutterMm;
  const slotW = (W - gutter * (k - 1)) / k;
  const out: { photo: ExtraPhoto; img: Rect; cap: Rect }[] = [];
  for (let i = 0; i < k; i++) {
    const photo = extras[i]!;
    const aspect = photo.heightPx! / photo.widthPx!;
    const h = Math.min(slotW * aspect, avail - CAP - GAP * 2);
    if (h < 22) continue;
    const w = Math.min(slotW, h / aspect);
    const x = x0 + i * (slotW + gutter);
    out.push({ photo, img: { xMm: x, yMm: bottom - CAP - h, widthMm: w, heightMm: h }, cap: { xMm: x, yMm: bottom - CAP, widthMm: Math.max(w, 30), heightMm: CAP } });
  }
  return out;
}

export function fitStory(data: DPage, group: StoryGroup, measurer: Measurer, opts: { forContinuation?: boolean; extraPhotos?: 'auto' | 'force' | 'none' } = {}): StoryFit {
  const lang = data.issue.language;
  const head = group.head;
  // `forContinuation`: lay out as a continued story (design type, room for the jump line) to find the split.
  const continued = Boolean((head?.content?.continuation?.toBlockId && !head.jump?.broken) || opts.forContinuation);
  const last = group.chain[group.chain.length - 1];
  // Extra photos are re-planned on every fit: the ones placed earlier are replaced.
  const oldExtras = group.blocks.filter(isExtra);
  const core = group.blocks.filter((b) => !isExtra(b));
  const blocks: AutoBlock[] = core.map((b) => {
    const st = baseStyle(b, data);
    let text = textOf(b);
    if (text && lang === 'en' && st?.transform === 'uppercase') text = text.toUpperCase();
    return {
      id: b.id,
      type: b.type,
      ...rectOf(b),
      base: baseRect(b),
      locked: b.isLocked || b.isProtected,
      hidden: b.isHidden,
      baseStyle: st,
      text,
      nextId: b.nextBlockId,
      paragraphs: b.id === head?.id ? (b.content?.paragraphs ?? []) : null,
      columns: Number(b.content?.props?.['columns'] ?? 1) || 1,
      dropCap: Boolean(b.content?.props?.['dropCap']),
      image: b.type === 'IMAGE' ? (b.media ? { widthPx: b.media.widthPx, heightPx: b.media.heightPx } : null) : undefined,
      imageFit: (b.content?.props?.['imageFit'] as AutoBlock['imageFit']) ?? undefined,
      jumpTopMm: b.id === head?.id && head?.content?.continuation?.fromBlockId ? JUMP_MM : 0,
      jumpBottomMm: continued && b.id === last?.id ? JUMP_MM : 0,
    };
  });
  const fitOpts = { lang, gutterMm: data.page.grid.gutterMm, continued };
  let result = fitGroup(blocks, measurer, fitOpts);
  const mode = opts.extraPhotos ?? 'auto';
  let plan: ReturnType<typeof planExtras> = [];
  if (mode !== 'none' && !continued && !result.overflow) {
    plan = planExtras(data, group, result, mode);
    if (plan.length) {
      const capStyle = data.typography['caption'] ?? null;
      const pins: AutoBlock[] = plan.flatMap((p, i) => [
        { id: `extra-img-${i}`, type: 'IMAGE', ...p.img, base: p.img, locked: false, hidden: false, baseStyle: null, pinned: true, image: { widthPx: p.photo.widthPx, heightPx: p.photo.heightPx } },
        { id: `extra-cap-${i}`, type: 'CAPTION', ...p.cap, base: p.cap, locked: false, hidden: false, baseStyle: capStyle, pinned: true, text: [p.photo.caption, p.photo.credit ? `(${p.photo.credit})` : null].filter(Boolean).join(' ') || null },
      ]);
      const withPhotos = fitGroup([...blocks, ...pins], measurer, fitOpts);
      // Extra photos never push text out: if the story no longer fits, they are left out.
      if (!withPhotos.overflow) result = withPhotos;
      else plan = [];
    }
  }
  const ops: Op[] = [];
  const inverse: Op[] = [];
  for (const b of oldExtras) ops.push({ op: 'delete', id: b.id });
  const slot = head?.content?.slot ?? null;
  plan.forEach((p, i) => {
    const tag = `${group.name}-${i}-${Math.random().toString(36).slice(2, 6)}`;
    ops.push({ op: 'create', type: 'IMAGE', name: `extra-photo-${tag}`.slice(0, 60), ...rounded(p.img), mediaId: p.photo.mediaId, content: { slot, props: { extraPhoto: true, imageFit: 'fit' } } });
    const caption = [p.photo.caption, p.photo.credit ? `(${p.photo.credit})` : null].filter(Boolean).join(' ');
    if (caption) ops.push({ op: 'create', type: 'CAPTION', name: `extra-caption-${tag}`.slice(0, 60), ...rounded(p.cap), styleKey: data.typography['caption'] ? 'caption' : null, content: { slot, text: caption.slice(0, 300), props: { extraPhoto: true } } });
  });
  for (const ch of result.changes) {
    const b = group.blocks.find((x) => x.id === ch.id)!;
    const patch: Record<string, unknown> = {};
    const before: Record<string, unknown> = {};
    for (const k of ['xMm', 'yMm', 'widthMm', 'heightMm'] as const) {
      if (!near(ch[k], b[k])) {
        patch[k] = ch[k];
        before[k] = b[k];
      }
    }
    if (ch.hidden !== b.isHidden) {
      patch['isHidden'] = ch.hidden;
      before['isHidden'] = b.isHidden;
    }
    let style = ch.style;
    // Pin the headline's size: the renderer then draws exactly what was measured.
    if (style && b.type === 'HEADLINE') style = { ...style, fit: { minSizePt: style.fontSizePt, maxSizePt: style.fontSizePt } };
    const curStyle = b.style?.text ?? null;
    if (style && !sameJson(style, curStyle)) {
      patch['style'] = style;
      before['style'] = curStyle ?? styleFor(b, data.typography);
    }
    const props = { ...(b.content?.props ?? {}) };
    const nextProps: Record<string, unknown> = { ...props, autoBase: baseRect(b), autoApplied: { xMm: ch.xMm, yMm: ch.yMm, widthMm: ch.widthMm, heightMm: ch.heightMm, hidden: ch.hidden } };
    if (ch.columns) nextProps['columns'] = ch.columns;
    else if (props['autoColumns'] !== undefined) nextProps['columns'] = props['autoColumns']; // undo an earlier widening
    if (ch.columns && props['autoColumns'] === undefined) nextProps['autoColumns'] = props['columns'] ?? 1;
    if (style) {
      nextProps['autoStyle'] = style;
      nextProps['autoBaseStyle'] = blocks.find((x) => x.id === b.id)!.baseStyle;
    }
    const content: Record<string, unknown> = {};
    if (!sameJson(nextProps, props)) {
      content['props'] = nextProps;
      before['content'] = { props };
    }
    // A continued story: keep the split (where this page's text ends) in step with the layout.
    if (b.id === head?.id && continued && head.content?.continuation?.toBlockId) {
      const cur = head.content?.continuation ?? {};
      if (!sameJson(cur.split ?? null, result.split)) {
        content['continuation'] = { ...cur, split: result.split };
        before['content'] = { ...((before['content'] as object) ?? {}), continuation: cur };
      }
    }
    if (Object.keys(content).length) patch['content'] = content;
    if (Object.keys(patch).length) {
      ops.push({ op: 'update', id: b.id, patch });
      inverse.push({ op: 'update', id: b.id, patch: before });
    }
  }
  return { group, result, ops, inverse: inverse.reverse(), needsContinuation: Boolean(result.overflow) && !continued, extrasPlaced: plan.length };
}
const rounded = (r: Rect) => ({ xMm: Math.round(r.xMm * 100) / 100, yMm: Math.round(r.yMm * 100) / 100, widthMm: Math.round(r.widthMm * 100) / 100, heightMm: Math.round(r.heightMm * 100) / 100 });

/** Lays out every story on the page ("Auto layout page"). */
export function fitPage(data: DPage, measurer: Measurer) {
  const fits = storyGroups(data).filter(hasStory).map((g) => fitStory(data, g, measurer));
  return { fits, ops: fits.flatMap((f) => f.ops), inverse: fits.flatMap((f) => f.inverse).reverse() };
}

/** Snapshot for "Reset auto layout". */
export function backupOf(data: DPage): { revision: number; blocks: AutoBackupBlock[] } {
  return {
    revision: data.page.revision,
    blocks: data.blocks.map((b) => ({ id: b.id, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, isHidden: b.isHidden, style: b.style?.text ?? null, props: b.content?.props ?? null })),
  };
}

/** Operations restoring the layout saved before the last automatic layout (content is untouched). */
export function resetOps(data: DPage): { ops: Op[]; inverse: Op[] } {
  const backup = data.page.autoBackup;
  const ops: Op[] = [];
  const inverse: Op[] = [];
  if (!backup) return { ops, inverse };
  for (const old of backup.blocks) {
    const b = data.blocks.find((x) => x.id === old.id);
    if (!b || b.isLocked || b.isProtected) continue;
    const patch: Record<string, unknown> = {};
    const before: Record<string, unknown> = {};
    for (const k of ['xMm', 'yMm', 'widthMm', 'heightMm'] as const)
      if (!near(old[k], b[k])) {
        patch[k] = old[k];
        before[k] = b[k];
      }
    if (old.isHidden !== b.isHidden) {
      patch['isHidden'] = old.isHidden;
      before['isHidden'] = b.isHidden;
    }
    const oldStyle = old.style ?? (b.style?.text ? styleFor({ ...b, style: { key: b.style.key, text: null } }, data.typography) : null);
    if (oldStyle && !sameJson(oldStyle, b.style?.text ?? null)) {
      patch['style'] = oldStyle;
      before['style'] = b.style?.text ?? styleFor(b, data.typography);
    }
    if (!sameJson(old.props ?? {}, b.content?.props ?? {})) {
      patch['content'] = { props: old.props ?? {} };
      before['content'] = { props: b.content?.props ?? {} };
    }
    if (Object.keys(patch).length) {
      ops.push({ op: 'update', id: b.id, patch });
      inverse.push({ op: 'update', id: b.id, patch: before });
    }
  }
  return { ops, inverse: inverse.reverse() };
}

/** Loads the design's fonts (Latin and Devanagari) before measuring, so nothing is measured in a fallback font. */
export async function loadDesignFonts(data: DPage) {
  // Every face, weight and slant the page uses (plus regular and bold), so text is measured in the real font.
  const faces = new Set<string>();
  const add = (s: { fontFamily?: string; fontWeight?: number; italic?: boolean } | null | undefined) => {
    if (!s?.fontFamily) return;
    for (const w of new Set([400, 700, s.fontWeight ?? 400])) faces.add(`${s.italic ? 'italic ' : ''}${w} 16px "${s.fontFamily}"`);
  };
  for (const s of Object.values(data.typography)) add(s);
  for (const b of data.blocks) add(b.style?.text);
  const sample = data.issue.language === 'hi' ? 'क्षत्रिय ज्ञान श्रृंखला' : 'Hamburgefonstiv';
  await Promise.all([...faces].map((f) => document.fonts.load(f, sample).catch(() => [])));
  await document.fonts.ready;
}
