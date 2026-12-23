'use client';

import Link from 'next/link';
import { use, useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Badge, Button, Field, ThemeToggle, cx } from '@trieagle/ui';
import { MediaPicker, type MediaItem } from '@/components/MediaPicker';
import { Drawer, Notice, StatusBadge } from '@/components/Kit';
import { PageCanvas, pageProblems, usePageLayout, type BlockLayout } from '@/components/designer/PageCanvas';
import { DomMeasurer } from '@trieagle/layout-engine';
import { backupOf, fitPage, fitStory, hasStory, loadDesignFonts, resetOps, sameJson, storyGroups } from '@/lib/auto-layout';
import { applyComposition, restFits } from '@/lib/compose-page';
import { relayoutColumns } from '@/lib/relayout-columns';
import { FillColumns, type FillCreate } from '@/components/designer/FillColumns';
import { IconControls, IconPicker, iconWidth, type IconSettings } from '@/components/designer/IconPicker';
import { uploadMedia } from '@/components/MediaPicker';
import { api, ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { BLOCK_LABEL, PX_PER_MM, effectivePpi, styleFor, type DBlock, type DPage } from '@/lib/designer';
import { errorMessage } from '@/lib/use-api';
import { FONT_LIBRARY, TEXT_COLOURS, fontInfo, nearestWeight } from '@trieagle/template-schema';
import { resolveColor } from '@trieagle/layout-engine';
import { PAGE_PURPOSES } from '@trieagle/shared';

type Op = Record<string, unknown> & { op: 'update' | 'create' | 'delete' | 'link' };
interface Story { id: string; headline: string; status: string; wordCount: number; hasPhoto: boolean; onPages: number[] }
const GEO = ['xMm', 'yMm', 'widthMm', 'heightMm'] as const;
const r2 = (n: number) => Math.round(n * 2) / 2; // 0.5 mm steps

export default function DesignerPage({ params }: { params: Promise<{ id: string; n: string }> }) {
  const { id, n } = use(params);
  const pageNo = Number(n);
  const { can } = useAuth();
  const canEdit = can('designer.use') && can('issues.update');
  const canProtected = can('designer.edit_protected_zones');
  const [data, setData] = useState<DPage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.55);
  const [guides, setGuides] = useState(true);
  const [refOpacity, setRefOpacity] = useState(0);
  const [snap, setSnap] = useState(true);
  const [status, setStatus] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const undo = useRef<Op[][]>([]);
  const redo = useRef<Op[][]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const dataRef = useRef<DPage | null>(null);
  dataRef.current = data;
  const { layout, ready, done } = usePageLayout(data);

  const load = useCallback(async () => {
    try {
      setData(await api<DPage>(`/newspapers/${id}/pages/${pageNo}`));
      setConflict(false);
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, [id, pageNo]);
  useEffect(() => {
    undo.current = [];
    redo.current = [];
    setSelectedId(null);
    void load();
  }, [load]);

  const editable = Boolean(data?.issue.editable && canEdit);
  const sel = data?.blocks.find((b) => b.id === selectedId) ?? null;

  /** Sends operations in order; every save names the revision it was based on. */
  const send = useCallback(
    (ops: Op[], inverse: Op[] | null, history: 'undo' | 'redo' | 'new' = 'new') => {
      const job = queue.current.then(async () => {
        const cur = dataRef.current;
        if (!cur) return;
        setSaving(true);
        try {
          const next = await api<DPage>(`/newspapers/${id}/pages/${pageNo}`, { method: 'PATCH', body: JSON.stringify({ expectedRevision: cur.page.revision, ops }) });
          setData(next);
          dataRef.current = next;
          if (inverse) {
            if (history === 'undo') redo.current.push(inverse);
            else {
              undo.current.push(inverse);
              if (history === 'new') redo.current = [];
            }
          }
          setStatus(null);
        } catch (e) {
          if (e instanceof ApiError && e.code === 'REVISION_CONFLICT') setConflict(true);
          else setStatus({ tone: 'error', text: errorMessage(e) });
          await load();
        } finally {
          setSaving(false);
        }
      });
      queue.current = job.catch(() => {});
      return job;
    },
    [id, pageNo, load],
  );

  const update = useCallback(
    (b: DBlock, patch: Partial<Pick<DBlock, 'xMm' | 'yMm' | 'widthMm' | 'heightMm' | 'isLocked' | 'isHidden' | 'name' | 'zIndex'>> & { content?: Record<string, unknown>; style?: Record<string, unknown>; mediaId?: string | null }) => {
      const before: Record<string, unknown> = {};
      for (const k of Object.keys(patch)) {
        if (k === 'content') before[k] = Object.fromEntries(Object.keys(patch.content!).map((c) => [c, (b.content as Record<string, unknown> | null)?.[c] ?? null]));
        else if (k === 'style') before[k] = Object.fromEntries(Object.keys(patch.style!).map((c) => [c, (b.style?.text as Record<string, unknown> | null)?.[c]]).filter(([, v]) => v !== undefined));
        else if (k === 'mediaId') before[k] = b.media?.id ?? null;
        else before[k] = (b as unknown as Record<string, unknown>)[k];
      }
      return send([{ op: 'update', id: b.id, patch }], [{ op: 'update', id: b.id, patch: before }]);
    },
    [send],
  );

  // ── Automatic layout ──
  const measurerRef = useRef<DomMeasurer | null>(null);
  const [autoBusy, setAutoBusy] = useState<string | null>(null);
  /** A continuation chain that ran out of free story spaces: the page and space it stopped at. */
  const [needPage, setNeedPage] = useState<{ page: number; group: string; label: string } | null>(null);
  const measurerFor = useCallback(async (d: DPage) => {
    await loadDesignFonts(d);
    measurerRef.current ??= new DomMeasurer(document, d.palette);
    return measurerRef.current;
  }, []);
  const backup = useCallback((d: DPage) => api(`/newspapers/${id}/pages/${d.page.pageNumber}/auto-backup`, { method: 'POST', body: JSON.stringify(backupOf(d)) }), [id]);

  /** Fits and saves the stories of another page (continuations, Balance newspaper). */
  const fitOtherPage = useCallback(
    async (n: number) => {
      if (n === pageNo) await queue.current;
      const d = await api<DPage>(`/newspapers/${id}/pages/${n}`);
      // The page open in the designer always shows (and edits) the latest saved version.
      const adopt = (x: DPage) => {
        if (n !== pageNo) return;
        setData(x);
        dataRef.current = x;
      };
      adopt(d);
      if (d.page.autoLayout === false) return { d, fits: [], manual: true };
      const m = await measurerFor(d);
      // Auto mode: the page is composed (a continuation arriving here takes its place among the stories).
      const composed = await applyComposition(id, d, m, api);
      if (composed.plan) {
        adopt(composed.page);
        // Continuation chains read the fits: composed stories (incl. continued parts) and the rest.
        const composedFits = storyGroups(composed.page).filter((g) => hasStory(g) && composed.plan!.result.stories.some((x) => x.group === g.name)).map((g) => fitStory(composed.page, g, m, { extraPhotos: 'none' }));
        return { d: composed.page, fits: [...composedFits, ...restFits(composed.page, composed.plan, m)], manual: false };
      }
      const r = fitPage(d, m);
      if (!r.ops.length) return { d, fits: r.fits, manual: false };
      await backup(d);
      const next = await api<DPage>(`/newspapers/${id}/pages/${n}`, { method: 'PATCH', body: JSON.stringify({ expectedRevision: d.page.revision, ops: r.ops }) });
      adopt(next);
      return { d: next, fits: r.fits, manual: false };
    },
    [id, pageNo, measurerFor, backup],
  );

  /** "Auto fit article": one story space. `base` = page data just returned by the server (after placing). */
  /** After a save that created blocks (extra photos), undo also removes them. */
  const undoCreated = useCallback((ops: Op[]) => {
    const names = ops.filter((o) => o.op === 'create').map((o) => String(o.name));
    if (!names.length) return;
    const created = (dataRef.current?.blocks ?? []).filter((b) => names.includes(b.name)).map((b) => ({ op: 'delete', id: b.id }) as Op);
    const last = undo.current[undo.current.length - 1];
    if (last && created.length) last.unshift(...created);
  }, []);

  const autoFit = useCallback(
    async (groupName: string, base?: DPage, silent = false, extraPhotos: 'auto' | 'force' | 'none' = 'auto') => {
      await queue.current;
      const d = base ?? dataRef.current;
      if (!d) return null;
      if (base) dataRef.current = base;
      const g = storyGroups(d).find((x) => x.name === groupName);
      if (!g || !hasStory(g)) return null;
      setAutoBusy('Fitting the story…');
      try {
        const m = await measurerFor(d);
        const f = fitStory(d, g, m, { extraPhotos });
        if (f.ops.length) {
          await backup(d);
          await send(f.ops, f.inverse);
          undoCreated(f.ops);
        }
        const extrasNote = f.extrasPlaced ? `${f.extrasPlaced} more photo${f.extrasPlaced === 1 ? '' : 's'} from the article placed in the room the story leaves.` : extraPhotos === 'force' ? 'Not enough room for the extra photos without pushing text off the page.' : '';
        const msg = [f.ops.length ? 'Story fitted to its space.' : 'The story already fits its space.', extrasNote, ...f.result.notes].filter(Boolean).join(' ');
        if (!silent || f.needsContinuation) setStatus({ tone: f.needsContinuation ? 'info' : 'success', text: f.needsContinuation ? `${msg} Use “Continue article” to carry the rest to another page.` : msg });
        return f;
      } finally {
        setAutoBusy(null);
      }
    },
    [measurerFor, backup, send, undoCreated],
  );

  /** "Auto layout page": every story on the page. */
  const autoLayoutPage = useCallback(async () => {
    await queue.current;
    const d = dataRef.current;
    if (!d) return;
    setAutoBusy('Laying out the page…');
    try {
      const m = await measurerFor(d);
      const r = fitPage(d, m);
      if (r.ops.length) {
        await backup(d);
        await send(r.ops, r.inverse);
        undoCreated(r.ops);
      }
      const longOnes = r.fits.filter((f) => f.needsContinuation).map((f) => `“${f.group.name}”`);
      setStatus({ tone: longOnes.length ? 'info' : 'success', text: `${r.fits.length} stor${r.fits.length === 1 ? 'y' : 'ies'} laid out.${longOnes.length ? ` Too long for its space (the text keeps its size): ${longOnes.join(', ')} — use Continue article (or Balance newspaper).` : ''}` });
    } finally {
      setAutoBusy(null);
    }
  }, [measurerFor, backup, send, undoCreated]);

  /**
   * Continues one story from page `n` (any page): lays it out in its design type, carries the rest
   * to the next free story space, fits that page — and repeats while the rest still does not fit.
   */
  const continueChain = useCallback(
    async (n: number, groupName: string, targetPage?: number) => {
      const hops: number[] = [];
      let from = n;
      let group = groupName;
      let want = targetPage;
      for (let guard = 0; guard < 12; guard++) {
        const d = from === pageNo ? (await queue.current, dataRef.current!) : await api<DPage>(`/newspapers/${id}/pages/${from}`);
        const g = storyGroups(d).find((x) => x.name === group);
        if (!g?.head) break;
        const m = await measurerFor(d);
        const f = fitStory(d, g, m, { forContinuation: true });
        if (!f.result.split) break;
        await backup(d);
        let rev = d.page.revision;
        if (f.ops.length) {
          if (from === pageNo) {
            await send(f.ops, f.inverse);
            rev = dataRef.current!.page.revision;
          } else rev = (await api<DPage>(`/newspapers/${id}/pages/${from}`, { method: 'PATCH', body: JSON.stringify({ expectedRevision: rev, ops: f.ops }) })).page.revision;
        }
        let res: { page: DPage; targetPage: number };
        try {
          res = await api<{ page: DPage; targetPage: number }>(`/newspapers/${id}/pages/${from}/continue`, { method: 'POST', body: JSON.stringify({ group, expectedRevision: rev, paragraph: f.result.split.paragraph, offset: f.result.split.offset, ...(want ? { targetPage: want } : {}) }) });
        } catch (e) {
          if (e instanceof ApiError && e.code === 'NO_FREE_SPACE') return { hops, noRoom: true, at: { page: from, group } };
          throw e;
        }
        if (from === pageNo) {
          setData(res.page);
          dataRef.current = res.page;
        }
        hops.push(res.targetPage);
        want = undefined;
        // Fit the continuation page; if the rest still does not fit there, continue from it.
        const fitted = await fitOtherPage(res.targetPage);
        const headId = storyGroups(res.page).find((x) => x.name === group)?.head?.id;
        const next = fitted.fits.find((x) => x.group.head?.content?.continuation?.fromBlockId === headId);
        if (!next?.needsContinuation) break;
        from = res.targetPage;
        group = next.group.name;
      }
      return { hops, noRoom: false, at: null };
    },
    [id, pageNo, measurerFor, backup, send, fitOtherPage],
  );

  /** "Continue article" button. */
  const continueArticle = useCallback(
    async (groupName: string, targetPage?: number, fromPage = pageNo) => {
      setAutoBusy('Continuing the story…');
      setNeedPage(null);
      try {
        const { hops, noRoom, at } = await continueChain(fromPage, groupName, targetPage);
        if (noRoom) setNeedPage({ page: at?.page ?? fromPage, group: at?.group ?? groupName, label: groupName });
        if (!hops.length && !noRoom) setStatus({ tone: 'success', text: 'The whole story fits on this page; nothing to continue.' });
        else if (hops.length) setStatus({ tone: noRoom ? 'info' : 'success', text: `Story continued on page ${hops.join(', then page ')}, with “Continued on page …” and “Continued from page …” lines.${noRoom ? ' The rest still needs a page with a free story space.' : ' The split follows any later change on this page.'}` });
      } catch (e) {
        if (e instanceof ApiError && e.code === 'NO_FREE_SPACE') setNeedPage({ page: fromPage, group: groupName, label: groupName });
        else setStatus({ tone: 'error', text: errorMessage(e) });
      } finally {
        await load();
        setAutoBusy(null);
      }
    },
    [pageNo, continueChain, load],
  );

  const addPageAndContinue = useCallback(
    async (np: { page: number; group: string }) => {
      const d = dataRef.current;
      if (!d) return;
      try {
        await api(`/newspapers/${id}/pages`, { method: 'POST', body: JSON.stringify({ count: 1, after: d.issue.pageCount, kind: 'design' }) });
        await load();
        // Continue from where the chain stopped (possibly a later page), onto the new last page.
        await continueArticle(np.group, (d.issue.pageCount ?? 0) + 1, np.page);
      } catch (e) {
        setStatus({ tone: 'error', text: errorMessage(e) });
      }
    },
    [id, load, continueArticle],
  );

  const stopContinuation = useCallback(
    async (groupName: string) => {
      await queue.current;
      const d = dataRef.current;
      if (!d) return;
      try {
        const next = await api<DPage>(`/newspapers/${id}/pages/${pageNo}/stop-continuation`, { method: 'POST', body: JSON.stringify({ group: groupName, expectedRevision: d.page.revision }) });
        setData(next);
        dataRef.current = next;
        await autoFit(groupName, next, true);
        setStatus({ tone: 'success', text: 'Continuation removed; the story was fitted on this page again.' });
      } catch (e) {
        setStatus({ tone: 'error', text: errorMessage(e) });
      }
    },
    [id, pageNo, autoFit],
  );

  const resetAuto = useCallback(async () => {
    await queue.current;
    const d = dataRef.current;
    if (!d?.page.autoBackup) return;
    const r = resetOps(d);
    if (!r.ops.length) return setStatus({ tone: 'info', text: 'The page already matches the layout from before the automatic layout.' });
    await send(r.ops, r.inverse);
    setStatus({ tone: 'success', text: `Layout restored to how it was before the last automatic layout (${new Date(d.page.autoBackup.at).toLocaleTimeString('en-IN')}). Undo brings the automatic layout back.` });
  }, [send]);

  const setAutoMode = useCallback(
    async (on: boolean) => {
      const next = await api<DPage>(`/newspapers/${id}/pages/${pageNo}/auto-mode`, { method: 'PUT', body: JSON.stringify({ on }) });
      setData(next);
      setStatus({ tone: 'info', text: on ? 'Automatic mode: stories are fitted as soon as they are placed or changed.' : 'Manual mode: nothing is fitted automatically; the buttons still work when you click them.' });
    },
    [id, pageNo],
  );

  /** "Balance newspaper": every page in order — fit all stories, continue what does not fit, keep continuations in step. */
  const balance = useCallback(async () => {
    const d0 = dataRef.current;
    if (!d0) return;
    setAutoBusy('Balancing the newspaper…');
    const report = { pages: 0, manual: [] as number[], continued: [] as string[], noRoom: [] as string[] };
    try {
      for (let n = 1; n <= d0.issue.pageCount; n++) {
        setAutoBusy(`Balancing the newspaper… page ${n} of ${d0.issue.pageCount}`);
        const r = await fitOtherPage(n);
        if (r.manual) {
          report.manual.push(n);
          continue;
        }
        report.pages++;
        for (const f of r.fits.filter((x) => x.needsContinuation)) {
          const { hops, noRoom } = await continueChain(n, f.group.name);
          if (hops.length) report.continued.push(`p. ${n} → p. ${hops.join(' → p. ')}`);
          if (noRoom) report.noRoom.push(`p. ${hops[hops.length - 1] ?? n} “${f.group.name}”`);
        }
      }
      await load();
      setStatus({
        tone: report.noRoom.length ? 'info' : 'success',
        text: `Balanced ${report.pages} page${report.pages === 1 ? '' : 's'}.${report.continued.length ? ` Continued: ${report.continued.join(', ')}.` : ''}${report.manual.length ? ` Pages in manual mode left as they are: ${report.manual.join(', ')}.` : ''}${report.noRoom.length ? ` No free story space after ${report.noRoom.join(', ')} — add a page and balance again.` : ''}`,
      });
    } catch (e) {
      setStatus({ tone: 'error', text: errorMessage(e) });
      await load();
    } finally {
      setAutoBusy(null);
    }
  }, [fitOtherPage, continueChain, load]);

  /**
   * Compose the whole page: the lead story complete (text beside and under its photo), then the
   * remaining spaces with the best approved stories that fit completely. Runs by itself in Auto
   * mode (page opened, story placed or removed); `quiet` = no message when nothing changed.
   * Returns null when the page has no spaces the composer arranges (then single-story fitting applies).
   */
  const composing = useRef(false);
  const composeJob = useCallback(
    async (quiet: boolean): Promise<boolean | null> => {
      if (composing.current) return false;
      const d = dataRef.current;
      if (!d || !d.issue.editable) return false;
      composing.current = true;
      if (!quiet) setStatus(null);
      setAutoBusy('Composing the page…');
      try {
        const m = await measurerFor(d);
        const r = await applyComposition(id, d, m, api, Boolean((window as unknown as { __composeDebug?: boolean }).__composeDebug));
        const plan = r.plan;
        if (!plan) {
          if (!quiet) setStatus({ tone: 'info', text: 'This page has no story spaces that are arranged automatically (fixed or continued stories only).' });
          return null;
        }
        if (!r.changed) {
          if (!quiet) setStatus({ tone: 'success', text: ['The page is already composed.', ...plan.result.notes].join(' ') });
          return false;
        }
        const cur = r.page;
        setData(cur);
        dataRef.current = cur;
        undo.current = [];
        redo.current = [];
        const n = plan.result.stories.length;
        const cont = plan.result.stories.some((x) => x.overflowLines > 0);
        setStatus({ tone: cont ? 'info' : 'success', text: [`Page composed: ${n} stor${n === 1 ? 'y' : 'ies'} placed in full.`, ...plan.result.notes].join(' ') });
        return true;
      } catch (e) {
        setStatus({ tone: 'error', text: errorMessage(e) });
        await load();
        return false;
      } finally {
        composing.current = false;
        setAutoBusy(null);
      }
    },
    [id, measurerFor, backup, load],
  );
  const composeNow = useCallback(
    (quiet = false): Promise<boolean | null> => {
      // Runs in the same queue as the editor's own changes: edits made meanwhile wait, never clash.
      const job = queue.current.then(() => composeJob(quiet));
      queue.current = job.catch(() => {});
      return job;
    },
    [composeJob],
  );

  /** Automatic mode: compose the page as soon as a story is placed, written or removed. */
  const afterStoryChange = useCallback(
    (groupName: string, d: DPage) => {
      if (d.page.autoLayout === false) return;
      dataRef.current = d;
      void composeNow(true).then((r) => {
        if (r === null) void autoFit(groupName, d, true);
      });
    },
    [autoFit, composeNow],
  );

  /** After the page's columns changed and its elements moved to the new grid: show it, and in Auto mode compose it again. */
  const relaid = useCallback(
    (d: DPage) => {
      dataRef.current = d;
      setData(d);
      undo.current = [];
      redo.current = [];
      if (d.page.autoLayout !== false) void composeNow(true);
    },
    [composeNow],
  );

  /** Automatic mode: when an advertisement space is deleted, the page is composed again so its stories use the room. */
  const adRemoved = useCallback(() => {
    if (dataRef.current?.page.autoLayout === false) return;
    void composeNow(true);
  }, [composeNow]);

  // Automatic mode: a page with at least one story is composed by itself when it is opened (nothing
  // changes if it already is). An empty page waits for the editor's first story.
  const composedOnOpen = useRef<string | null>(null);
  useEffect(() => {
    if (!data || !ready || !editable || data.page.autoLayout === false) return;
    if (composedOnOpen.current === data.page.id) return;
    composedOnOpen.current = data.page.id;
    if (!data.blocks.some((b) => b.articleId && !b.isHidden)) return;
    void composeNow(true);
  }, [data, ready, editable, composeNow]);

  // A continued story's split always follows this page's layout (also after manual edits).
  const lastSync = useRef('');
  useEffect(() => {
    if (!editable || !data || !done) return;
    const ops: Op[] = [];
    for (const b of data.blocks) {
      const c = b.content?.continuation;
      const l = layout.get(b.id);
      if (!c?.toBlockId || b.jump?.broken || l?.kind !== 'flow' || !l.split) continue;
      if (!sameJson(c.split ?? null, l.split)) ops.push({ op: 'update', id: b.id, patch: { content: { continuation: { ...c, split: l.split } } } });
    }
    const key = JSON.stringify(ops);
    // Never repeat the same update (guards against a loop if the server cannot store it).
    if (ops.length && key !== lastSync.current) {
      lastSync.current = key;
      void send(ops, null);
    }
  }, [editable, data, done, layout, send]);

  // ── Dragging and resizing ──
  const drag = useRef<{ id: string; mode: 'move' | 'resize'; sx: number; sy: number; orig: DBlock } | null>(null);
  /** Selects a block and scrolls the page so it is in the middle of the screen. */
  const showBlock = (blockId: string, name?: string) => {
    setSelectedId(blockId);
    const n = name ?? dataRef.current?.blocks.find((x) => x.id === blockId)?.name;
    if (n) window.setTimeout(() => document.querySelector(`[data-block="${CSS.escape(n)}"]`)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }), 150);
  };
  /** Opened from a preflight problem (?block=name): select that block and bring it into view, once. */
  const focusDone = useRef(false);
  useEffect(() => {
    if (!data || focusDone.current) return;
    focusDone.current = true;
    const name = new URLSearchParams(window.location.search).get('block');
    const b = name ? data.blocks.find((x) => x.name === name) : null;
    if (!b) return;
    showBlock(b.id, b.name);
    setStatus({ tone: 'info', text: `Showing “${b.name}”${b.isHidden ? ' (hidden)' : ''} — the problem from the preflight. It is selected; its settings are in the Inspector on the right.` });
  }, [data]);

  const snapTo = useCallback(
    (v: number, axis: 'x' | 'y'): number => {
      if (!data || !snap) return r2(v);
      const g = data.page.grid;
      const lines: number[] = [];
      if (axis === 'x') {
        const live = data.page.widthMm - g.margins.left - g.margins.right;
        const cw = (live - g.gutterMm * (g.columns - 1)) / g.columns;
        for (let i = 0; i <= g.columns; i++) lines.push(g.margins.left + i * (cw + g.gutterMm), g.margins.left + i * (cw + g.gutterMm) - g.gutterMm);
      } else {
        const live = data.page.heightMm - g.margins.top - g.margins.bottom;
        const rh = (live - g.rowGutterMm * (g.rows - 1)) / g.rows;
        for (let i = 0; i <= g.rows; i++) lines.push(g.margins.top + i * (rh + g.rowGutterMm));
      }
      const near = lines.reduce((a, l) => (Math.abs(l - v) < Math.abs(a - v) ? l : a), Infinity);
      return Math.abs(near - v) <= 1.5 ? Math.round(near * 100) / 100 : r2(v);
    },
    [data, snap],
  );

  const onBlockPointerDown = useCallback(
    (b: DBlock, e: RPointerEvent, mode: 'move' | 'resize') => {
      setSelectedId(b.id);
      if (!editable || b.isLocked || (b.isProtected && !canProtected)) return;
      e.preventDefault();
      drag.current = { id: b.id, mode, sx: e.clientX, sy: e.clientY, orig: b };
    },
    [editable, canProtected],
  );
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = (e.clientX - d.sx) / (PX_PER_MM * zoom);
      const dy = (e.clientY - d.sy) / (PX_PER_MM * zoom);
      setData((cur) => {
        if (!cur) return cur;
        return {
          ...cur,
          blocks: cur.blocks.map((b) => {
            if (b.id !== d.id) return b;
            if (d.mode === 'move') return { ...b, xMm: snapTo(d.orig.xMm + dx, 'x'), yMm: snapTo(d.orig.yMm + dy, 'y') };
            return { ...b, widthMm: Math.max(4, snapTo(d.orig.xMm + d.orig.widthMm + dx, 'x') - d.orig.xMm), heightMm: Math.max(3, snapTo(d.orig.yMm + d.orig.heightMm + dy, 'y') - d.orig.yMm) };
          }),
        };
      });
    };
    const up = () => {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      const now = dataRef.current?.blocks.find((b) => b.id === d.id);
      if (!now) return;
      const patch = Object.fromEntries(GEO.filter((k) => Math.abs(now[k] - d.orig[k]) > 0.001).map((k) => [k, now[k]]));
      if (Object.keys(patch).length) void update(d.orig, patch);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [zoom, snapTo, update]);

  // ── Copy and paste (also between pages and issues: kept in this browser) ──
  const CLIP = 'tt-designer-clipboard';
  const copyBlock = useCallback((b: DBlock) => {
    if (!CREATABLE.includes(b.type)) {
      setStatus({ tone: 'info', text: `“${b.name}” cannot be copied (masthead, imprint and similar parts are one per page).` });
      return;
    }
    // A copy is a stand-alone element: story links and automatic-layout notes stay behind.
    const props = Object.fromEntries(Object.entries(b.content?.props ?? {}).filter(([k]) => !/^(auto|compose|extraPhoto)/.test(k)));
    const clip = { v: 1, type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, styleKey: b.style?.key ?? null, style: b.style?.text ?? null, mediaId: b.media?.id ?? null, content: { text: b.content?.text ?? null, paragraphs: b.content?.paragraphs ?? null, props, crop: b.content?.crop ?? null } };
    try {
      localStorage.setItem(CLIP, JSON.stringify(clip));
      setStatus({ tone: 'success', text: `Copied “${b.name}”. Paste with ${navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}+V — on this page or any other.` });
    } catch {
      setStatus({ tone: 'error', text: 'Could not copy (browser storage is full or blocked).' });
    }
  }, []);
  const pasteBlock = useCallback(async () => {
    const d = dataRef.current;
    if (!d) return;
    let clip: { type: string; name: string; xMm: number; yMm: number; widthMm: number; heightMm: number; zIndex: number; styleKey: string | null; style: Record<string, unknown> | null; mediaId: string | null; content: Record<string, unknown> } | null = null;
    try {
      clip = JSON.parse(localStorage.getItem(CLIP) ?? 'null');
    } catch {
      clip = null;
    }
    if (!clip) return setStatus({ tone: 'info', text: 'Nothing copied yet: select an element and press ⌘/Ctrl+C first.' });
    const fits = (x: number, y: number) => x >= 0 && y >= 0 && x + clip!.widthMm <= d.page.widthMm && y + clip!.heightMm <= d.page.heightMm;
    let x = clip.xMm, y = clip.yMm;
    // Pasted on top of the original (same place on this page): moved a little so both can be seen.
    while (d.blocks.some((b) => Math.abs(b.xMm - x) < 0.5 && Math.abs(b.yMm - y) < 0.5) && fits(x + 5, y + 5)) { x += 5; y += 5; }
    if (!fits(x, y)) { x = d.page.grid.margins.left; y = d.page.grid.margins.top; }
    const name = `${clip.name.replace(/-copy(-\d+)?$/, '')}-copy-${Math.floor(Math.random() * 900 + 100)}`.slice(0, 60);
    const content = Object.fromEntries(Object.entries(clip.content).filter(([, v]) => v !== null && v !== undefined));
    await send([{ op: 'create', type: clip.type, name, xMm: x, yMm: y, widthMm: clip.widthMm, heightMm: clip.heightMm, styleKey: clip.styleKey && d.typography[clip.styleKey] ? clip.styleKey : null, zIndex: clip.zIndex, ...(clip.mediaId && clip.type === 'IMAGE' ? { mediaId: clip.mediaId } : {}), content: { ...content, slot: null } } as Op], null);
    const made = dataRef.current?.blocks.find((b) => b.name === name);
    if (!made) return;
    if (clip.style) await send([{ op: 'update', id: made.id, patch: { style: clip.style } } as Op], null);
    setSelectedId(made.id);
    undo.current.push([{ op: 'delete', id: made.id } as Op]);
    setStatus({ tone: 'success', text: `Pasted “${clip.name}”.` });
  }, [send]);
  const pasteImage = useCallback(async (file: File) => {
    const d = dataRef.current;
    if (!d) return;
    setStatus({ tone: 'info', text: 'Uploading the pasted image…' });
    try {
      const { media } = await uploadMedia(file, { altTextEn: 'Pasted image', altTextHi: 'चिपकाई गई तस्वीर' });
      const g = d.page.grid;
      const colW = (d.page.widthMm - g.margins.left - g.margins.right - g.gutterMm * (g.columns - 1)) / g.columns;
      const w = Math.min(colW * 2 + g.gutterMm, d.page.widthMm - g.margins.left - g.margins.right);
      const ratio = media.widthPx && media.heightPx ? media.heightPx / media.widthPx : 2 / 3;
      const name = `pasted-image-${Math.floor(Math.random() * 900 + 100)}`;
      await send([{ op: 'create', type: 'IMAGE', name, xMm: g.margins.left, yMm: g.margins.top + 20, widthMm: Math.round(w * 100) / 100, heightMm: Math.round(Math.max(5, w * ratio) * 100) / 100, mediaId: media.id, content: { props: { imageFit: 'fit' } } } as Op], null);
      const made = dataRef.current?.blocks.find((b) => b.name === name);
      if (made) {
        setSelectedId(made.id);
        undo.current.push([{ op: 'delete', id: made.id } as Op]);
      }
      setStatus({ tone: 'success', text: 'Image pasted (also saved in the Media Library). Drag it where you want it.' });
    } catch (err) {
      setStatus({ tone: 'error', text: errorMessage(err) });
    }
  }, [send]);
  useEffect(() => {
    if (!editable) return;
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement;
      if (t?.closest?.('input, textarea, select, [contenteditable]')) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      e.preventDefault();
      if (file) void pasteImage(file);
      else void pasteBlock();
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [editable, pasteBlock, pasteImage]);

  // ── Keyboard ──
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        const stack = e.shiftKey ? redo.current : undo.current;
        const ops = stack.pop();
        if (ops) {
          // The inverse of an inverse is rebuilt from the page state at that moment.
          const cur = dataRef.current!;
          const inv: Op[] = ops.map((o) => {
            const b = cur.blocks.find((x) => x.id === o['id']);
            const patch = (o['patch'] ?? {}) as Record<string, unknown>;
            return { op: 'update', id: o['id'] as string, patch: Object.fromEntries(Object.keys(patch).map((k) => [k, k === 'mediaId' ? (b?.media?.id ?? null) : k === 'content' ? Object.fromEntries(Object.keys(patch[k] as object).map((c) => [c, (b?.content as Record<string, unknown>)?.[c] ?? null])) : k === 'style' ? Object.fromEntries(Object.keys(patch[k] as object).map((c) => [c, (b?.style?.text as Record<string, unknown> | null)?.[c]])) : (b as unknown as Record<string, unknown>)?.[k]])) };
          });
          void send(ops, inv, e.shiftKey ? 'redo' : 'undo');
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && sel) {
        e.preventDefault();
        copyBlock(sel);
        return;
      }
      if (!sel || !editable) {
        if (e.key === 'Escape') setSelectedId(null);
        return;
      }
      const step = e.shiftKey ? 5 : 0.5;
      const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (mv[e.key] && !sel.isLocked && (!sel.isProtected || canProtected)) {
        e.preventDefault();
        const [dx, dy] = mv[e.key]!;
        void update(sel, { xMm: Math.round((sel.xMm + dx) * 100) / 100, yMm: Math.round((sel.yMm + dy) * 100) / 100 });
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && (!sel.isProtected || sel.type === 'AD_ZONE')) {
        e.preventDefault();
        if (window.confirm(`Delete “${sel.name}”? This cannot be undone.`)) {
          setSelectedId(null);
          void send([{ op: 'delete', id: sel.id }], null);
          if (sel.type === 'AD_ZONE' && !sel.content?.props?.['composeFiller']) adRemoved();
        }
      } else if (e.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sel, editable, canProtected, update, send, adRemoved, copyBlock]);

  // ── Icons ──
  const [iconOpen, setIconOpen] = useState(false);
  const addIcon = (op: Parameters<Parameters<typeof IconPicker>[0]['onCreate']>[0], summary: string) => {
    void send([op as unknown as Op], null).then(() => {
      const made = dataRef.current?.blocks.find((b) => b.name === op.name);
      if (made) {
        setSelectedId(made.id);
        undo.current.push([{ op: 'delete', id: made.id } as Op]);
        setStatus({ tone: 'success', text: summary });
      }
    });
  };

  // ── Fill columns ──
  const [filling, setFilling] = useState(false);
  const fill = (ops: FillCreate[], summary: string) => {
    void send(ops as unknown as Op[], null).then(() => {
      const made = (dataRef.current?.blocks ?? []).filter((b) => ops.some((o) => o.name === b.name));
      if (made.length) {
        setSelectedId(made[0]!.id);
        undo.current.push(made.map((b) => ({ op: 'delete', id: b.id }) as Op));
        setStatus({ tone: 'success', text: summary });
      }
    });
  };

  // ── Adding blocks ──
  const add = (type: string, styleKey: string | null, w: number, h: number, y?: number) => {
    if (!data) return;
    const g = data.page.grid;
    const name = `${(BLOCK_LABEL[type] ?? type).toLowerCase().replace(/\s+/g, '-')}-${Math.floor(Math.random() * 900 + 100)}`;
    void send([{ op: 'create', type, name, xMm: g.margins.left, yMm: y ?? g.margins.top + 20, widthMm: w, heightMm: h, styleKey: styleKey && data.typography[styleKey] ? styleKey : null }], null).then(() => {
      const created = dataRef.current?.blocks.find((b) => b.name === name);
      if (created) {
        setSelectedId(created.id);
        undo.current.push([{ op: 'delete', id: created.id }] as Op[]);
      }
    });
  };

  if (loadError) return <Notice>{loadError}</Notice>;
  if (!data) return <p className="text-ink-2">Loading page…</p>;
  const problems = pageProblems(data, layout);
  const colW = (data.page.widthMm - data.page.grid.margins.left - data.page.grid.margins.right - data.page.grid.gutterMm * (data.page.grid.columns - 1)) / data.page.grid.columns;

  return (
    <div className="-mx-4 -my-6 flex h-[calc(100vh-56px)] flex-col lg:-mx-8">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-paper px-4 py-2 text-[13px]">
        <Link href={`/issues/${id}`} className="font-medium text-navy hover:underline">
          ← Issue
        </Link>
        <span className="order-last ml-auto" title="Changes the workspace only — the newspaper page and its PDF keep their print colours">
          <ThemeToggle />
        </span>
        <nav aria-label="Pages" className="flex gap-1">
          {Array.from({ length: data.issue.pageCount }, (_, i) => i + 1).map((p) => (
            <Link key={p} href={`/issues/${id}/pages/${p}`} aria-current={p === pageNo ? 'page' : undefined} className={cx('border px-2.5 py-1 font-semibold', p === pageNo ? 'border-navy bg-navy-solid text-white' : 'border-border hover:border-ink-2')}>
              {p}
            </Link>
          ))}
        </nav>
        <StatusBadge status={data.issue.status} />
        <label className="flex items-center gap-1.5">
          Zoom
          <select aria-label="Zoom" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="border border-border px-1 py-0.5">
            {[0.35, 0.45, 0.55, 0.7, 0.85, 1, 1.25, 1.5].map((z) => (
              <option key={z} value={z}>
                {Math.round(z * 100)}%
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} /> Guides
        </label>
        {data?.reference && (
          <label className="flex items-center gap-1" title={`Original artwork: ${data.reference.title} — shown for reference only, never printed`}>
            Original artwork
            <input type="range" min={0} max={0.9} step={0.05} value={refOpacity} onChange={(e) => setRefOpacity(Number(e.target.value))} aria-label="Original artwork reference layer opacity" />
          </label>
        )}
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap to grid
        </label>
        {editable && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Add">
            <Button size="sm" variant="secondary" onClick={() => add('TEXT_FLOW', 'bodyText', colW, 60)}>+ Text frame</Button>
            <Button size="sm" variant="secondary" onClick={() => add('HEADLINE', 'headline', colW * 2 + data.page.grid.gutterMm, 18)}>+ Headline</Button>
            <Button size="sm" variant="secondary" onClick={() => add('IMAGE', null, colW * 2 + data.page.grid.gutterMm, 50)}>+ Photo</Button>
            <Button size="sm" variant="secondary" onClick={() => add('CAPTION', 'caption', colW * 2 + data.page.grid.gutterMm, 6)}>+ Caption</Button>
            <Button size="sm" variant="secondary" onClick={() => add('RULE', null, colW * 2 + data.page.grid.gutterMm, 2)}>+ Rule</Button>
            <Button size="sm" variant="secondary" onClick={() => add('AD_ZONE', null, colW * 3 + data.page.grid.gutterMm * 2, 60)}>+ Advertisement</Button>
            <Button size="sm" variant={iconOpen ? 'primary' : 'secondary'} data-testid="icon-open" title="Instagram, Facebook, X, YouTube, WhatsApp… icons with your handle" onClick={() => setIconOpen((v) => !v)}>+ Icon</Button>
            <Button size="sm" variant={filling ? 'primary' : 'secondary'} data-testid="fill-columns-open" title="Fill chosen columns with a colour, text box, headline, photo, advertisement space…" onClick={() => setFilling((v) => !v)}>▦ Fill columns</Button>
            <Button size="sm" variant="secondary" data-testid="add-folio" title="Page number, date and section strip (drag it where you want it)" onClick={() => add('FOLIO', 'folio', data.page.widthMm - data.page.grid.margins.left - data.page.grid.margins.right, 6, data.page.grid.margins.top)}>+ Folio</Button>
          </div>
        )}
        {editable && (
          <div className="flex flex-wrap items-center gap-1 border-l border-border pl-3" role="group" aria-label="Automatic layout" data-testid="auto-layout-tools">
            <label className="mr-1 flex items-center gap-1" title="Automatic: a story is fitted as soon as it is placed or written. Manual: only when you click a button.">
              <input type="checkbox" data-testid="auto-mode" checked={data.page.autoLayout !== false} onChange={(e) => void setAutoMode(e.target.checked)} /> Auto mode
            </label>
            <Button size="sm" disabled={Boolean(autoBusy)} onClick={() => void composeNow()} data-testid="compose-page" title="Arrange the whole page again: lead story complete, then the best stories that fit in full">Compose page</Button>
            <Button size="sm" variant="secondary" disabled={Boolean(autoBusy)} onClick={() => void autoLayoutPage()} title="Fit every story into its own space without rearranging the page">Auto layout page</Button>
            <Button size="sm" variant="secondary" disabled={Boolean(autoBusy)} onClick={() => void balance()} title="Every page: fit all stories, continue the ones that do not fit">Balance newspaper</Button>
            <Button size="sm" variant="ghost" disabled={!data.page.autoBackup || Boolean(autoBusy)} onClick={() => void resetAuto()} title="Restore the layout from before the last automatic layout">Reset auto layout</Button>
          </div>
        )}
        <span className="ml-auto text-ink-2" role="status">
          {autoBusy ?? (saving ? 'Saving…' : !ready ? 'Loading fonts…' : editable ? 'All changes saved' : 'Read-only')}
        </span>
      </div>
      {filling && editable && <FillColumns data={data} onCreate={fill} onClose={() => setFilling(false)} />}
      {iconOpen && editable && <IconPicker data={data} onCreate={addIcon} onClose={() => setIconOpen(false)} />}
      {conflict && (
        <div className="border-b border-warning bg-warning-tint px-4 py-2 text-[13px]">
          Someone else changed this page. Your last change was not saved. <button className="font-semibold text-navy underline" onClick={() => void load()}>Reload the latest version</button>
        </div>
      )}
      {status && (
        <div className="px-4 pt-2" data-testid="designer-status">
          <Notice tone={status.tone}>{status.text}</Notice>
        </div>
      )}
      {needPage && (
        <div className="border-b border-warning bg-warning-tint px-4 py-2 text-[13px]" data-testid="need-page">
          No later page has a free story space for the rest of “{needPage.label}”{needPage.page !== pageNo ? ` (from page ${needPage.page})` : ''}.{' '}
          <button className="font-semibold text-navy underline" onClick={() => void addPageAndContinue(needPage)}>Add a page at the end and continue there</button>{' '}
          <button className="ml-2 text-ink-2 underline" onClick={() => setNeedPage(null)}>Not now</button>
        </div>
      )}
      {problems.some((p) => p.level === 'error') && (
        <div className="border-b border-danger bg-danger/10 px-4 py-2 text-[13px]" role="alert" data-testid="problem-bar">
          <span className="font-semibold text-danger">
            {problems.filter((p) => p.level === 'error').length} problem{problems.filter((p) => p.level === 'error').length === 1 ? '' : 's'} on this page to fix before printing:
          </span>
          <ul className="mt-1 space-y-1">
            {problems
              .filter((p) => p.level === 'error')
              .map((p, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-2">
                  <span className="text-danger">✕ {p.message}</span>
                  {p.blockId && (
                    <button className="font-semibold text-navy underline" onClick={() => showBlock(p.blockId!)} data-testid="show-problem">
                      Show it
                    </button>
                  )}
                </li>
              ))}
          </ul>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto bg-desk p-6" onPointerDown={(e) => e.target === e.currentTarget && setSelectedId(null)}>
          <Rulers data={data} zoom={zoom}>
            <PageCanvas data={data} layout={layout} zoom={zoom} guides={guides} selectedId={selectedId} interactive onBlockPointerDown={onBlockPointerDown} onBackgroundPointerDown={() => setSelectedId(null)} canEditProtected={canProtected} referenceOpacity={refOpacity} />
          </Rulers>
        </div>
        <aside className="w-[340px] shrink-0 overflow-y-auto border-l border-border bg-paper p-4 text-[13px]" aria-label="Inspector">
          {sel ? <Inspector key={sel.id} b={sel} data={data} layout={layout} issueId={id} pageNo={pageNo} editable={editable} canProtected={canProtected} update={update} send={send} onReplace={setData} setStatus={setStatus} auto={{ fit: (g, x) => void autoFit(g, undefined, false, x ?? 'auto'), continueStory: (g) => void continueArticle(g), stop: (g) => void stopContinuation(g), afterStoryChange, recompose: adRemoved, busy: Boolean(autoBusy) }} /> : <PageInfo data={data} issueId={id} editable={editable} onSaved={load} onRelaid={relaid} setStatus={setStatus} />}
          <Layers data={data} selectedId={selectedId} onSelect={setSelectedId} editable={editable} update={update} />
          <h2 className="mb-2 mt-6 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Checks ({problems.length})</h2>
          {problems.length === 0 ? (
            <p className="text-success">No problems on this page.</p>
          ) : (
            <ul className="space-y-2">
              {problems.map((p, i) => (
                <li key={i}>
                  <button onClick={() => p.blockId && showBlock(p.blockId)} className={cx('w-full text-left hover:underline', p.level === 'error' ? 'text-danger' : 'text-warning')}>
                    {p.level === 'error' ? '✕' : '!'} {p.message}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-6 text-[11.5px] leading-relaxed text-ink-2">Arrow keys nudge 0.5 mm (Shift: 5 mm). ⌘/Ctrl+Z undoes, ⇧⌘/Ctrl+Shift+Z redoes. Text never gets cut off: anything that does not fit is flagged above.</p>
        </aside>
      </div>
    </div>
  );
}

function PageInfo({ data, issueId, editable, onSaved, onRelaid, setStatus }: { data: DPage; issueId: string; editable: boolean; onSaved: () => Promise<void>; onRelaid: (d: DPage) => void; setStatus: InspectorProps['setStatus'] }) {
  const g = data.page.grid;
  return (
    <div>
      <h2 className="mb-2 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Page {data.page.pageNumber}</h2>
      <dl className="grid grid-cols-2 gap-y-1">
        <dt className="text-ink-2">Trim</dt>
        <dd>
          {data.page.widthMm} × {data.page.heightMm} mm
        </dd>
        <dt className="text-ink-2">Bleed</dt>
        <dd>{data.page.bleedMm} mm</dd>
        <dt className="text-ink-2">Grid</dt>
        <dd>
          {g.columns} columns · {g.gutterMm} mm gutter
        </dd>
        <dt className="text-ink-2">Margins</dt>
        <dd>
          {g.margins.top}/{g.margins.right}/{g.margins.bottom}/{g.margins.left} mm
        </dd>
        <dt className="text-ink-2">Blocks</dt>
        <dd>{data.blocks.length}</dd>
      </dl>
      <p className="mt-3 text-ink-2">Select a block on the page to edit it.</p>
      {editable && <PageSettings data={data} issueId={issueId} onSaved={onSaved} onRelaid={onRelaid} setStatus={setStatus} />}
    </div>
  );
}

/**
 * Page purpose and grid (columns, gutter, margins). A new number of columns (or new gutter or side
 * margins) moves the page's elements onto the new grid, and Auto mode composes the page again.
 */
function PageSettings({ data, issueId, onSaved, onRelaid, setStatus }: { data: DPage; issueId: string; onSaved: () => Promise<void>; onRelaid: (d: DPage) => void; setStatus: InspectorProps['setStatus'] }) {
  const g = data.page.grid;
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const n = (k: string) => Number(f.get(k));
    const grid = { columns: n('columns'), gutterMm: n('gutter'), margins: { top: n('mt'), right: n('mr'), bottom: n('mb'), left: n('ml') } };
    // Worked out on the page as it is now (old grid), applied after the new grid is saved.
    const plan = relayoutColumns(data, grid);
    const locked = new Set(data.blocks.filter((b) => b.isLocked).map((b) => b.id));
    const ops = (plan?.ops ?? []).filter((o) => !locked.has(o.id));
    try {
      await api(`/newspapers/${issueId}/pages/${data.page.pageNumber}/meta`, { method: 'PATCH', body: JSON.stringify({ label: String(f.get('label') || '').trim() || null, ...grid }) });
      if (!ops.length) {
        await onSaved();
        setStatus({ tone: 'success', text: 'Page settings saved.' });
        return;
      }
      const fresh = await api<DPage>(`/newspapers/${issueId}/pages/${data.page.pageNumber}`);
      const moved = await api<DPage>(`/newspapers/${issueId}/pages/${data.page.pageNumber}`, { method: 'PATCH', body: JSON.stringify({ expectedRevision: fresh.page.revision, ops }) });
      onRelaid(moved);
      const extra = [plan!.merged.length ? `${plan!.merged.length} extra text frame${plan!.merged.length === 1 ? ' was' : 's were'} merged into the story's other frames.` : '', locked.size ? 'Locked elements were left where they are.' : ''].filter(Boolean).join(' ');
      setStatus({ tone: 'success', text: `Page settings saved: the page is now ${grid.columns} columns and its elements moved onto them.${data.page.autoLayout !== false ? ' Auto mode is arranging the stories again.' : ''} ${extra}`.trim() });
    } catch (err) {
      setStatus({ tone: 'error', text: errorMessage(err) });
    }
  };
  const box = 'h-8 w-full border border-border px-2';
  return (
    <form onSubmit={save} className="mt-4 space-y-2" data-testid="page-settings">
      <p className={sectionTitle}>Page settings</p>
      <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Purpose (e.g. Sports)</span><input name="label" list="page-purposes-d" defaultValue={data.page.label ?? ''} maxLength={60} className={box} /></label>
      <datalist id="page-purposes-d">{PAGE_PURPOSES.map((x) => <option key={x} value={x} />)}</datalist>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Columns</span><input name="columns" type="number" min={1} max={20} defaultValue={g.columns} className={box} /></label>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Gutter (mm)</span><input name="gutter" type="number" step="0.5" min={0} max={30} defaultValue={g.gutterMm} className={box} /></label>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Top margin</span><input name="mt" type="number" step="0.5" min={0} max={80} defaultValue={g.margins.top} className={box} /></label>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Bottom margin</span><input name="mb" type="number" step="0.5" min={0} max={80} defaultValue={g.margins.bottom} className={box} /></label>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Left margin</span><input name="ml" type="number" step="0.5" min={0} max={80} defaultValue={g.margins.left} className={box} /></label>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Right margin</span><input name="mr" type="number" step="0.5" min={0} max={80} defaultValue={g.margins.right} className={box} /></label>
      </div>
      <Button size="sm" type="submit">Save page settings</Button>
      <div className="border-t border-border pt-3">
        <Button
          size="sm"
          variant="secondary"
          type="button"
          data-testid="make-blank"
          onClick={async () => {
            if (!window.confirm('Make this page blank to design it yourself?\n\nThe masthead, page strip and imprint stay. Everything else is removed; its stories are taken off and stay available to place again. Auto mode is switched off for this page.')) return;
            try {
              await api(`/newspapers/${issueId}/pages/${data.page.pageNumber}/blank`, { method: 'POST' });
              await onSaved();
              setStatus({ tone: 'success', text: 'The page is blank. Use + Text frame, + Headline, + Photo, + Advertisement and the others above to design it; select a frame to place a story in it.' });
            } catch (err) {
              setStatus({ tone: 'error', text: errorMessage(err) });
            }
          }}
        >
          Make this page blank
        </Button>
        <p className="mt-1 text-[11.5px] text-ink-2">Keeps the masthead, page strip and imprint. For designing a page entirely by hand.</p>
      </div>
    </form>
  );
}

/** Every element on the page, top layer first: click to select, quick hide and lock. */
function Layers({ data, selectedId, onSelect, editable, update }: { data: DPage; selectedId: string | null; onSelect: (id: string) => void; editable: boolean; update: InspectorProps['update'] }) {
  const items = [...data.blocks].sort((a, b) => b.zIndex - a.zIndex);
  return (
    <details className="mt-6" data-testid="layers">
      <summary className="cursor-pointer border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Layers ({items.length})</summary>
      <ul className="mt-2 max-h-72 space-y-0.5 overflow-y-auto">
        {items.map((b) => (
          <li key={b.id} className={cx('flex items-center gap-1.5 px-1 py-0.5', b.id === selectedId && 'bg-info-tint')}>
            <button type="button" onClick={() => onSelect(b.id)} className="min-w-0 flex-1 truncate text-left hover:underline" title={b.name}>
              <span className="text-ink-2">{BLOCK_LABEL[b.type] ?? b.type}</span> · {b.name}
            </button>
            <button type="button" aria-label={b.isHidden ? `Show ${b.name}` : `Hide ${b.name}`} disabled={!editable || b.isProtected} onClick={() => void update(b, { isHidden: !b.isHidden })} className="w-5 text-[12px] disabled:opacity-30">{b.isHidden ? '◌' : '●'}</button>
            <button type="button" aria-label={b.isLocked ? `Unlock ${b.name}` : `Lock ${b.name}`} disabled={!editable} onClick={() => void update(b, { isLocked: !b.isLocked })} className="w-5 text-[12px] disabled:opacity-30">{b.isLocked ? '🔒' : '🔓'}</button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Millimetre rulers along the top and left of the page (0 = trim edge). */
function Rulers({ data, zoom, children }: { data: DPage; zoom: number; children: React.ReactNode }) {
  const px = PX_PER_MM * zoom;
  const b = data.page.bleedMm;
  const W = data.page.widthMm, H = data.page.heightMm;
  const R = 18;
  const ticks = (len: number) => Array.from({ length: Math.floor(len / 5) + 1 }, (_, i) => i * 5);
  return (
    <div className="relative w-fit" style={{ paddingLeft: R, paddingTop: R }}>
      <svg aria-hidden data-testid="ruler-top" className="absolute left-0 top-0" width={R + (W + 2 * b) * px} height={R}>
        <rect width="100%" height={R} className="fill-neutral-50" />
        {ticks(W).map((t) => (
          <g key={t} transform={`translate(${R + (b + t) * px},0)`}>
            <line y1={t % 10 === 0 ? 7 : 12} y2={R} className="stroke-rule" strokeWidth={1} />
            {t % 50 === 0 && <text x={2} y={9} fontSize={9} className="fill-ink-2">{t}</text>}
          </g>
        ))}
      </svg>
      <svg aria-hidden data-testid="ruler-left" className="absolute left-0 top-0" width={R} height={R + (H + 2 * b) * px}>
        <rect width={R} height="100%" className="fill-neutral-50" />
        {ticks(H).map((t) => (
          <g key={t} transform={`translate(0,${R + (b + t) * px})`}>
            <line x1={t % 10 === 0 ? 7 : 12} x2={R} className="stroke-rule" strokeWidth={1} />
            {t % 50 === 0 && t > 0 && <text x={1} y={-2} fontSize={9} className="fill-ink-2">{t}</text>}
          </g>
        ))}
      </svg>
      {children}
    </div>
  );
}

interface InspectorProps {
  b: DBlock;
  data: DPage;
  issueId: string;
  pageNo: number;
  editable: boolean;
  canProtected: boolean;
  update: (b: DBlock, patch: Record<string, unknown>) => Promise<unknown>;
  send: (ops: Op[], inverse: Op[] | null) => Promise<unknown>;
  onReplace: (d: DPage) => void;
  setStatus: (s: { tone: 'error' | 'success' | 'info'; text: string } | null) => void;
  layout: Map<string, BlockLayout>;
  auto: { fit: (group: string, extraPhotos?: 'auto' | 'force' | 'none') => void; continueStory: (group: string) => void; stop: (group: string) => void; afterStoryChange: (group: string, d: DPage) => void; recompose: () => void; busy: boolean };
}

function Inspector({ b, data, layout, issueId, pageNo, editable, canProtected, update, send, onReplace, setStatus, auto }: InspectorProps) {
  const geoLocked = !editable || b.isLocked || (b.isProtected && !canProtected);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');
  const [stories, setStories] = useState<Story[] | null>(null);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const [adPickerOpen, setAdPickerOpen] = useState(false);
  const group = b.content?.slot?.group ?? null;
  const groupBlocks = group ? data.blocks.filter((x) => x.content?.slot?.group === group) : [];
  const groupText = (type: string) => groupBlocks.find((x) => x.type === type)?.content?.text ?? '';
  const groupWritten = !b.article && groupBlocks.some((x) => x.content?.text || x.content?.paragraphs?.length || (x.type === 'IMAGE' && x.media));
  const isFlowHead = b.type === 'TEXT_FLOW' && !data.blocks.some((x) => x.nextBlockId === b.id);
  const groupState = (() => {
    if (!group) return null;
    const flows = groupBlocks.filter((x) => x.type === 'TEXT_FLOW');
    const heads = flows.filter((f) => !flows.some((o) => o.nextBlockId === f.id));
    const head = heads.find((f) => f.content?.paragraphs?.length) ?? heads[0];
    const l = head ? layout.get(head.id) : undefined;
    const extras = ((head?.content?.props?.['extraPhotos'] as unknown[] | undefined) ?? []).length;
    const extrasOnPage = groupBlocks.filter((x) => x.type === 'IMAGE' && x.content?.props?.['extraPhoto']).length;
    if (!head || l?.kind !== 'flow') return { overflowLines: 0, continued: false, toPage: null, fromPage: null, extras, extrasOnPage };
    return { overflowLines: l.flow.overflow?.lines ?? 0, continued: l.continued, toPage: l.toPage, fromPage: l.fromPage, extras, extrasOnPage };
  })();
  const ownAd = Boolean(b.content?.props?.['ownAd']);
  const bookedAd = Boolean(b.content?.props?.['bookingNumber']);
  const reloadPage = async () => onReplace(await api<DPage>(`/newspapers/${issueId}/pages/${pageNo}`));
  async function placeOwnAd(m: MediaItem, advertiser: string) {
    try {
      await api(`/newspapers/${issueId}/own-ads/place`, { method: 'POST', body: JSON.stringify({ blockId: b.id, mediaId: m.id, advertiser }) });
      await reloadPage();
      setStatus({ tone: 'success', text: 'Advertisement placed. It prints under the ADVERTISEMENT label.' });
    } catch (e) {
      setStatus({ tone: 'error', text: errorMessage(e) });
    }
  }
  async function removeOwnAd() {
    try {
      await api(`/newspapers/${issueId}/print-ads/unplace`, { method: 'POST', body: JSON.stringify({ blockId: b.id }) });
      await reloadPage();
      setStatus({ tone: 'success', text: 'Advertisement removed.' });
    } catch (e) {
      setStatus({ tone: 'error', text: errorMessage(e) });
    }
  }
  const textBlock = ['HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'CAPTION', 'PULL_QUOTE', 'SECTION_LABEL', 'BREAKING_STRIP'].includes(b.type);
  const style = styleFor(b, data.typography);
  const otherFrames = data.blocks.filter((x) => x.type === 'TEXT_FLOW' && x.id !== b.id);
  const ppi = b.media ? Math.min(effectivePpi(b.media.widthPx, b.widthMm) ?? Infinity, effectivePpi(b.media.heightPx, b.heightMm) ?? Infinity) : null;

  useEffect(() => {
    if (!picking) return;
    const qs = new URLSearchParams({ language: data.issue.language, ...(q.trim() ? { q: q.trim() } : {}) });
    const t = setTimeout(() => void api<Story[]>(`/newspapers/${issueId}/stories?${qs}`).then(setStories).catch(() => setStories([])), 200);
    return () => clearTimeout(t);
  }, [picking, q, issueId, data.issue.language]);

  async function place(articleId: string) {
    try {
      const res = await api<DPage>(`/newspapers/${issueId}/pages/${pageNo}/place`, { method: 'POST', body: JSON.stringify({ group, articleId, expectedRevision: data.page.revision }) });
      onReplace(res);
      setPicking(false);
      if (group) auto.afterStoryChange(group, res);
      setStatus(res.warnings?.length ? { tone: 'info', text: res.warnings.join(' ') } : { tone: 'success', text: 'Story placed.' });
    } catch (e) {
      setStatus({ tone: 'error', text: errorMessage(e) });
    }
  }
  async function unplace() {
    try {
      const res = await api<DPage>(`/newspapers/${issueId}/pages/${pageNo}/unplace`, { method: 'POST', body: JSON.stringify({ group, expectedRevision: data.page.revision }) });
      onReplace(res);
      setStatus({ tone: 'success', text: 'Story removed from the page.' });
      if (group) auto.afterStoryChange(group, res);
    } catch (e) {
      setStatus({ tone: 'error', text: errorMessage(e) });
    }
  }

  const num = (k: 'xMm' | 'yMm' | 'widthMm' | 'heightMm', label: string) => (
    <label className="flex flex-col gap-0.5">
      <span className="text-[11.5px] text-ink-2">{label} (mm)</span>
      <input
        key={`${k}-${b[k]}`}
        type="number"
        step="0.5"
        aria-label={label}
        defaultValue={b[k]}
        disabled={geoLocked}
        onBlur={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && Math.abs(v - b[k]) > 0.001) void update(b, { [k]: v });
        }}
        className="h-8 border border-border px-2 disabled:bg-warm"
      />
    </label>
  );

  return (
    <div>
      <h2 className="mb-1 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">{BLOCK_LABEL[b.type] ?? b.type}</h2>
      <p className="mb-3 font-mono text-[12px] text-ink-2">{b.name}</p>
      {b.isProtected && (
        <p className="mb-3 border-l-[3px] border-gold bg-warm px-2 py-1.5 text-[12.5px]">
          <strong>Protected zone.</strong> {b.protectedReason} {canProtected ? 'You may adjust it; changes are recorded in the audit log.' : b.type === 'AD_ZONE' ? 'It cannot be moved, resized or hidden, but the whole space can be deleted.' : 'It cannot be moved, resized, hidden or deleted.'}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {num('xMm', 'X')}
        {num('yMm', 'Y')}
        {num('widthMm', 'Width')}
        {num('heightMm', 'Height')}
      </div>
      <div className="mt-3 flex flex-wrap gap-3">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={b.isLocked} disabled={!editable} onChange={(e) => void update(b, { isLocked: e.target.checked })} /> Lock element (automatic layout leaves it alone)
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={b.isHidden} disabled={!editable || (b.isProtected && !canProtected)} onChange={(e) => void update(b, { isHidden: e.target.checked })} /> Hidden
        </label>
      </div>
      {editable && <Arrange b={b} data={data} issueId={issueId} geoLocked={geoLocked} update={update} send={send} setStatus={setStatus} />}
      {editable && (textBlock || b.type === 'TEXT_FLOW') && !b.isProtected && <TextStyleEditor b={b} data={data} update={update} />}
      {editable && b.type === 'BOX' && b.content?.props?.['icon'] ? <IconEditor b={b} update={update} /> : null}
      {editable && !b.isProtected && FILLABLE.has(b.type) && !b.content?.props?.['icon'] && <FillEditor b={b} update={update} />}
      {editable && b.type === 'IMAGE' && b.media && <CropEditor b={b} update={update} />}
      {style && b.type !== 'IMAGE' && b.type !== 'AD_ZONE' && b.type !== 'MASTHEAD' && (
        <p className="mt-3 text-[12px] text-ink-2">
          {style.fontFamily} {style.fontWeight} · {style.fontSizePt}/{style.leadingPt} pt{style.fit ? ` · fits ${style.fit.minSizePt}–${style.fit.maxSizePt} pt` : ''}
        </p>
      )}
      {textBlock && (
        <label className="mt-3 flex flex-col gap-1">
          <span className="text-[11.5px] text-ink-2">Text</span>
          <textarea
            key={b.content?.text ?? ''}
            lang={data.issue.language}
            defaultValue={b.content?.text ?? ''}
            disabled={!editable}
            rows={3}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v !== (b.content?.text ?? '')) void update(b, { content: { text: v || null } });
            }}
            className="border border-border p-2 font-serif text-[14px]"
          />
        </label>
      )}
      {b.type === 'TEXT_FLOW' && (
        <div className="mt-3 space-y-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11.5px] text-ink-2">Continues in</span>
            <select
              aria-label="Continues in"
              value={b.nextBlockId ?? ''}
              disabled={!editable}
              onChange={(e) => void send([{ op: 'link', id: b.id, nextId: e.target.value || null }], [{ op: 'link', id: b.id, nextId: b.nextBlockId }])}
              className="h-8 border border-border px-1"
            >
              <option value="">— (end of story)</option>
              {otherFrames.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11.5px] text-ink-2">Columns inside the frame</span>
            <input type="number" min={1} max={6} aria-label="Columns inside the frame" defaultValue={Number(b.content?.props?.['columns'] ?? 1)} disabled={!editable} onBlur={(e) => Number(e.target.value) !== Number(b.content?.props?.['columns'] ?? 1) && void update(b, { content: { props: { ...(b.content?.props ?? {}), columns: Math.max(1, Math.min(6, Number(e.target.value) || 1)) } } })} className="h-8 w-20 border border-border px-2" />
          </label>
        </div>
      )}
      {isFlowHead && !group && !b.article && (
        <label className="mt-3 flex flex-col gap-1">
          <span className="text-[11.5px] text-ink-2">Story text — type or paste; an empty line starts a new paragraph</span>
          <textarea
            key={JSON.stringify(b.content?.paragraphs ?? [])}
            aria-label="Story text"
            lang={data.issue.language}
            defaultValue={(b.content?.paragraphs ?? []).map((p) => (p.kind === 'h' ? `## ${p.text}` : p.text)).join('\n\n')}
            disabled={!editable}
            rows={12}
            onBlur={(e) => {
              const paras = e.target.value.replace(/\r\n?/g, '\n').split(/\n+/).map((t) => t.trim()).filter(Boolean).map((t) => (t.startsWith('## ') ? { text: t.slice(3).trim(), kind: 'h' } : { text: t, kind: 'p' }));
              if (JSON.stringify(paras) !== JSON.stringify(b.content?.paragraphs ?? [])) void update(b, { content: { paragraphs: paras.length ? paras : null } });
            }}
            className="border border-border p-2 font-serif text-[14px] leading-relaxed"
          />
        </label>
      )}
      {b.type === 'AD_ZONE' && (
        <div className="mt-4 border-t border-border pt-3" data-testid="own-ad">
          <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wider">Advertisement</h3>
          {bookedAd ? (
            <p className="text-[13px]">Booked advertisement {String(b.content?.props?.['bookingNumber'])} ({String(b.content?.props?.['advertiser'] ?? '')}). Manage it on the issue page.</p>
          ) : b.media && ownAd ? (
            <>
              <p className="text-[13px]">Your advertisement for <strong>{String(b.content?.props?.['advertiser'] ?? '')}</strong>. It always prints under the “{String(b.content?.props?.['label'] ?? 'ADVERTISEMENT')}” label.</p>
              {editable && (
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setAdPickerOpen(true)}>Replace image</Button>
                  <Button size="sm" variant="ghost" onClick={() => void removeOwnAd()}>Remove advertisement</Button>
                </div>
              )}
            </>
          ) : editable ? (
            <>
              <p className="mb-2 text-[12.5px] text-ink-2">Add your own advertisement: type who it is for, then upload the advert image (JPEG or PNG, made to this size: {b.widthMm.toFixed(0)} × {b.heightMm.toFixed(0)} mm).</p>
              <Field label="Advertiser" name={`advertiser-${b.id}`} id={`advertiser-${b.id}`} placeholder="e.g. Sharma Jewellers" defaultValue={String(b.content?.props?.['advertiser'] ?? '')} />
              <Button size="sm" className="mt-2" onClick={() => {
                const v = (document.getElementById(`advertiser-${b.id}`) as HTMLInputElement | null)?.value.trim() ?? '';
                if (v.length < 2) return setStatus({ tone: 'error', text: 'Type the advertiser’s name first.' });
                setAdPickerOpen(true);
              }}>Upload / choose advert image</Button>
            </>
          ) : (
            <p className="text-[13px] text-ink-2">Empty advertisement space.</p>
          )}
          <MediaPicker
            open={adPickerOpen}
            onClose={() => setAdPickerOpen(false)}
            onPick={(m) => {
              setAdPickerOpen(false);
              const v = ((document.getElementById(`advertiser-${b.id}`) as HTMLInputElement | null)?.value ?? String(b.content?.props?.['advertiser'] ?? '')).trim();
              void placeOwnAd(m, v);
            }}
          />
        </div>
      )}
      {b.type === 'IMAGE' && (
        <div className="mt-3 space-y-2">
          {b.media ? (
            <p>
              {b.media.widthPx}×{b.media.heightPx}px · <span className={ppi !== null && ppi < 200 ? 'font-semibold text-danger' : ''}>{ppi ? Math.round(ppi) : '?'} ppi at this size</span>
              {b.media.credit ? ` · ${b.media.credit}` : ''}
            </p>
          ) : (
            <p className="text-ink-2">No photo.</p>
          )}
          {editable && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setMediaOpen(true)}>
                {b.media ? 'Replace photo' : 'Choose photo'}
              </Button>
              {b.media && (
                <Button size="sm" variant="ghost" onClick={() => void update(b, { mediaId: null })}>
                  Remove
                </Button>
              )}
            </div>
          )}
          {b.media && (
            <label className="mt-2 flex items-center gap-2" data-testid="image-fit">
              Photo fit
              <select
                className="h-8 border border-border px-1"
                disabled={!editable}
                value={String(b.content?.props?.['imageFit'] ?? 'fill')}
                onChange={(e) => void update(b, { content: { props: { ...(b.content?.props ?? {}), imageFit: e.target.value }, crop: null } })}
              >
                <option value="smart">Smart crop (keeps the subject in view)</option>
                <option value="fill">Fill photo area</option>
                <option value="fit">Fit entire photo</option>
              </select>
            </label>
          )}
          <MediaPicker open={mediaOpen} onClose={() => setMediaOpen(false)} onPick={(m) => { setMediaOpen(false); void update(b, { mediaId: m.id }); }} />
        </div>
      )}
      {!group && editable && STORY_PARTS.has(b.type) && <StorySpace b={b} data={data} update={update} />}
      {group && (
        <div className="mt-5 border-t border-border pt-3">
          <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wider">Story slot “{group}”</h3>
          {b.article ? (
            <p className="mb-2">
              {b.article.headline} {b.article.changedSincePlacement && <Badge tone="warning">edited since placed</Badge>}
            </p>
          ) : groupWritten ? (
            <p className="mb-2">{groupText('HEADLINE') || 'Your own story'} <Badge tone="navy">written on the page</Badge></p>
          ) : (
            <p className="mb-2 text-ink-2">Empty.</p>
          )}
          {editable && (
            <Button size="sm" className="mb-2 w-full" onClick={() => setWriting(true)}>
              {groupWritten ? 'Edit your story' : 'Write story here'}
            </Button>
          )}
          {writing && group && (
            <WriteStory
              key={`${group}-${data.page.revision}`}
              data={data}
              issueId={issueId}
              pageNo={pageNo}
              group={group}
              blocks={groupBlocks}
              onClose={() => setWriting(false)}
              onSaved={(d) => {
                onReplace(d);
                setWriting(false);
                auto.afterStoryChange(group, d);
                setStatus({ tone: 'success', text: 'Story saved on the page. Check the page for any “does not fit” warning.' });
              }}
            />
          )}
          {editable && (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setPicking((v) => !v)}>
                {b.article ? (b.article.changedSincePlacement ? 'Re-place / change story' : 'Change story') : 'Or use a story from Articles'}
              </Button>
              {(b.article || groupWritten) && (
                <Button size="sm" variant="ghost" onClick={() => void unplace()}>
                  Remove story
                </Button>
              )}
            </div>
          )}
          {editable && groupState && (b.article || groupWritten || groupState.fromPage) && (
            <div className="mt-3 grid gap-1.5 border border-border bg-warm p-2" data-testid="auto-controls">
              <Button size="sm" disabled={auto.busy} onClick={() => group && auto.fit(group)}>Auto fit article</Button>
              {groupState.extras > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[12px]" data-testid="extra-photos">
                  <span>{groupState.extras} more photo{groupState.extras === 1 ? '' : 's'} in the article{groupState.extrasOnPage ? ` · ${groupState.extrasOnPage} on the page` : ''}.</span>
                  <Button size="sm" variant="secondary" disabled={auto.busy} onClick={() => group && auto.fit(group, 'force')}>Add extra photos</Button>
                  {groupState.extrasOnPage > 0 && <Button size="sm" variant="ghost" disabled={auto.busy} onClick={() => group && auto.fit(group, 'none')}>Remove extra photos</Button>}
                </div>
              )}
              {groupState.overflowLines > 0 && !groupState.continued && (
                <>
                  <p className="text-[12px] text-danger">{groupState.overflowLines} line{groupState.overflowLines === 1 ? '' : 's'} do not fit here.</p>
                  <Button size="sm" variant="secondary" disabled={auto.busy} onClick={() => group && auto.continueStory(group)}>Continue article on another page</Button>
                </>
              )}
              {groupState.continued && (
                <p className="text-[12px]">
                  Continues on <Link className="font-semibold text-navy underline" href={`/issues/${issueId}/pages/${groupState.toPage}`}>page {groupState.toPage}</Link>.{' '}
                  <button className="text-ink-2 underline" onClick={() => group && auto.stop(group)}>Stop continuation</button>
                </p>
              )}
              {groupState.fromPage && (
                <p className="text-[12px]">Continued from <Link className="font-semibold text-navy underline" href={`/issues/${issueId}/pages/${groupState.fromPage}`}>page {groupState.fromPage}</Link>; its text follows that page automatically.</p>
              )}
            </div>
          )}
          {picking && (
            <div className="mt-2">
              <input aria-label="Find a story" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search approved stories…" className="h-8 w-full border border-border px-2" lang={data.issue.language} />
              <ul className="mt-1 max-h-72 divide-y divide-border overflow-y-auto border border-border">
                {stories?.map((s) => (
                  <li key={s.id}>
                    <button className="w-full px-2 py-1.5 text-left hover:bg-warm" onClick={() => void place(s.id)} lang={data.issue.language}>
                      <span className="font-serif text-[14px]">{s.headline}</span>
                      <span className="block text-[11.5px] text-ink-2">
                        {s.wordCount} words · {s.hasPhoto ? 'photo' : 'no photo'} · {s.status.toLowerCase()}
                        {s.onPages.length ? ` · already on p. ${s.onPages.join(', ')}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
                {stories && stories.length === 0 && <li className="px-2 py-1.5 text-ink-2">No approved stories in this language.</li>}
              </ul>
            </div>
          )}
        </div>
      )}
      {editable && (!b.isProtected || b.type === 'AD_ZONE') && (
        <Button
          size="sm"
          variant="danger"
          className="mt-5"
          data-testid="delete-block"
          onClick={() => {
            const msg = b.type === 'AD_ZONE' ? `Delete the advertisement space “${b.name}”? The stories around it can then use the room.` : `Delete “${b.name}”? This cannot be undone.`;
            if (window.confirm(msg)) {
              void send([{ op: 'delete', id: b.id }], null);
              if (b.type === 'AD_ZONE' && !b.content?.props?.['composeFiller']) auto.recompose();
            }
          }}
        >
          {b.type === 'AD_ZONE' ? 'Delete advertisement space' : 'Delete block'}
        </Button>
      )}
    </div>
  );
}

/** “Write story here”: headline, story text and photo typed straight onto the page — no Article needed. */
function WriteStory({ data, issueId, pageNo, group, blocks, onClose, onSaved }: { data: DPage; issueId: string; pageNo: number; group: string; blocks: DBlock[]; onClose: () => void; onSaved: (d: DPage) => void }) {
  const has = (t: string) => blocks.some((x) => x.type === t);
  const val = (t: string) => blocks.find((x) => x.type === t)?.content?.text ?? '';
  const heads = blocks.filter((x) => x.type === 'TEXT_FLOW' && !blocks.some((o) => o.nextBlockId === x.id));
  const head = heads.find((x) => x.content?.paragraphs?.length) ?? heads[0];
  const [photo, setPhoto] = useState<{ id: string; url: string | null; label: string } | null>(() => {
    const img = blocks.find((x) => x.type === 'IMAGE' && x.media);
    return img?.media ? { id: img.media.id, url: img.media.url, label: `${img.media.widthPx}×${img.media.heightPx}px` } : null;
  });
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const lang = data.issue.language;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const g = (k: string) => (f.get(k) as string | null) ?? undefined;
    setBusy(true);
    setErr(null);
    try {
      const d = await api<DPage>(`/newspapers/${issueId}/pages/${pageNo}/write`, {
        method: 'POST',
        body: JSON.stringify({ group, expectedRevision: data.page.revision, headline: g('headline'), kicker: g('kicker'), deck: g('deck'), byline: g('byline'), body: g('body'), caption: g('caption'), mediaId: has('IMAGE') ? (photo?.id ?? null) : undefined }),
      });
      onSaved(d);
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open title={`Write story — page ${pageNo}`} onClose={onClose} width={640}>
      <form onSubmit={save} className="space-y-4" lang={lang} data-testid="write-story">
        <p className="text-[13px] text-ink-2">Type your story here. It goes straight onto this page in the {lang === 'hi' ? 'Hindi' : 'English'} design. If anything is too long for its space the page shows a warning — nothing is cut off silently.</p>
        {has('KICKER') && <Field label="Label above the headline (optional)" name="kicker" defaultValue={val('KICKER')} placeholder={lang === 'hi' ? 'मुंबई' : 'MUMBAI'} />}
        {has('HEADLINE') && <Field label="Headline" name="headline" defaultValue={val('HEADLINE')} required />}
        {has('SUBHEADLINE') && <Field label="Sub-headline (optional)" name="deck" defaultValue={val('SUBHEADLINE')} />}
        {has('BYLINE') && <Field label="Byline (optional)" name="byline" defaultValue={val('BYLINE')} placeholder={lang === 'hi' ? 'संवाददाता' : 'Staff Reporter'} />}
        {head && (
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            Story
            <textarea
              name="body"
              aria-label="Story"
              rows={14}
              defaultValue={(head.content?.paragraphs ?? []).map((p) => (p.kind === 'h' ? `## ${p.text}` : p.text)).join('\n\n')}
              placeholder={lang === 'hi' ? 'यहाँ ख़बर लिखें…' : 'Write or paste the story. Press Enter for a new paragraph.'}
              className="border border-border p-3 font-serif text-[15px] font-normal leading-relaxed"
            />
            <span className="text-[12px] font-normal text-ink-2">Each new line starts a paragraph. Start a line with “## ” for a small sub-heading.</span>
          </label>
        )}
        {has('IMAGE') && (
          <div className="space-y-2">
            <p className="text-[13px] font-medium">Photo</p>
            {photo ? (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photo.url && <img src={photo.url} alt="" className="h-20 w-28 border border-border object-cover" />}
                <span className="text-[12.5px] text-ink-2">{photo.label}</span>
                <Button type="button" size="sm" variant="secondary" onClick={() => setPick(true)}>Change photo</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setPhoto(null)}>Remove</Button>
              </div>
            ) : (
              <Button type="button" size="sm" variant="secondary" onClick={() => setPick(true)}>Upload / choose photo</Button>
            )}
            {has('CAPTION') && <Field label="Photo caption (optional)" name="caption" defaultValue={val('CAPTION')} />}
            <MediaPicker open={pick} onClose={() => setPick(false)} onPick={(m) => { setPick(false); setPhoto({ id: m.id, url: m.urls.thumb, label: `${m.widthPx}×${m.heightPx}px` }); }} />
          </div>
        )}
        <Notice>{err}</Notice>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save on the page'}</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Drawer>
  );
}

const CREATABLE = ['AD_ZONE', 'HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'TEXT_FLOW', 'IMAGE', 'CAPTION', 'PULL_QUOTE', 'RULE', 'BOX', 'SECTION_LABEL', 'INDEX_BOX', 'BREAKING_STRIP'];
const sectionTitle = 'mb-1.5 mt-4 text-[11.5px] font-semibold uppercase tracking-wider text-ink-2';
const smallBtn = 'border border-border px-1.5 py-0.5 text-[12px] hover:bg-warm disabled:opacity-40';

/** Layer order, alignment to the page margins, duplicate, and move to another page. */
function Arrange({ b, data, issueId, geoLocked, update, send, setStatus }: { b: DBlock; data: DPage; issueId: string; geoLocked: boolean; update: InspectorProps['update']; send: InspectorProps['send']; setStatus: InspectorProps['setStatus'] }) {
  const g = data.page.grid;
  const zs = data.blocks.map((x) => x.zIndex);
  const [toPage, setToPage] = useState('');
  const align = (where: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
    const W = data.page.widthMm, H = data.page.heightMm;
    const inner = { l: g.margins.left, r: W - g.margins.right, t: g.margins.top, b: H - g.margins.bottom };
    const patch = { left: { xMm: inner.l }, right: { xMm: inner.r - b.widthMm }, center: { xMm: (inner.l + inner.r - b.widthMm) / 2 }, top: { yMm: inner.t }, bottom: { yMm: inner.b - b.heightMm }, middle: { yMm: (inner.t + inner.b - b.heightMm) / 2 } }[where];
    void update(b, Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, Math.round(v * 10) / 10])));
  };
  const duplicate = () => {
    const name = `${b.name}-copy-${Math.floor(Math.random() * 900 + 100)}`.slice(0, 60);
    const c = b.content ?? {};
    void send([{ op: 'create', type: b.type, name, xMm: b.xMm + 5, yMm: b.yMm + 5, widthMm: b.widthMm, heightMm: b.heightMm, styleKey: b.style?.key ?? null, content: { ...(c.props ? { props: c.props } : {}), ...(c.text && !b.articleId ? { text: c.text } : {}), ...(c.crop ? { crop: c.crop } : {}) } }] as Op[], null).then(() => setStatus({ tone: 'success', text: 'Element duplicated (story text is never duplicated).' }));
  };
  const move = async () => {
    try {
      const r = await api<{ moved: number; to: number }>(`/newspapers/${issueId}/blocks/${b.id}/move-to-page`, { method: 'POST', body: JSON.stringify({ toPage: Number(toPage) }) });
      setStatus({ tone: 'success', text: `${r.moved > 1 ? `The whole story (${r.moved} elements)` : 'The element'} moved to page ${r.to}.` });
      window.location.href = `/issues/${issueId}/pages/${r.to}`;
    } catch (e) {
      setStatus({ tone: 'error', text: errorMessage(e) });
    }
  };
  return (
    <div data-testid="arrange">
      <p className={sectionTitle}>Arrange</p>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Layer order">
        <button type="button" className={smallBtn} disabled={geoLocked} onClick={() => void update(b, { zIndex: Math.min(100, Math.max(...zs) + 1) })}>To front</button>
        <button type="button" className={smallBtn} disabled={geoLocked} onClick={() => void update(b, { zIndex: Math.min(100, b.zIndex + 1) })}>Forward</button>
        <button type="button" className={smallBtn} disabled={geoLocked} onClick={() => void update(b, { zIndex: Math.max(-10, b.zIndex - 1) })}>Backward</button>
        <button type="button" className={smallBtn} disabled={geoLocked} onClick={() => void update(b, { zIndex: Math.max(-10, Math.min(...zs) - 1) })}>To back</button>
      </div>
      <div className="mt-1 flex flex-wrap gap-1" role="group" aria-label="Align to page margins">
        {(['left', 'center', 'right', 'top', 'middle', 'bottom'] as const).map((w) => (
          <button key={w} type="button" className={smallBtn} disabled={geoLocked} onClick={() => align(w)} title={`Align ${w} (page margins)`}>
            {{ left: '⇤ Left', center: '↔ Centre', right: 'Right ⇥', top: '⤒ Top', middle: '↕ Middle', bottom: 'Bottom ⤓' }[w]}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {CREATABLE.includes(b.type) && !b.isProtected && <button type="button" className={smallBtn} onClick={duplicate}>Duplicate</button>}
        {!b.isProtected && !b.content?.props?.['bookingNumber'] && (
          <>
            <select aria-label="Move to page" value={toPage} onChange={(e) => setToPage(e.target.value)} className="h-7 border border-border px-1 text-[12px]">
              <option value="">Move to page…</option>
              {Array.from({ length: data.issue.pageCount }, (_, i) => i + 1).filter((p) => p !== data.page.pageNumber).map((p) => <option key={p} value={p}>Page {p}</option>)}
            </select>
            <button type="button" className={smallBtn} disabled={!toPage} onClick={() => void move()}>Move</button>
          </>
        )}
      </div>
    </div>
  );
}

/** Change an icon on the page: which icon, its colour, the text beside it and its size. */
function IconEditor({ b, update }: { b: DBlock; update: InspectorProps['update'] }) {
  const p = b.content?.props ?? {};
  const value: IconSettings = { icon: String(p['icon']), iconColor: typeof p['iconColor'] === 'string' ? (p['iconColor'] as string) : null, label: String(p['label'] ?? ''), heightMm: Math.round(b.heightMm) };
  return (
    <div className="mt-3" data-testid="icon-editor">
      <p className={sectionTitle}>Icon</p>
      <IconControls
        value={value}
        onChange={(v) => void update(b, { heightMm: v.heightMm, widthMm: iconWidth(v.heightMm, v.label.trim()), content: { props: { ...p, icon: v.icon, iconColor: v.iconColor, label: v.label.trim() || null } } })}
      />
    </div>
  );
}

const FILLABLE = new Set(['BOX', 'TEXT_FLOW', 'HEADLINE', 'SUBHEADLINE', 'KICKER', 'SECTION_LABEL', 'CAPTION', 'PULL_QUOTE']);

/** Fill colour of a box or text frame (a colour block behind the stories, or a shaded text box). */
function FillEditor({ b, update }: { b: DBlock; update: InspectorProps['update'] }) {
  const fill = typeof b.content?.props?.['fill'] === 'string' ? (b.content.props['fill'] as string) : null;
  const props = (p: Record<string, unknown>) => void update(b, { content: { props: { ...(b.content?.props ?? {}), ...p } } });
  const swatches = ['#f3e7c9', '#fde2e2', '#dbeafe', '#dcfce7', '#fef3c7', '#ede9fe', ...TEXT_COLOURS.map((c) => c.hex)];
  return (
    <div className="mt-3" data-testid="fill-editor">
      <p className={sectionTitle}>{b.type === 'BOX' ? 'Colour' : 'Background colour'}</p>
      <div className="flex flex-wrap items-center gap-1">
        {b.type !== 'BOX' && <button type="button" onClick={() => props({ fill: null })} className={`h-6 border px-1 text-[11px] ${!fill ? 'outline outline-2 outline-offset-1 outline-ink' : 'border-border'}`}>None</button>}
        {swatches.map((c) => (
          <button key={c} type="button" aria-label={`Fill ${c}`} onClick={() => props({ fill: c })} className={`h-6 w-6 border ${fill?.toLowerCase() === c ? 'outline outline-2 outline-offset-1 outline-ink' : 'border-border'}`} style={{ background: c }} />
        ))}
        <input type="color" value={fill && /^#[0-9a-f]{6}$/i.test(fill) ? fill : '#ffffff'} onChange={(e) => props({ fill: e.target.value })} aria-label="Any fill colour" className="h-6 w-7 cursor-pointer border border-border p-0" />
      </div>
      {b.type === 'BOX' && (
        <label className="mt-1.5 flex items-center gap-1.5 text-[12px]">
          <input type="checkbox" checked={b.content?.props?.['border'] === true || !fill} onChange={(e) => props({ border: e.target.checked })} /> Outline
        </label>
      )}
    </div>
  );
}

const STORY_PARTS = new Set(['TEXT_FLOW', 'HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'CAPTION', 'IMAGE']);

/**
 * A frame drawn by hand joins a story space: its headline, text, photo and caption frames then take
 * a story from Articles together (same as a design's story spaces). One space per story.
 */
function StorySpace({ b, data, update }: { b: DBlock; data: DPage; update: InspectorProps['update'] }) {
  const spaces = [...new Set(data.blocks.map((x) => x.content?.slot?.group).filter((g): g is string => Boolean(g) && data.blocks.some((x) => x.content?.slot?.group === g && x.content?.slot?.kind !== 'ad')))];
  const [choice, setChoice] = useState('');
  const join = (g: string) => {
    const kind = b.type === 'IMAGE' ? 'photo' : (data.blocks.find((x) => x.content?.slot?.group === g && x.content.slot.kind !== 'photo')?.content?.slot?.kind ?? 'secondary');
    void update(b, { content: { slot: { group: g, kind, priority: 5 } } });
  };
  const fresh = () => {
    let k = 1;
    while (spaces.includes(`story-${k}`)) k++;
    return `story-${k}`;
  };
  return (
    <div className="mt-5 border-t border-border pt-3" data-testid="story-space">
      <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wider">Use for a story</h3>
      <p className="mb-2 text-[12px] text-ink-2">Put this frame in a story space, then choose a story from Articles. Frames in the same space (headline, text, photo, caption) take one story together.</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" data-testid="new-story-space" onClick={() => join(fresh())}>New story space</Button>
        {spaces.length > 0 && (
          <>
            <select aria-label="Story space" value={choice} onChange={(e) => setChoice(e.target.value)} className="h-8 border border-border px-1 text-[12px]">
              <option value="">Join a story space…</option>
              {spaces.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <Button size="sm" variant="secondary" disabled={!choice} onClick={() => join(choice)}>Join</Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Font, size, line spacing, alignment and paragraph spacing for one element. Text never shrinks below the style limits; overflow is flagged instead. */
function TextStyleEditor({ b, data, update }: { b: DBlock; data: DPage; update: InspectorProps['update'] }) {
  const st = styleFor(b, data.typography);
  const lang = data.page.language ?? data.issue.language;
  // Hindi pages: Devanagari faces only. English pages: every face (the Devanagari ones carry Latin too).
  const usable = FONT_LIBRARY.filter((f) => lang !== 'hi' || f.deva);
  const groups: [string, typeof usable][] = [
    ['Headline faces', usable.filter((f) => f.kind === 'display' || f.kind === 'condensed' || f.kind === 'slab' || f.extra)],
    ['Reading faces', usable.filter((f) => !(f.kind === 'display' || f.kind === 'condensed' || f.kind === 'slab' || f.extra))],
  ];
  const font = usable.find((f) => f.name === st.fontFamily) ?? usable[0]!;
  const weight = (st as { fontWeight?: number }).fontWeight ?? 400;
  const italic = Boolean((st as { italic?: boolean }).italic);
  const upper = (st as { transform?: string }).transform === 'uppercase';
  const colour = resolveColor((st as { color?: string }).color, data.palette);
  const WEIGHT_NAME: Record<number, string> = { 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
  // Always save the complete style: an element that used the design's shared style gets its own full copy.
  const set = (patch: Record<string, unknown>) => void update(b, { style: { ...st, ...patch } });
  const pickFont = (name: string) => {
    const w = nearestWeight(name, weight);
    set({ fontFamily: name, fontWeight: w, italic: italic && (fontInfo(name)?.italic ?? []).includes(w) });
  };
  return (
    <div data-testid="text-style">
      <p className={sectionTitle}>Text style</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Font ({usable.length} to choose from)</span>
          <select value={font.name} onChange={(e) => pickFont(e.target.value)} className="h-8 border border-border px-1" data-testid="font-select" style={{ fontFamily: `"${font.name}"` }}>
            {groups.map(([label, fs]) => (
              <optgroup key={label} label={label}>
                {fs.map((f) => <option key={f.name} value={f.name} style={{ fontFamily: `"${f.name}"`, fontWeight: f.weights.includes(700) ? 700 : f.weights[0] }}>{f.name}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Weight</span>
          <select value={nearestWeight(font.name, weight)} onChange={(e) => { const w = Number(e.target.value); set({ fontWeight: w, italic: italic && (font.italic ?? []).includes(w) }); }} className="h-8 border border-border px-1" data-testid="weight-select">
            {font.weights.map((w) => <option key={w} value={w}>{WEIGHT_NAME[w] ?? w}</option>)}
          </select>
        </label>
        <div className="flex flex-col justify-end gap-1 text-[12px]">
          <label className="flex items-center gap-1.5" title={(font.italic ?? []).includes(nearestWeight(font.name, weight)) ? '' : 'This font has no italic at this weight'}>
            <input type="checkbox" checked={italic} disabled={!(font.italic ?? []).includes(nearestWeight(font.name, weight))} onChange={(e) => set({ italic: e.target.checked })} data-testid="italic" /> Italic
          </label>
          {lang !== 'hi' && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={upper} onChange={(e) => set({ transform: e.target.checked ? 'uppercase' : 'none' })} data-testid="caps" /> CAPITALS
            </label>
          )}
        </div>
        <div className="col-span-2 flex flex-col gap-1" data-testid="text-colour">
          <span className="text-[11.5px] text-ink-2">Text colour</span>
          <div className="flex flex-wrap gap-1">
            {TEXT_COLOURS.map((c) => (
              <button key={c.hex} type="button" title={c.name} aria-label={`Text colour ${c.name}`} onClick={() => set({ color: c.hex })} className={`h-6 w-6 border ${colour.toLowerCase() === c.hex ? 'outline outline-2 outline-offset-1 outline-ink' : 'border-border'}`} style={{ background: c.hex }} />
            ))}
            <label className="flex h-6 items-center gap-1 border border-border px-1 text-[11.5px]" title="Any colour">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(colour) ? colour : '#111111'} onChange={(e) => set({ color: e.target.value })} className="h-4 w-5 cursor-pointer border-0 p-0" aria-label="Custom text colour" data-testid="custom-colour" />
              Other…
            </label>
          </div>
        </div>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Size (pt)</span>
          <input key={`s-${st.fontSizePt}`} type="number" step="0.5" min={5} max={200} defaultValue={st.fontSizePt} onBlur={(e) => { const v = Number(e.target.value); if (v >= 5 && v !== st.fontSizePt) set({ fontSizePt: v, leadingPt: Math.max(st.leadingPt, v) }); }} className="h-8 border border-border px-2" />
        </label>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Line spacing (pt)</span>
          <input key={`l-${st.leadingPt}`} type="number" step="0.5" min={5} max={240} defaultValue={st.leadingPt} onBlur={(e) => { const v = Number(e.target.value); if (v >= st.fontSizePt && v !== st.leadingPt) set({ leadingPt: v }); }} className="h-8 border border-border px-2" />
        </label>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Alignment</span>
          <select value={(st as { align?: string }).align ?? 'left'} onChange={(e) => set({ align: e.target.value })} className="h-8 border border-border px-1">
            <option value="left">Left</option><option value="justify">Justified</option><option value="center">Centre</option><option value="right">Right</option>
          </select>
        </label>
        <label className="flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Paragraph space (pt)</span>
          <input key={`p-${(st as { paragraphSpacePt?: number }).paragraphSpacePt ?? 0}`} type="number" step="0.5" min={0} max={36} defaultValue={(st as { paragraphSpacePt?: number }).paragraphSpacePt ?? 0} onBlur={(e) => set({ paragraphSpacePt: Number(e.target.value) || 0 })} className="h-8 border border-border px-2" />
        </label>
      </div>
    </div>
  );
}

/** Photo framing: focus point and zoom (the original photo is never changed). */
function CropEditor({ b, update }: { b: DBlock; update: InspectorProps['update'] }) {
  const c = b.content?.crop ?? { x: 0.5, y: 0.5, zoom: 1 };
  const set = (patch: Partial<typeof c>) => void update(b, { content: { crop: { ...c, ...patch } } });
  return (
    <div data-testid="crop-editor">
      <p className={sectionTitle}>Photo framing</p>
      <label className="flex items-center gap-2"><span className="w-20 text-[11.5px] text-ink-2">Left–right</span><input type="range" min={0} max={1} step={0.01} defaultValue={c.x} onMouseUp={(e) => set({ x: Number((e.target as HTMLInputElement).value) })} onKeyUp={(e) => set({ x: Number((e.target as HTMLInputElement).value) })} aria-label="Photo focus left to right" className="flex-1" /></label>
      <label className="flex items-center gap-2"><span className="w-20 text-[11.5px] text-ink-2">Top–bottom</span><input type="range" min={0} max={1} step={0.01} defaultValue={c.y} onMouseUp={(e) => set({ y: Number((e.target as HTMLInputElement).value) })} onKeyUp={(e) => set({ y: Number((e.target as HTMLInputElement).value) })} aria-label="Photo focus top to bottom" className="flex-1" /></label>
      <label className="flex items-center gap-2"><span className="w-20 text-[11.5px] text-ink-2">Zoom</span><input type="range" min={1} max={4} step={0.05} defaultValue={c.zoom} onMouseUp={(e) => set({ zoom: Number((e.target as HTMLInputElement).value) })} onKeyUp={(e) => set({ zoom: Number((e.target as HTMLInputElement).value) })} aria-label="Photo zoom" className="flex-1" /></label>
      {b.content?.crop && <button type="button" className={`${smallBtn} mt-1`} onClick={() => void update(b, { content: { crop: null } })}>Reset framing</button>}
      <p className="mt-1 text-[11px] text-ink-2">Zooming in lowers the print resolution; the checks warn if it gets too low.</p>
    </div>
  );
}
