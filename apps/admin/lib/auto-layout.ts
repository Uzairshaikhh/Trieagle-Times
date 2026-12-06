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
    const head = flows.find((f) => !flows.some((o) => o.nextBlockId === f.id)) ?? flows[0] ?? null;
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
}

/** Fits one story space ("Auto fit article"). */
export function fitStory(data: DPage, group: StoryGroup, measurer: Measurer, opts: { forContinuation?: boolean } = {}): StoryFit {
  const lang = data.issue.language;
  const head = group.head;
  // `forContinuation`: lay out as a continued story (design type, room for the jump line) to find the split.
  const continued = Boolean((head?.content?.continuation?.toBlockId && !head.jump?.broken) || opts.forContinuation);
  const last = group.chain[group.chain.length - 1];
  const blocks: AutoBlock[] = group.blocks.map((b) => {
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
  const result = fitGroup(blocks, measurer, { lang, gutterMm: data.page.grid.gutterMm, continued });
  const ops: Op[] = [];
  const inverse: Op[] = [];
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
  return { group, result, ops, inverse: inverse.reverse(), needsContinuation: Boolean(result.overflow) && !continued };
}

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
  const families = new Set<string>();
  for (const s of Object.values(data.typography)) families.add(s.fontFamily);
  for (const b of data.blocks) if (b.style?.text?.fontFamily) families.add(b.style.text.fontFamily);
  const sample = data.issue.language === 'hi' ? 'क्षत्रिय ज्ञान श्रृंखला' : 'Hamburgefonstiv';
  await Promise.all([...families].flatMap((f) => [400, 700].map((w) => document.fonts.load(`${w} 16px "${f}"`, sample).catch(() => []))));
  await document.fonts.ready;
}
