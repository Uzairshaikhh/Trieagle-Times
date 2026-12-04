'use client';

import Link from 'next/link';
import { use, useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Badge, Button, Field, ThemeToggle, cx } from '@trieagle/ui';
import { MediaPicker, type MediaItem } from '@/components/MediaPicker';
import { Drawer, Notice, StatusBadge } from '@/components/Kit';
import { PageCanvas, pageProblems, usePageLayout } from '@/components/designer/PageCanvas';
import { api, ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { BLOCK_LABEL, PX_PER_MM, effectivePpi, styleFor, type DBlock, type DPage } from '@/lib/designer';
import { errorMessage } from '@/lib/use-api';
import { DEVANAGARI_FONTS, LATIN_FONTS } from '@trieagle/template-schema';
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
  const { layout, ready } = usePageLayout(data);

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

  // ── Dragging and resizing ──
  const drag = useRef<{ id: string; mode: 'move' | 'resize'; sx: number; sy: number; orig: DBlock } | null>(null);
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
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !sel.isProtected) {
        e.preventDefault();
        if (window.confirm(`Delete “${sel.name}”? This cannot be undone.`)) {
          setSelectedId(null);
          void send([{ op: 'delete', id: sel.id }], null);
        }
      } else if (e.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sel, editable, canProtected, update, send]);

  // ── Adding blocks ──
  const add = (type: string, styleKey: string | null, w: number, h: number) => {
    if (!data) return;
    const g = data.page.grid;
    const name = `${(BLOCK_LABEL[type] ?? type).toLowerCase().replace(/\s+/g, '-')}-${Math.floor(Math.random() * 900 + 100)}`;
    void send([{ op: 'create', type, name, xMm: g.margins.left, yMm: g.margins.top + 20, widthMm: w, heightMm: h, styleKey: styleKey && data.typography[styleKey] ? styleKey : null }], null).then(() => {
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
          </div>
        )}
        <span className="ml-auto text-ink-2" role="status">
          {saving ? 'Saving…' : !ready ? 'Loading fonts…' : editable ? 'All changes saved' : 'Read-only'}
        </span>
      </div>
      {conflict && (
        <div className="border-b border-warning bg-warning-tint px-4 py-2 text-[13px]">
          Someone else changed this page. Your last change was not saved. <button className="font-semibold text-navy underline" onClick={() => void load()}>Reload the latest version</button>
        </div>
      )}
      {status && (
        <div className="px-4 pt-2">
          <Notice tone={status.tone}>{status.text}</Notice>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto bg-desk p-6" onPointerDown={(e) => e.target === e.currentTarget && setSelectedId(null)}>
          <Rulers data={data} zoom={zoom}>
            <PageCanvas data={data} layout={layout} zoom={zoom} guides={guides} selectedId={selectedId} interactive onBlockPointerDown={onBlockPointerDown} onBackgroundPointerDown={() => setSelectedId(null)} canEditProtected={canProtected} referenceOpacity={refOpacity} />
          </Rulers>
        </div>
        <aside className="w-[340px] shrink-0 overflow-y-auto border-l border-border bg-paper p-4 text-[13px]" aria-label="Inspector">
          {sel ? <Inspector key={sel.id} b={sel} data={data} issueId={id} pageNo={pageNo} editable={editable} canProtected={canProtected} update={update} send={send} onReplace={setData} setStatus={setStatus} /> : <PageInfo data={data} issueId={id} editable={editable} onSaved={load} setStatus={setStatus} />}
          <Layers data={data} selectedId={selectedId} onSelect={setSelectedId} editable={editable} update={update} />
          <h2 className="mb-2 mt-6 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Checks ({problems.length})</h2>
          {problems.length === 0 ? (
            <p className="text-success">No problems on this page.</p>
          ) : (
            <ul className="space-y-2">
              {problems.map((p, i) => (
                <li key={i}>
                  <button onClick={() => setSelectedId(p.blockId)} className={cx('w-full text-left hover:underline', p.level === 'error' ? 'text-danger' : 'text-warning')}>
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

function PageInfo({ data, issueId, editable, onSaved, setStatus }: { data: DPage; issueId: string; editable: boolean; onSaved: () => Promise<void>; setStatus: InspectorProps['setStatus'] }) {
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
      {editable && <PageSettings data={data} issueId={issueId} onSaved={onSaved} setStatus={setStatus} />}
    </div>
  );
}

/** Page purpose and grid (columns, gutter, margins). Changing the grid moves guides and snapping, never elements. */
function PageSettings({ data, issueId, onSaved, setStatus }: { data: DPage; issueId: string; onSaved: () => Promise<void>; setStatus: InspectorProps['setStatus'] }) {
  const g = data.page.grid;
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const n = (k: string) => Number(f.get(k));
    try {
      await api(`/newspapers/${issueId}/pages/${data.page.pageNumber}/meta`, { method: 'PATCH', body: JSON.stringify({ label: String(f.get('label') || '').trim() || null, columns: n('columns'), gutterMm: n('gutter'), margins: { top: n('mt'), right: n('mr'), bottom: n('mb'), left: n('ml') } }) });
      await onSaved();
      setStatus({ tone: 'success', text: 'Page settings saved. Elements were not moved; adjust them to the new grid if needed.' });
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
}

function Inspector({ b, data, issueId, pageNo, editable, canProtected, update, send, onReplace, setStatus }: InspectorProps) {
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
      setStatus(res.warnings?.length ? { tone: 'info', text: res.warnings.join(' ') } : { tone: 'success', text: 'Story placed.' });
    } catch (e) {
      setStatus({ tone: 'error', text: errorMessage(e) });
    }
  }
  async function unplace() {
    try {
      onReplace(await api<DPage>(`/newspapers/${issueId}/pages/${pageNo}/unplace`, { method: 'POST', body: JSON.stringify({ group, expectedRevision: data.page.revision }) }));
      setStatus({ tone: 'success', text: 'Story removed from the page.' });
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
          <strong>Protected zone.</strong> {b.protectedReason} {canProtected ? 'You may adjust it; changes are recorded in the audit log.' : 'It cannot be moved, resized, hidden or deleted.'}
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
          <input type="checkbox" checked={b.isLocked} disabled={!editable} onChange={(e) => void update(b, { isLocked: e.target.checked })} /> Locked
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={b.isHidden} disabled={!editable || (b.isProtected && !canProtected)} onChange={(e) => void update(b, { isHidden: e.target.checked })} /> Hidden
        </label>
      </div>
      {editable && <Arrange b={b} data={data} issueId={issueId} geoLocked={geoLocked} update={update} send={send} setStatus={setStatus} />}
      {editable && (textBlock || b.type === 'TEXT_FLOW') && !b.isProtected && <TextStyleEditor b={b} data={data} update={update} />}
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
          <MediaPicker open={mediaOpen} onClose={() => setMediaOpen(false)} onPick={(m) => { setMediaOpen(false); void update(b, { mediaId: m.id }); }} />
        </div>
      )}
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
      {editable && !b.isProtected && (
        <Button
          size="sm"
          variant="danger"
          className="mt-5"
          onClick={() => {
            if (window.confirm(`Delete “${b.name}”? This cannot be undone.`)) void send([{ op: 'delete', id: b.id }], null);
          }}
        >
          Delete block
        </Button>
      )}
    </div>
  );
}

/** “Write story here”: headline, story text and photo typed straight onto the page — no Article needed. */
function WriteStory({ data, issueId, pageNo, group, blocks, onClose, onSaved }: { data: DPage; issueId: string; pageNo: number; group: string; blocks: DBlock[]; onClose: () => void; onSaved: (d: DPage) => void }) {
  const has = (t: string) => blocks.some((x) => x.type === t);
  const val = (t: string) => blocks.find((x) => x.type === t)?.content?.text ?? '';
  const head = blocks.filter((x) => x.type === 'TEXT_FLOW').find((x) => !blocks.some((o) => o.nextBlockId === x.id));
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

/** Font, size, line spacing, alignment and paragraph spacing for one element. Text never shrinks below the style limits; overflow is flagged instead. */
function TextStyleEditor({ b, data, update }: { b: DBlock; data: DPage; update: InspectorProps['update'] }) {
  const st = styleFor(b, data.typography);
  const lang = data.page.language ?? data.issue.language;
  const fonts = lang === 'hi' ? DEVANAGARI_FONTS : LATIN_FONTS;
  // Always save the complete style: an element that used the design's shared style gets its own full copy.
  const set = (patch: Record<string, unknown>) => void update(b, { style: { ...st, ...patch } });
  return (
    <div data-testid="text-style">
      <p className={sectionTitle}>Text style</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 flex flex-col gap-0.5"><span className="text-[11.5px] text-ink-2">Font</span>
          <select value={(fonts as readonly string[]).includes(st.fontFamily) ? st.fontFamily : fonts[0]} onChange={(e) => set({ fontFamily: e.target.value })} className="h-8 border border-border px-1">
            {fonts.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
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
