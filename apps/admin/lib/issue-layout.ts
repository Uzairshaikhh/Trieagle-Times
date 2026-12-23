/**
 * Lays out a whole issue without a person: every page in order, each story fitted in its own
 * space (the text keeps the design's size and spacing), and a story that does not fit is continued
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
   * Composes a page like the designer's Auto mode: each story stays in its space when it fits
   * completely (the English page's arrangement); a space whose Hindi story no longer fits gets
   * another approved Hindi story that fits completely — never an overset or empty space. Columns
   * are filled, spare room used, holes given to the paper's own house ad. Text typed straight onto
   * the page, briefs, opinion and other fixed parts are left as designed (and fitted).
   */
  const composeOne = async (d: DPage, m: Measurer) => {
    const c = await applyComposition(issueId, d, m, api);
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
  /** Lines over for a label, or for a stand-alone text frame (all its paragraphs, in its columns). */
  const overBy = (b: DPage['blocks'][number], st: ReturnType<typeof styleFor>, m: Measurer, lang: DPage['issue']['language']) => {
    if (b.type !== 'TEXT_FLOW') return checkBlock(String(b.content?.text ?? b.content?.props?.['text'] ?? ''), st, { widthMm: b.widthMm, heightMm: b.heightMm }, m, lang).overflowLines;
    const cols = Math.max(1, Number(b.content?.props?.['columns'] ?? 1) || 1);
    const w = (b.widthMm - 4 * (cols - 1)) / cols;
    const lines = (b.content?.paragraphs ?? []).reduce((n, p) => n + checkBlock(p.text, st, { widthMm: w, heightMm: 1e6 }, m, lang).lines, 0);
    return Math.max(0, lines - cols * Math.floor((b.heightMm * (72 / 25.4) + 0.01) / st.leadingPt));
  };
  const fitLabels = async (n: number) => {
    const d = await getPage(n);
    const m = await measurerFor(d);
    const ops: unknown[] = [];
    // Story spaces are fitted by the composer; here: labels anywhere, and stand-alone text frames.
    const standalone = (b: DPage['blocks'][number]) => b.type === 'TEXT_FLOW' && !b.content?.slot?.group && (b.content?.paragraphs?.length ?? 0) > 0 && !b.content?.continuation && !d.blocks.some((o) => o.nextBlockId === b.id) && !b.nextBlockId;
    for (const b of d.blocks) {
      if (b.isHidden || !(LABELS.has(b.type) || standalone(b))) continue;
      if (b.type !== 'TEXT_FLOW' && !String(b.content?.text ?? b.content?.props?.['text'] ?? '').trim()) continue;
      const st = styleFor(b, d.typography);
      if (!overBy(b, st, m, d.issue.language)) continue;
      for (let size = st.fontSizePt - 0.5; size >= st.fontSizePt * (2 / 3); size -= 0.5) {
        const trial = { ...st, fontSizePt: size, leadingPt: Math.round(st.leadingPt * (size / st.fontSizePt) * 100) / 100 };
        if (!overBy(b, trial, m, d.issue.language)) {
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

  for (let n = 1; n <= (await pageCount()); n++) {
    onStep?.(`Fitting page ${n}…`);
    const { need } = await fitOne(n);
    await fitLabels(n);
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
