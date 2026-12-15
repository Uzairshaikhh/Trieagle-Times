/**
 * Lays out a whole issue without a person: every page in order, each story fitted in its own
 * space (tightened within the design's limits), and a story that still does not fit continued
 * on a later page with a free story space — or on a page added at the end. Same rules and the
 * same text measuring as the designer's "Balance newspaper". Used by the automatic Hindi edition
 * (run in the server's own browser).
 */
import { checkBlock, type Measurer } from '@trieagle/layout-engine';
import { fitPage, fitStory, hasStory, storyGroups } from './auto-layout';
import { applyComposition, restFits } from './compose-page';
import { styleFor, type DPage } from './designer';

export type LayoutApi = <T>(path: string, init?: RequestInit) => Promise<T>;
export interface LayoutReport {
  pages: number;
  continued: string[];
  problems: { page: number; message: string; block?: string }[];
}

const NO_ROOM = 'NO_FREE_SPACE';

export async function layoutIssue(issueId: string, api: LayoutApi, measurerFor: (d: DPage) => Promise<Measurer>, onStep?: (text: string) => void): Promise<LayoutReport> {
  const report: LayoutReport = { pages: 0, continued: [], problems: [] };
  let originalPages = Infinity;
  const pageCount = async () => (await api<{ pageCount: number }>(`/newspapers/${issueId}`)).pageCount;
  const getPage = (n: number) => api<DPage>(`/newspapers/${issueId}/pages/${n}`);
  const tidy = (ops: unknown[]) =>
    ops.map((o) => {
      const op = o as { op: string; patch?: Record<string, unknown> };
      if (op.op !== 'update' || !op.patch) return o;
      const p = { ...op.patch };
      let tiny = false;
      for (const k of ['heightMm', 'widthMm']) if (typeof p[k] === 'number' && (p[k] as number) < 2) { p[k] = 2; tiny = true; }
      return tiny ? { ...op, patch: p } : o;
    });
  const save = async (d: DPage, ops: unknown[]) => (ops.length ? api<DPage>(`/newspapers/${issueId}/pages/${d.page.pageNumber}`, { method: 'PATCH', body: JSON.stringify({ expectedRevision: d.page.revision, ops: tidy(ops) }) }) : d);

  /**
   * Composes a page like the designer's Auto mode, with ONLY the stories already on it (the
   * English page's stories): complete stories, columns filled, spare room used, holes given to
   * the paper's own house ad. Pages with text typed straight onto the page are only fitted.
   * A page added for the longer Hindi text (it has no English page) is filled like a new page in
   * the designer: with further approved Hindi stories that fit completely, never left empty.
   */
  const composeOne = async (d: DPage, m: Measurer) => {
    const groups = storyGroups(d).filter(hasStory);
    if (groups.some((g) => !g.blocks.some((b) => b.articleId) && !g.head?.content?.continuation?.fromBlockId)) return null;
    const own = new Set(d.blocks.map((b) => b.articleId).filter((x): x is string => Boolean(x)));
    const added = d.page.pageNumber > originalPages;
    const ownApi: LayoutApi = async <T,>(path: string, init?: RequestInit) => {
      const r = await api<T>(path, init);
      if (path.endsWith('/compose-pool') && !added) {
        const pool = r as unknown as { stories: { id: string }[] };
        return { ...pool, stories: pool.stories.filter((s) => own.has(s.id)) } as T;
      }
      return r;
    };
    const c = await applyComposition(issueId, d, m, ownApi);
    if (!c.plan) return null;
    const fits = [...storyGroups(c.page).filter((g) => hasStory(g) && c.plan!.result.stories.some((x) => x.group === g.name)).map((g) => fitStory(c.page, g, m, { extraPhotos: 'none' })), ...restFits(c.page, c.plan, m)];
    return { d: c.page, need: fits.filter((f) => f.needsContinuation).map((f) => f.group.name) };
  };

  /** Fits every story of a page in its own space; returns the stories that still need more room. */
  const fitOne = async (n: number) => {
    const d = await getPage(n);
    const m = await measurerFor(d);
    const composed = await composeOne(d, m);
    if (composed) return composed;
    const r = fitPage(d, m);
    const saved = await save(d, r.ops);
    return { d: saved, need: r.fits.filter((f) => f.needsContinuation).map((f) => f.group.name) };
  };

  /**
   * Labels and other one-off text boxes outside story spaces (section labels, box titles…): a
   * translation that runs longer than its box is set a little smaller — down to two thirds of
   * the design size, never less — so nothing runs beyond its frame.
   */
  const LABELS = new Set(['SECTION_LABEL', 'KICKER', 'HEADLINE', 'SUBHEADLINE', 'BYLINE', 'CAPTION', 'PULL_QUOTE']);
  const fitLabels = async (n: number) => {
    const d = await getPage(n);
    const m = await measurerFor(d);
    const ops: unknown[] = [];
    for (const b of d.blocks) {
      if (b.isHidden || !LABELS.has(b.type) || b.content?.slot?.group) continue;
      const text = String(b.content?.text ?? b.content?.props?.['text'] ?? '');
      if (!text.trim()) continue;
      const st = styleFor(b, d.typography);
      const box = { widthMm: b.widthMm, heightMm: b.heightMm };
      if (!checkBlock(text, st, box, m, d.issue.language).overflowLines) continue;
      for (let size = st.fontSizePt - 0.5; size >= st.fontSizePt * (2 / 3); size -= 0.5) {
        const trial = { ...st, fontSizePt: size, leadingPt: Math.round(st.leadingPt * (size / st.fontSizePt) * 100) / 100 };
        if (!checkBlock(text, trial, box, m, d.issue.language).overflowLines) {
          ops.push({ op: 'update', id: b.id, patch: { style: { ...(b.style ?? {}), text: trial } } });
          break;
        }
      }
    }
    if (ops.length) await save(d, ops);
  };

  /** Continues a story from page `from`, hop by hop, adding a page at the end when no page has room. */
  const continueFrom = async (from: number, group: string) => {
    const hops: number[] = [];
    let addedFor = false;
    for (let guard = 0; guard < 12; guard++) {
      const d = await getPage(from);
      const g = storyGroups(d).find((x) => x.name === group);
      if (!g?.head) return hops;
      const m = await measurerFor(d);
      const f = fitStory(d, g, m, { forContinuation: true });
      if (!f.result.split) return hops;
      const fitted = await save(d, f.ops);
      let res: { page: DPage; targetPage: number };
      try {
        res = await api(`/newspapers/${issueId}/pages/${from}/continue`, { method: 'POST', body: JSON.stringify({ group, expectedRevision: fitted.page.revision, paragraph: f.result.split.paragraph, offset: f.result.split.offset }) });
      } catch (e) {
        if ((e as { code?: string }).code !== NO_ROOM || addedFor) throw e;
        // No later page has a free story space: add one page at the end (same design) and try again.
        const count = await pageCount();
        await api(`/newspapers/${issueId}/pages`, { method: 'POST', body: JSON.stringify({ count: 1, after: count, kind: 'design' }) });
        addedFor = true;
        continue;
      }
      addedFor = false;
      hops.push(res.targetPage);
      const headId = storyGroups(res.page).find((x) => x.name === group)?.head?.id;
      const next = await fitOne(res.targetPage);
      const nextGroup = storyGroups(next.d).find((x) => x.head?.content?.continuation?.fromBlockId === headId);
      if (!nextGroup || !next.need.includes(nextGroup.name)) return hops;
      from = res.targetPage;
      group = nextGroup.name;
    }
    return hops;
  };

  originalPages = await pageCount();
  for (let n = 1; n <= (await pageCount()); n++) {
    onStep?.(`Fitting page ${n}…`);
    await fitLabels(n);
    const { need } = await fitOne(n);
    report.pages++;
    for (const group of need) {
      onStep?.(`Continuing “${group}” from page ${n}…`);
      const hops = await continueFrom(n, group);
      if (hops.length) report.continued.push(`p. ${n} → p. ${hops.join(' → p. ')}`);
      else report.problems.push({ page: n, block: group, message: `“${group}” does not fit and could not be continued.` });
    }
  }
  return report;
}
