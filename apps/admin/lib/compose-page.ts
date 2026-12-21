/**
 * "Compose page" in the designer: reads the page of the selected design, measures the candidate
 * stories with the browser's own text engine, runs the layout engine's `composePage`, and turns
 * the result into ordinary page operations (create / update / link / hide / delete) plus story
 * placements. The design's fixed parts (masthead, folio, adverts, opinion, briefs, locked or
 * protected blocks, continued stories) are never touched.
 */
import { composePage, type ComposeInput, type ComposeResult, type ComposeSlot, type ComposeStory, type ComposeStyles, type ComposedStory, type Measurer, type PlacedBlock, type Rect, type StoryPattern, type TextStyleLike } from '@trieagle/layout-engine';
import { JUMP_MM, backupOf as backupOfPage, fitStory, hasStory, sameJson, storyGroups, type StoryFit, type StoryGroup } from './auto-layout';
import { styleFor, type DBlock, type DPage } from './designer';

type Op = Record<string, unknown> & { op: 'update' | 'create' | 'delete' | 'link' };

export interface PoolStory {
  id: string;
  headline: string;
  deck: string | null;
  kicker: string | null;
  byline: string | null;
  caption: string | null;
  photo: { mediaId: string; widthPx: number; heightPx: number } | null;
  paragraphs: { text: string; kind?: 'p' | 'h' | 'quote' | 'li' }[];
  placedGroup: string | null;
}

const STORY_KINDS = new Set(['lead', 'secondary', 'photo']);
const AUTO_PREFIX = 'auto-';
const isExtra = (b: DBlock) => Boolean(b.content?.props?.['extraPhoto']);
const overlapX = (a: Rect, b: Rect) => Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);
const overlapY = (a: Rect, b: Rect) => Math.min(a.yMm + a.heightMm, b.yMm + b.heightMm) - Math.max(a.yMm, b.yMm);
const bbox = (bs: DBlock[]): Rect => {
  const x = Math.min(...bs.map((b) => b.xMm));
  const y = Math.min(...bs.map((b) => b.yMm));
  return { xMm: x, yMm: y, widthMm: Math.max(...bs.map((b) => b.xMm + b.widthMm)) - x, heightMm: Math.max(...bs.map((b) => b.yMm + b.heightMm)) - y };
};

/** A story space the composer may rearrange, and how the design arranges it. */
interface DesignOf {
  rect: Rect;
  pattern: StoryPattern;
  imageRight: boolean;
  photoRatio: number | null;
  hasKicker: boolean;
  /** The design's photo box (the photo is set at this size). */
  photoBox?: { widthMm: number; heightMm: number } | null;
}
type DesignBox = { name: string; xMm: number; yMm: number; widthMm: number; heightMm: number };
interface Space {
  group: StoryGroup;
  slot: ComposeSlot;
  design: DesignOf;
  /** The rest of a story continued from an earlier page (its text comes from the server). */
  cont: ComposeStory | null;
  keys: Partial<Record<'kicker' | 'headline' | 'deck' | 'byline' | 'caption' | 'body', string | null>>;
}

/** Template style for a block: the design's own style by key (not an earlier automatic size). */
const designStyle = (b: DBlock | undefined, data: DPage): TextStyleLike | null => (b ? ((b.style?.key ? data.typography[b.style.key] : null) ?? styleFor(b, data.typography)) : null);

function spaces(data: DPage, designBoxes: DesignBox[] = []): Space[] {
  const boxByName = new Map(designBoxes.map((b) => [b.name, b]));
  const out: Space[] = [];
  for (const g of storyGroups(data)) {
    const core = g.blocks.filter((b) => !isExtra(b));
    const kinds = new Set(core.map((b) => b.content?.slot?.kind ?? ''));
    const head = core.find((b) => b.type === 'HEADLINE');
    const text = g.head;
    const auto = g.name.startsWith(AUTO_PREFIX);
    if (!head || !text) continue;
    if (!auto && [...kinds].some((k) => !STORY_KINDS.has(k))) continue; // opinion, briefs, features stay as designed
    if (core.some((b) => b.isLocked || b.isProtected || b.content?.layer === 'overlay')) continue;
    if (text.content?.continuation?.toBlockId) continue; // a story continued from here to another page stays as it is
    const contFrom = Boolean(text.content?.continuation?.fromBlockId); // the rest of a story from an earlier page
    if (!contFrom && !g.blocks.some((b) => b.articleId) && g.blocks.some((b) => b.content?.text || (b.content?.paragraphs?.length ?? 0) > 0)) continue; // typed on the page
    const img = core.find((b) => b.type === 'IMAGE');
    // The design's own arrangement of this space, remembered at the first composition (blocks
    // move afterwards), so composing again always starts from the same design.
    const saved = core.map((b) => b.content?.props?.['composeDesign'] as DesignOf | undefined).find(Boolean);
    // Best source: the design itself (its boxes for this page, by block name).
    const tpl = core.map((b) => ({ b, t: boxByName.get(b.name) })).filter((x): x is { b: DBlock; t: DesignBox } => Boolean(x.t));
    const tImg = tpl.find((x) => x.b.type === 'IMAGE')?.t;
    const tHead = tpl.find((x) => x.b.type === 'HEADLINE')?.t;
    let design: DesignOf;
    if (tpl.length && tHead) {
      const rect = bbox(tpl.map((x) => x.t as unknown as DBlock));
      let pattern: StoryPattern = 'text';
      let imageRight = false;
      if (tImg) {
        if (overlapY(tImg, tHead) > tHead.heightMm * 0.5 && overlapX(tImg, tHead) < 1) {
          pattern = 'side';
          imageRight = tImg.xMm > tHead.xMm;
        } else pattern = tImg.yMm < tHead.yMm ? 'imageTop' : 'stack';
      }
      design = { rect, pattern, imageRight, photoRatio: tImg ? tImg.widthMm / rect.widthMm : null, hasKicker: Boolean(core.find((b) => b.type === 'KICKER')), photoBox: tImg ? { widthMm: tImg.widthMm, heightMm: tImg.heightMm } : null };
    } else if (saved) design = saved;
    else {
      const rect = bbox(core);
      let pattern: StoryPattern = 'text';
      let imageRight = false;
      if (img) {
        if (overlapY(img, head) > head.heightMm * 0.5 && overlapX(img, head) < 1) {
          pattern = 'side';
          imageRight = img.xMm > head.xMm;
        } else pattern = img.yMm < head.yMm ? 'imageTop' : 'stack';
      }
      design = { rect, pattern, imageRight, photoRatio: img ? img.widthMm / rect.widthMm : null, hasKicker: Boolean(core.find((b) => b.type === 'KICKER')), photoBox: img ? { widthMm: img.widthMm, heightMm: img.heightMm } : null };
    }
    // Rounded, so the stored copy compares equal next time (composing again changes nothing).
    const q = (n: number) => Math.round(n * 100) / 100;
    design = { ...design, rect: { xMm: q(design.rect.xMm), yMm: q(design.rect.yMm), widthMm: q(design.rect.widthMm), heightMm: q(design.rect.heightMm) }, photoRatio: design.photoRatio == null ? null : Math.round(design.photoRatio * 1000) / 1000, photoBox: design.photoBox ? { widthMm: q(design.photoBox.widthMm), heightMm: q(design.photoBox.heightMm) } : null };
    const { rect, pattern, imageRight } = design;
    const kicker = core.find((b) => b.type === 'KICKER');
    const caption = core.find((b) => b.type === 'CAPTION');
    const deck = core.find((b) => b.type === 'SUBHEADLINE');
    const byline = core.find((b) => b.type === 'BYLINE');
    const keyOf = (b: DBlock | undefined, fallback: string) => b?.style?.key ?? (data.typography[fallback] ? fallback : null);
    const keys = { kicker: keyOf(kicker, 'kicker'), headline: keyOf(head, 'headlineSmall'), deck: keyOf(deck, 'deck'), byline: keyOf(byline, 'byline') ?? keyOf(undefined, 'caption'), caption: keyOf(caption, 'caption'), body: keyOf(text, 'bodyText') };
    const st = (k: string | null | undefined) => (k ? (data.typography[k] ?? null) : null);
    const styles: ComposeStyles = { kicker: st(keys.kicker), headline: designStyle(head, data)!, deck: st(keys.deck), byline: st(keys.byline), caption: st(keys.caption), quote: st('pullQuote'), body: designStyle(text, data)! };
    const priority = Math.min(...core.map((b) => b.content?.slot?.priority ?? 9));
    out.push({
      group: g,
      keys,
      design,
      slot: contFrom
        ? { group: g.name, rect, pattern: 'text', hasKicker: false, styles, lead: false, fixed: true, storyId: `cont:${text.id}` }
        : { group: g.name, rect, pattern, imageRight, photoRatio: design.photoRatio ?? undefined, photoBox: design.photoBox ?? null, hasKicker: design.hasKicker, styles, lead: !auto && kinds.has('lead') && priority <= 1, storyId: g.blocks.find((b) => b.articleId)?.articleId ?? null },
      cont: contFrom ? { id: `cont:${text.id}`, headline: head.content?.text ?? '', paragraphs: (text.content?.paragraphs ?? []).map((x) => ({ text: x.text, kind: x.kind })), jumpTopMm: JUMP_MM } : null,
    });
  }
  // Earlier extra stories (auto-…) are not spaces of the design: they are remembered by the space
  // they were stacked in, which tries them again first (so composing again changes nothing).
  const design = out.filter((s) => !s.group.name.startsWith(AUTO_PREFIX));
  for (const g of storyGroups(data).filter((x) => x.name.startsWith(AUTO_PREFIX))) {
    const base = g.blocks.map((b) => b.content?.props?.['composeBase'] as string | undefined).find(Boolean);
    const id = g.blocks.find((b) => b.articleId)?.articleId;
    const owner = design.find((s) => s.group.name === base);
    if (owner && id) owner.slot.stackedIds = [...(owner.slot.stackedIds ?? []), id];
  }
  return design;
}

export interface ComposePlan {
  result: ComposeResult;
  /** Phase 1: create missing blocks and the groups of extra stories. */
  create: Op[];
  /** Phase 2 (after phase 1 is saved): geometry, styles, threads, hiding — built from the fresh page. */
  arrange: (fresh: DPage) => Op[];
  /** Story → space after composing; spaces to empty. */
  /** Spaces whose story must be (re)placed: a new story, or new blocks that need its content. */
  placements: { group: string; articleId: string }[];
  unplace: string[];
}

export function planCompose(data: DPage, pool: PoolStory[], m: Measurer, designBoxes: DesignBox[] = []): ComposePlan | null {
  const sp = spaces(data, designBoxes);
  if (!sp.length) return null;
  const { columns: n, gutterMm, margins } = data.page.grid;
  const colW = (data.page.widthMm - margins.left - margins.right - gutterMm * (n - 1)) / n;
  const columns = Array.from({ length: n }, (_, i) => ({ xMm: margins.left + i * (colW + gutterMm), widthMm: colW }));
  const spaceBlocks = new Set(sp.flatMap((s) => s.group.blocks.map((b) => b.id)));
  const autoBlocks = data.blocks.filter((b) => b.content?.slot?.group?.startsWith(AUTO_PREFIX));
  // House-ad fillers from an earlier composition are redrawn — unless an advertisement was put in one.
  const oldFillers = data.blocks.filter((b) => b.type === 'AD_ZONE' && b.content?.props?.['composeFiller'] && !b.media);
  // Colour blocks set behind the stories (Fill columns → background) are not obstacles: stories run over them.
  const obstacles = data.blocks.filter((b) => !b.isHidden && !spaceBlocks.has(b.id) && !autoBlocks.includes(b) && !oldFillers.includes(b) && b.type !== 'RULE' && !(b.type === 'BOX' && b.content?.props?.['background'] === true)).map((b) => ({ xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm }));
  const lead = sp.find((s) => s.slot.lead);
  const leadStory = lead?.slot.storyId;
  // Stories continued onto (or from) this page are never placed here again as fresh stories.
  const continuedHere = new Set(data.blocks.filter((b) => b.content?.continuation?.fromBlockId || b.content?.continuation?.toBlockId).map((b) => b.articleId).filter(Boolean));
  pool = pool.filter((p) => !continuedHere.has(p.id));
  const ordered = [...pool].sort((a, b) => (a.id === leadStory ? -1 : b.id === leadStory ? 1 : 0));
  const contStories = sp.map((x) => x.cont).filter((x): x is ComposeStory => Boolean(x));
  const stories: ComposeStory[] = [...contStories, ...ordered.map((p) => ({ id: p.id, headline: p.headline, deck: p.deck, kicker: p.kicker, byline: p.byline, caption: p.caption, paragraphs: p.paragraphs.map((x) => ({ text: x.text, kind: x.kind })), photo: p.photo, dropCap: Boolean(lead?.group.head?.content?.props?.['dropCap']) && p.id === leadStory }))];
  const secondary = sp.find((s) => !s.slot.lead && s.slot.pattern !== 'side');
  const input: ComposeInput = { lang: data.issue.language, columns, gutterMm, slots: sp.map((s) => s.slot), obstacles, bottomMm: data.page.heightMm - margins.bottom, stories, stackStyles: secondary ? { ...secondary.slot.styles, kicker: null } : null };
  const result = composePage(input, m);
  const byStory = new Map(pool.map((p) => [p.id, p]));

  // ── Phase 1: missing blocks ──
  const create: Op[] = [];
  const roleType: Record<PlacedBlock['role'], string> = { kicker: 'KICKER', headline: 'HEADLINE', deck: 'SUBHEADLINE', byline: 'BYLINE', quote: 'PULL_QUOTE', image: 'IMAGE', caption: 'CAPTION', text1: 'TEXT_FLOW', text2: 'TEXT_FLOW' };
  const roleKey = (s: Space, role: PlacedBlock['role']) => (role === 'text1' || role === 'text2' ? s.keys.body : role === 'image' ? null : role === 'quote' ? (data.typography['pullQuote'] ? 'pullQuote' : null) : s.keys[role as 'kicker'] ?? null);
  /** Blocks of a space by role (text frames in thread order). */
  const roleBlocks = (g: StoryGroup) => {
    const core = g.blocks.filter((b) => !isExtra(b));
    const one = (t: string) => core.find((b) => b.type === t);
    const frames = g.chain.length ? g.chain : core.filter((b) => b.type === 'TEXT_FLOW');
    return { kicker: one('KICKER'), headline: one('HEADLINE'), deck: one('SUBHEADLINE'), byline: one('BYLINE'), quote: one('PULL_QUOTE'), image: one('IMAGE'), caption: one('CAPTION'), text1: frames[0], text2: frames[1] } as Record<PlacedBlock['role'], DBlock | undefined>;
  };
  const name = (group: string, role: string) => `${group}-${role}`.slice(0, 60);
  const usedGroups = new Map<string, ComposedStory>();
  const needsPlacing = new Set<string>();
  let extraN = 0;
  const extraGroups: { story: ComposedStory; group: string; base: Space }[] = [];
  // Extra stories from an earlier composition are kept (same story → same blocks), so composing an
  // unchanged page changes nothing.
  const oldAuto = storyGroups(data).filter((g) => g.name.startsWith(AUTO_PREFIX));
  const oldAutoByStory = new Map(oldAuto.map((g) => [g.blocks.find((b) => b.articleId)?.articleId ?? '', g]));
  const keptAuto = new Set<string>();
  for (const cs of result.stories) {
    const reuse = !cs.group ? oldAutoByStory.get(cs.storyId) : undefined;
    if (cs.group || reuse) {
      const gname = cs.group ?? reuse!.name;
      if (reuse) keptAuto.add(reuse.name);
      usedGroups.set(gname, cs);
      const grp = reuse ?? sp.find((x) => x.group.name === cs.group)!.group;
      const s = sp.find((x) => x.group.name === cs.group) ?? sp.find((x) => x.group.name === cs.baseGroup)!;
      const have = roleBlocks(grp);
      const isCont = cs.storyId.startsWith('cont:');
      if (!isCont && grp.blocks.find((b) => b.articleId)?.articleId !== cs.storyId) needsPlacing.add(gname);
      for (const pb of cs.blocks) {
        if (have[pb.role]) continue;
        if (!isCont) needsPlacing.add(gname);
        const slot = grp.head?.content?.slot ?? { kind: 'secondary', priority: 3, group: gname };
        create.push({ op: 'create', type: roleType[pb.role], name: name(gname, `auto-${pb.role}`), ...pb.rect, styleKey: roleKey(s, pb.role), content: { slot: { ...slot, group: gname }, ...(pb.text ? { text: pb.text } : {}) } });
      }
    } else {
      const base = sp.find((x) => x.group.name === cs.baseGroup)!;
      const group = `${AUTO_PREFIX}${++extraN}-${Math.random().toString(36).slice(2, 6)}`;
      extraGroups.push({ story: cs, group, base });
      needsPlacing.add(group);
      const keys = { ...base.keys, headline: data.typography['headlineSmall'] ? 'headlineSmall' : base.keys.headline };
      for (const pb of cs.blocks) create.push({ op: 'create', type: roleType[pb.role], name: name(group, pb.role), ...pb.rect, styleKey: pb.role === 'image' ? null : pb.role === 'text1' || pb.role === 'text2' ? keys.body : pb.role === 'quote' ? roleKey(base, 'quote') : (keys[pb.role as 'headline'] ?? null), content: { slot: { kind: 'secondary', priority: 8, group }, props: { composeBase: cs.baseGroup }, ...(pb.text ? { text: pb.text } : {}) } });
    }
  }
  // Earlier extra stories are removed (their stories are placed again if they still fit).
  for (const b of autoBlocks) if (!keptAuto.has(b.content?.slot?.group ?? '')) create.push({ op: 'delete', id: b.id });
  // Holes no complete story fits: the paper's own house advertisement (as in any unsold ad space).
  const same = (a: Rect, b: DBlock) => Math.abs(a.xMm - b.xMm) < 0.3 && Math.abs(a.yMm - b.yMm) < 0.3 && Math.abs(a.widthMm - b.widthMm) < 0.3 && Math.abs(a.heightMm - b.heightMm) < 0.3;
  const keptFillers = new Set<string>();
  result.fillers.forEach((f, i) => {
    const old = oldFillers.find((b) => !keptFillers.has(b.id) && same(f, b));
    if (old) keptFillers.add(old.id);
    else create.push({ op: 'create', type: 'AD_ZONE', name: `house-ad-filler-${i + 1}-${Math.random().toString(36).slice(2, 6)}`, ...f, content: { props: { composeFiller: true } } });
  });
  for (const b of oldFillers) if (!keptFillers.has(b.id)) create.push({ op: 'delete', id: b.id });

  // ── Phase 2: arrangement on the fresh page ──
  const arrange = (fresh: DPage): Op[] => {
    const ops: Op[] = [];
    const groups = new Map(storyGroups(fresh).map((g) => [g.name, g]));
    const designOf = new Map(sp.map((x) => [x.group.name, x.design]));
    const apply = (g: StoryGroup, cs: ComposedStory) => {
      const have = roleBlocks(g);
      // Created frames are not yet threaded: thread them in role order.
      const frames = g.blocks.filter((b) => b.type === 'TEXT_FLOW' && !isExtra(b));
      const t1 = have.text1 ?? frames.find((b) => b.name.endsWith('text1')) ?? frames[0];
      const t2 = frames.find((b) => b !== t1 && (b === have.text2 || b.name.endsWith('text2')));
      const byRole: Partial<Record<PlacedBlock['role'], DBlock>> = { ...have, text1: t1, text2: t2 };
      for (const role of ['kicker', 'headline', 'deck', 'byline', 'quote', 'image', 'caption'] as const) if (!byRole[role]) byRole[role] = g.blocks.find((b) => b.type === roleType[role] && !isExtra(b));
      const usedIds = new Set<string>();
      const bodyStyle = cs.blocks.find((b) => b.role === 'text1')?.style;
      for (const pb of cs.blocks) {
        const b = byRole[pb.role];
        if (!b) continue;
        usedIds.add(b.id);
        const props: Record<string, unknown> = { ...(b.content?.props ?? {}) };
        for (const k of ['autoBase', 'autoApplied', 'autoStyle', 'autoBaseStyle', 'autoColumns']) delete props[k];
        if (pb.columns) props['columns'] = pb.columns;
        if (pb.imageFit) props['imageFit'] = pb.imageFit;
        const dz = designOf.get(g.name);
        if (dz) props['composeDesign'] = dz;
        if (g.name.startsWith(AUTO_PREFIX)) props['composeBase'] = cs.baseGroup;
        const patch: Record<string, unknown> = { ...pb.rect, isHidden: false, content: { props, ...(pb.role === 'quote' ? { text: pb.text ?? null } : {}) } };
        const style = pb.role === 'text2' ? bodyStyle : pb.style;
        if (style) patch['style'] = style;
        ops.push({ op: 'update', id: b.id, patch });
      }
      for (const b of g.blocks) if (!usedIds.has(b.id) && !b.isHidden) ops.push({ op: 'update', id: b.id, patch: { isHidden: true } });
      // Threads: text1 → text2 → nothing; unused frames leave the thread. Only links that differ
      // from the page are changed (first released, then set).
      const want = new Map(frames.map((f) => [f.id, f === t1 && t2 && usedIds.has(t2.id) ? t2.id : null]));
      for (const f of frames) if ((f.nextBlockId ?? null) !== want.get(f.id) && f.nextBlockId) links.release.push({ op: 'link', id: f.id, nextId: null });
      for (const f of frames) if ((f.nextBlockId ?? null) !== want.get(f.id) && want.get(f.id)) links.set.push({ op: 'link', id: f.id, nextId: want.get(f.id)! });
    };
    const links = { release: [] as Op[], set: [] as Op[] };
    for (const [gname, cs] of usedGroups) {
      const g = groups.get(gname);
      if (g) apply(g, cs);
    }
    for (const e of extraGroups) {
      const g = groups.get(e.group);
      if (g) apply(g, e.story);
    }
    // Spaces with no story: hidden (the design keeps them, and remembers their arrangement, for later).
    for (const s of sp)
      if (!usedGroups.has(s.group.name))
        for (const b of groups.get(s.group.name)?.blocks ?? []) {
          const props = { ...(b.content?.props ?? {}), composeDesign: s.design };
          ops.push({ op: 'update', id: b.id, patch: { isHidden: true, content: { props } } });
        }
    // Only real changes (an unchanged page gives no operations). Links were already compared.
    const cur = new Map(fresh.blocks.map((b) => [b.id, b]));
    const near = (a: unknown, b: number) => typeof a === 'number' && Math.abs(a - b) < 0.06;
    const real = ops.filter((o) => {
      const b = cur.get(String(o['id']));
      if (!b) return true;
      if (o.op !== 'update') return true;
      const p = o['patch'] as Record<string, unknown>;
      if ('xMm' in p && !(near(p['xMm'], b.xMm) && near(p['yMm'], b.yMm) && near(p['widthMm'], b.widthMm) && near(p['heightMm'], b.heightMm))) return true;
      if ('isHidden' in p && p['isHidden'] !== b.isHidden) return true;
      if ('style' in p && !sameJson(p['style'], b.style?.text ?? null)) return true;
      if ('content' in p && !sameJson((p['content'] as { props?: unknown }).props ?? {}, b.content?.props ?? {})) return true;
      if ('content' in p && 'text' in (p['content'] as object) && ((p['content'] as { text?: string | null }).text ?? null) !== (b.content?.text ?? null)) return true;
      return false;
    });
    // Released links first, then the blocks, then the new links — the service applies them in order.
    return [...links.release, ...real, ...links.set];
  };

  const placements = [...[...usedGroups.entries()].map(([group, cs]) => ({ group, articleId: cs.storyId })), ...extraGroups.map((e) => ({ group: e.group, articleId: e.story.storyId }))].filter((p) => needsPlacing.has(p.group));
  const unplace = sp.filter((s) => !usedGroups.has(s.group.name) && s.slot.storyId && !s.slot.fixed).map((s) => s.group.name);
  void byStory;
  return { result, create, arrange, placements, unplace };
}

/**
 * Composes a page and saves it: new blocks, arrangement, removed and placed stories. Returns the
 * page as saved (null plan = the page has no spaces the composer arranges).
 */
/**
 * Geometry the server accepts: a box squeezed below 2 mm (only possible with extreme text
 * lengths) is set to 2 mm instead of being refused. Never hidden: text that then does not fit is
 * reported as overset (and continued), not lost.
 */
function safeOps(ops: Op[]): Op[] {
  return ops.map((o) => {
    const op = o as Op & { patch?: Record<string, unknown>; heightMm?: number; widthMm?: number };
    if (op.op === 'update' && op.patch) {
      const p = { ...op.patch };
      let tiny = false;
      for (const k of ['heightMm', 'widthMm'] as const) if (typeof p[k] === 'number' && (p[k] as number) < 2) { p[k] = 2; tiny = true; }
      return (tiny ? { ...op, patch: p } : op) as Op;
    }
    if (op.op === 'create') {
      let tiny = false;
      const c = { ...op };
      for (const k of ['heightMm', 'widthMm'] as const) if (typeof c[k] === 'number' && (c[k] as number) < 2) { c[k] = 2; tiny = true; }
      return (tiny ? c : op) as Op;
    }
    return o;
  });
}

export async function applyComposition(issueId: string, d: DPage, m: Measurer, api: <T>(path: string, init?: RequestInit) => Promise<T>, debug = false): Promise<{ page: DPage; plan: ComposePlan | null; changed: boolean }> {
  const res = await api<{ stories: PoolStory[]; design?: DesignBox[] }>(`/newspapers/${issueId}/pages/${d.page.pageNumber}/compose-pool`);
  const plan = planCompose(d, res.stories, m, res.design ?? []);
  if (!plan) return { page: d, plan: null, changed: false };
  let cur = d;
  const save = async (ops: Op[]) => {
    if (!ops.length) return;
    cur = await api<DPage>(`/newspapers/${issueId}/pages/${cur.page.pageNumber}`, { method: 'PATCH', body: JSON.stringify({ expectedRevision: cur.page.revision, ops: safeOps(ops) }) });
  };
  const arrangeNow = plan.arrange(cur);
  if (debug) console.log('COMPOSE', JSON.stringify({ create: plan.create, arrange: arrangeNow, placements: plan.placements, unplace: plan.unplace, stories: plan.result.stories.map((x) => ({ id: x.storyId, g: x.group, blocks: x.blocks })) }));
  if (!plan.create.length && !plan.placements.length && !plan.unplace.length && !arrangeNow.length) {
    const fitted = await fitTheRest(issueId, d, plan, m, api);
    return { page: fitted, plan, changed: fitted !== d };
  }
  await api(`/newspapers/${issueId}/pages/${d.page.pageNumber}/auto-backup`, { method: 'POST', body: JSON.stringify(backupOfPage(d)) });
  await save(plan.create);
  await save(plan.arrange(cur));
  for (const group of plan.unplace) cur = await api<DPage>(`/newspapers/${issueId}/pages/${cur.page.pageNumber}/unplace`, { method: 'POST', body: JSON.stringify({ group, expectedRevision: cur.page.revision }) });
  for (const p of plan.placements) cur = await api<DPage>(`/newspapers/${issueId}/pages/${cur.page.pageNumber}/place`, { method: 'POST', body: JSON.stringify({ group: p.group, articleId: p.articleId, expectedRevision: cur.page.revision }) });
  return { page: await fitTheRest(issueId, cur, plan, m, api), plan, changed: true };
}

/** Stories in spaces the composer does not arrange (opinion, features, continued stories): fitted in place. */
export function restFits(d: DPage, plan: ComposePlan | null, m: Measurer): StoryFit[] {
  const composed = new Set(plan ? plan.result.stories.map((x) => x.group).filter(Boolean) as string[] : []);
  return storyGroups(d).filter((g) => hasStory(g) && !composed.has(g.name) && !g.name.startsWith(AUTO_PREFIX)).map((g) => fitStory(d, g, m, { extraPhotos: 'none' }));
}
async function fitTheRest(issueId: string, d: DPage, plan: ComposePlan, m: Measurer, api: <T>(path: string, init?: RequestInit) => Promise<T>): Promise<DPage> {
  const ops = restFits(d, plan, m).flatMap((f) => f.ops);
  if (!ops.length) return d;
  return api<DPage>(`/newspapers/${issueId}/pages/${d.page.pageNumber}`, { method: 'PATCH', body: JSON.stringify({ expectedRevision: d.page.revision, ops: safeOps(ops) }) });
}
