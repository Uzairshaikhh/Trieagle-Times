'use client';

import { useEffect, useRef, useState, type PointerEvent as RPE } from 'react';
import { cx } from '@trieagle/ui';

export type RegionType = 'MASTHEAD' | 'FOLIO' | 'HEADLINE' | 'SUBHEADLINE' | 'KICKER' | 'TEXT_FLOW' | 'IMAGE' | 'CAPTION' | 'AD_ZONE' | 'IMPRINT' | 'RULE' | 'SECTION_LABEL' | 'BOX';
export interface Region {
  id: string;
  type: RegionType;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  columns?: number;
  group?: string;
  hint?: { fontSizePt?: number; fontName?: string; legacyEncoding?: boolean; sample?: string };
  props?: Record<string, unknown>;
  source: 'auto' | 'manual';
}
export interface ReconPage {
  pageNumber: number;
  language?: 'en' | 'hi' | null;
  role?: string | null;
  columns?: number;
  gutterMm?: number;
  regions: Region[];
}

export const REGION_LABEL: Record<RegionType, string> = {
  MASTHEAD: 'Masthead',
  FOLIO: 'Folio / page header',
  HEADLINE: 'Headline',
  SUBHEADLINE: 'Deck / sub-headline',
  KICKER: 'Dateline / kicker',
  TEXT_FLOW: 'Article text',
  IMAGE: 'Photo / graphic',
  CAPTION: 'Caption',
  AD_ZONE: 'Advertisement',
  IMPRINT: 'Imprint',
  RULE: 'Rule (line)',
  SECTION_LABEL: 'Section label',
  BOX: 'Box',
};
const COLOR: Record<RegionType, string> = {
  MASTHEAD: '#0B2545',
  FOLIO: '#2459A8',
  HEADLINE: '#C8102E',
  SUBHEADLINE: '#8b3a3a',
  KICKER: '#a6814d',
  TEXT_FLOW: '#1e6b3a',
  IMAGE: '#6a3d9a',
  CAPTION: '#777777',
  AD_ZONE: '#b8860b',
  IMPRINT: '#0B2545',
  RULE: '#333333',
  SECTION_LABEL: '#2459A8',
  BOX: '#555555',
};

const r1 = (n: number) => Math.round(n * 10) / 10;
let counter = 0;
const newId = () => `m${Date.now().toString(36)}${(counter++).toString(36)}`;

/**
 * Manual reconstruction: the original page sits underneath as a reference layer (its
 * opacity can be changed or hidden); coloured regions on top are what becomes editable.
 * Draw a region by dragging on the page, move it by dragging, resize with the corner.
 */
export function ReconstructionEditor({ page, preview, widthMm, heightMm, editable, onChange }: { page: ReconPage; preview: string | null; widthMm: number; heightMm: number; editable: boolean; onChange: (p: ReconPage) => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [drawType, setDrawType] = useState<RegionType>('TEXT_FLOW');
  const [opacity, setOpacity] = useState(0.85);
  const [showRef, setShowRef] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'draw' | 'move' | 'resize'; id: string; sx: number; sy: number; orig: Region } | null>(null);
  const W = 640;
  const scale = W / widthMm; // px per mm
  const H = heightMm * scale;
  const sel = page.regions.find((r) => r.id === selected) ?? null;

  useEffect(() => setSelected(null), [page.pageNumber]);

  const toMm = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(widthMm, (e.clientX - r.left) / scale)), y: Math.max(0, Math.min(heightMm, (e.clientY - r.top) / scale)) };
  };
  const update = (id: string, patch: Partial<Region>) => onChange({ ...page, regions: page.regions.map((r) => (r.id === id ? { ...r, ...patch, source: 'manual' } : r)) });

  const down = (e: RPE, mode: 'draw' | 'move' | 'resize', region?: Region) => {
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = toMm(e);
    if (mode === 'draw') {
      const r: Region = { id: newId(), type: drawType, xMm: r1(p.x), yMm: r1(p.y), widthMm: 1, heightMm: 1, ...(drawType === 'TEXT_FLOW' ? { columns: 1 } : {}), source: 'manual' };
      onChange({ ...page, regions: [...page.regions, r] });
      setSelected(r.id);
      drag.current = { mode: 'resize', id: r.id, sx: p.x, sy: p.y, orig: r };
    } else {
      setSelected(region!.id);
      drag.current = { mode, id: region!.id, sx: p.x, sy: p.y, orig: region! };
    }
  };
  const move = (e: RPE) => {
    const d = drag.current;
    if (!d) return;
    const p = toMm(e);
    const dx = p.x - d.sx;
    const dy = p.y - d.sy;
    if (d.mode === 'move') update(d.id, { xMm: r1(Math.max(0, Math.min(widthMm - d.orig.widthMm, d.orig.xMm + dx))), yMm: r1(Math.max(0, Math.min(heightMm - d.orig.heightMm, d.orig.yMm + dy))) });
    else update(d.id, { widthMm: r1(Math.max(2, d.orig.widthMm + dx)), heightMm: r1(Math.max(1, d.orig.heightMm + dy)) });
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d) {
      const r = page.regions.find((x) => x.id === d.id);
      if (r && (r.widthMm < 3 || r.heightMm < 1)) onChange({ ...page, regions: page.regions.filter((x) => x.id !== d.id) });
    }
  };

  return (
    <div className="flex flex-wrap gap-6">
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-3 text-[13px]">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={showRef} onChange={(e) => setShowRef(e.target.checked)} /> Show original (reference layer)
          </label>
          <label className="flex items-center gap-1">
            Opacity <input type="range" min={0.1} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} aria-label="Reference layer opacity" />
          </label>
          {editable && (
            <label className="flex items-center gap-1">
              Draw:
              <select value={drawType} onChange={(e) => setDrawType(e.target.value as RegionType)} className="h-8 border border-border px-1" aria-label="Region type to draw">
                {Object.entries(REGION_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div
          ref={box}
          data-testid="recon-canvas"
          onPointerDown={(e) => down(e, 'draw')}
          onPointerMove={move}
          onPointerUp={up}
          className={cx('tt-print-scope relative select-none border border-border bg-white', editable && 'cursor-crosshair')}
          style={{ width: W, height: H, touchAction: 'none' }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview && showRef && <img src={preview} alt={`Original page ${page.pageNumber}`} draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" style={{ opacity }} />}
          {page.regions.map((r) => (
            <div
              key={r.id}
              data-region={r.type}
              onPointerDown={(e) => down(e, 'move', r)}
              title={`${REGION_LABEL[r.type]}${r.group ? ` · ${r.group}` : ''}`}
              className="absolute"
              style={{ left: r.xMm * scale, top: r.yMm * scale, width: r.widthMm * scale, height: Math.max(2, r.heightMm * scale), border: `2px ${r.source === 'auto' ? 'dashed' : 'solid'} ${COLOR[r.type]}`, background: `${COLOR[r.type]}${r.id === selected ? '40' : '1f'}`, cursor: editable ? 'move' : 'default' }}
            >
              <span className="pointer-events-none absolute left-0 top-0 px-1 text-[9px] font-bold text-white" style={{ background: COLOR[r.type] }}>
                {REGION_LABEL[r.type]}
                {r.type === 'TEXT_FLOW' && r.columns && r.columns > 1 ? ` ×${r.columns}` : ''}
              </span>
              {editable && r.id === selected && <span onPointerDown={(e) => down(e, 'resize', r)} aria-label="Resize" className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize bg-[#2a78d6]" />}
            </div>
          ))}
        </div>
        <p className="mt-1 text-[12px] text-ink-2">Dashed = suggested automatically from the file (check it). Solid = drawn or corrected by hand.</p>
      </div>
      <aside className="w-[300px] space-y-4 text-[13px]">
        <fieldset className="border border-border p-3">
          <legend className="px-1 font-semibold">Page {page.pageNumber}</legend>
          <label className="mb-2 flex items-center justify-between gap-2">
            Language
            <select disabled={!editable} value={page.language ?? 'en'} onChange={(e) => onChange({ ...page, language: e.target.value as 'en' | 'hi' })} className="h-8 border border-border px-1" aria-label="Page language">
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </select>
          </label>
          <label className="mb-2 flex items-center justify-between gap-2">
            Page role
            <select disabled={!editable} value={page.role ?? ''} onChange={(e) => onChange({ ...page, role: e.target.value || null })} className="h-8 border border-border px-1" aria-label="Page role">
              <option value="">Automatic</option>
              <option value="FRONT">Front page</option>
              <option value="NATIONAL_STATE">Inside (national)</option>
              <option value="CITY_REGIONAL">Inside (city)</option>
              <option value="INSIDE">Inside</option>
              <option value="BACK">Back page</option>
            </select>
          </label>
          <label className="flex items-center justify-between gap-2">
            Gutter between text columns (mm)
            <input disabled={!editable} type="number" min={0} max={12} step={0.5} value={page.gutterMm ?? 4} onChange={(e) => onChange({ ...page, gutterMm: Number(e.target.value) })} className="h-8 w-16 border border-border px-1" />
          </label>
          <p className="mt-2 text-ink-2">{page.regions.length} regions</p>
          {editable && (
            <button type="button" className="mt-1 text-danger underline" onClick={() => window.confirm('Remove every region on this page?') && onChange({ ...page, regions: [] })}>
              Clear page
            </button>
          )}
        </fieldset>
        {sel ? (
          <fieldset className="border border-border p-3" data-testid="region-panel">
            <legend className="px-1 font-semibold">Selected region</legend>
            <label className="mb-2 flex items-center justify-between gap-2">
              Type
              <select disabled={!editable} value={sel.type} onChange={(e) => update(sel.id, { type: e.target.value as RegionType })} className="h-8 border border-border px-1" aria-label="Region type">
                {Object.entries(REGION_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div className="mb-2 grid grid-cols-2 gap-2">
              {(['xMm', 'yMm', 'widthMm', 'heightMm'] as const).map((k) => (
                <label key={k} className="flex flex-col">
                  {k === 'xMm' ? 'Left' : k === 'yMm' ? 'Top' : k === 'widthMm' ? 'Width' : 'Height'} (mm)
                  <input disabled={!editable} type="number" step={0.1} value={sel[k]} onChange={(e) => update(sel.id, { [k]: Number(e.target.value) })} className="h-8 border border-border px-1" />
                </label>
              ))}
            </div>
            {sel.type === 'TEXT_FLOW' && (
              <label className="mb-2 flex items-center justify-between">
                Columns inside this frame
                <input disabled={!editable} type="number" min={1} max={8} value={sel.columns ?? 1} onChange={(e) => update(sel.id, { columns: Number(e.target.value) })} className="h-8 w-16 border border-border px-1" />
              </label>
            )}
            {['HEADLINE', 'SUBHEADLINE', 'TEXT_FLOW', 'IMAGE', 'KICKER', 'CAPTION'].includes(sel.type) && (
              <label className="mb-2 flex items-center justify-between gap-2">
                Story group
                <input disabled={!editable} value={sel.group ?? ''} placeholder="automatic" onChange={(e) => update(sel.id, { group: e.target.value || undefined })} className="h-8 w-32 border border-border px-1" />
              </label>
            )}
            {['HEADLINE', 'SUBHEADLINE'].includes(sel.type) && (
              <label className="mb-2 flex items-center gap-2">
                <input disabled={!editable} type="checkbox" checked={sel.props?.['layer'] === 'overlay'} onChange={(e) => update(sel.id, { props: { ...(sel.props ?? {}), layer: e.target.checked ? 'overlay' : 'base', textShadow: e.target.checked ? 'dark' : undefined } })} />
                Set over the photograph
              </label>
            )}
            {sel.type === 'FOLIO' && (
              <label className="mb-2 flex items-center justify-between gap-2">
                Style
                <select disabled={!editable} value={String(sel.props?.['variant'] ?? 'blue-bar')} onChange={(e) => update(sel.id, { props: { ...(sel.props ?? {}), variant: e.target.value } })} className="h-8 border border-border px-1">
                  <option value="blue-bar">Blue bar with logo</option>
                  <option value="rule">Line with page number</option>
                </select>
              </label>
            )}
            {sel.type === 'MASTHEAD' && (
              <label className="mb-2 flex items-center justify-between gap-2">
                Masthead
                <select disabled={!editable} value={String(sel.props?.['composition'] ?? 'trieagle-official')} onChange={(e) => update(sel.id, { props: { ...(sel.props ?? {}), composition: e.target.value } })} className="h-8 border border-border px-1">
                  <option value="trieagle-official">Official (ears + blue strip)</option>
                  <option value="centred-with-ears">Classic centred</option>
                </select>
              </label>
            )}
            {sel.type === 'RULE' && (
              <label className="mb-2 flex items-center justify-between gap-2">
                Line
                <select disabled={!editable} value={String(sel.props?.['style'] ?? 'dotted')} onChange={(e) => update(sel.id, { props: { ...(sel.props ?? {}), style: e.target.value } })} className="h-8 border border-border px-1">
                  <option value="dotted">Dotted</option>
                  <option value="solid">Solid</option>
                </select>
              </label>
            )}
            {sel.hint && (
              <p className="mb-2 text-[12px] text-ink-2">
                From the file: {sel.hint.fontName ?? '—'}
                {sel.hint.fontSizePt ? ` · ${sel.hint.fontSizePt} pt` : ''}
                {sel.hint.legacyEncoding ? ' · legacy (non-Unicode) Hindi — text not reusable' : sel.hint.sample ? ` · “${sel.hint.sample.slice(0, 50)}”` : ''}
              </p>
            )}
            {editable && (
              <button type="button" className="text-danger underline" onClick={() => { onChange({ ...page, regions: page.regions.filter((r) => r.id !== sel.id) }); setSelected(null); }}>
                Delete region
              </button>
            )}
          </fieldset>
        ) : (
          <p className="text-ink-2">{editable ? 'Select a region to change it, or drag on the page to draw a new one.' : 'This design is locked.'}</p>
        )}
      </aside>
    </div>
  );
}
