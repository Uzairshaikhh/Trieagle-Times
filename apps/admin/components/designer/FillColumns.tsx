'use client';

/**
 * Fill columns: choose columns of the page (any of them, side by side or not) and what goes in them —
 * a colour, a text box, a headline, a photo, an advertisement space, a caption, a rule or an outlined
 * box — and how high: the free space in those columns, the whole column, or from–to in millimetres.
 * One element is made for each run of neighbouring columns, exactly on the column grid.
 */
import { useMemo, useState } from 'react';
import { TEXT_COLOURS } from '@trieagle/template-schema';
import { Button } from '@trieagle/ui';
import type { DPage } from '@/lib/designer';

export interface FillCreate {
  op: 'create';
  type: string;
  name: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  styleKey: string | null;
  zIndex?: number;
  content?: { props: Record<string, unknown> };
}

type Kind = 'colour' | 'text' | 'headline' | 'photo' | 'ad' | 'caption' | 'rule' | 'outline';
const KINDS: { k: Kind; label: string; type: string; style: string | null; fixedH?: number }[] = [
  { k: 'colour', label: 'Colour', type: 'BOX', style: null },
  { k: 'text', label: 'Text box', type: 'TEXT_FLOW', style: 'bodyText' },
  { k: 'headline', label: 'Headline', type: 'HEADLINE', style: 'headline', fixedH: 20 },
  { k: 'photo', label: 'Photo', type: 'IMAGE', style: null },
  { k: 'ad', label: 'Advertisement space', type: 'AD_ZONE', style: null },
  { k: 'caption', label: 'Caption', type: 'CAPTION', style: 'caption', fixedH: 8 },
  { k: 'rule', label: 'Line (rule)', type: 'RULE', style: null, fixedH: 2 },
  { k: 'outline', label: 'Outlined box', type: 'BOX', style: null },
];
type Range = 'free' | 'whole' | 'custom';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Column runs: [[0,1],[3]] for columns 1, 2 and 4 (0-based). */
function runs(cols: number[]): number[][] {
  const out: number[][] = [];
  for (const c of [...cols].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && last[last.length - 1] === c - 1) last.push(c);
    else out.push([c]);
  }
  return out;
}

export function FillColumns({ data, onCreate, onClose }: { data: DPage; onCreate: (ops: FillCreate[], summary: string) => void; onClose: () => void }) {
  const g = data.page.grid;
  const N = g.columns;
  const colW = (data.page.widthMm - g.margins.left - g.margins.right - g.gutterMm * (N - 1)) / N;
  const [cols, setCols] = useState<number[]>([0]);
  const [kind, setKind] = useState<Kind>('colour');
  const [range, setRange] = useState<Range>('free');
  const [from, setFrom] = useState(String(g.margins.top));
  const [to, setTo] = useState(String(r2(data.page.heightMm - g.margins.bottom)));
  const [colour, setColour] = useState<string | null>('#f3e7c9');
  const [error, setError] = useState<string | null>(null);
  const def = KINDS.find((x) => x.k === kind)!;
  const top = g.margins.top;
  const bottom = data.page.heightMm - g.margins.bottom;
  const withColour = kind === 'colour' || kind === 'text' || kind === 'headline';

  /** Largest empty height in an x-range (colour blocks behind the stories do not count as taking room). */
  const freeIn = useMemo(
    () => (x0: number, x1: number) => {
      const busy = data.blocks
        .filter((b) => !b.isHidden && !(b.type === 'BOX' && b.content?.props?.['background'] === true) && b.xMm < x1 - 0.5 && b.xMm + b.widthMm > x0 + 0.5)
        .map((b) => [Math.max(top, b.yMm), Math.min(bottom, b.yMm + b.heightMm)] as [number, number])
        .filter(([a, b]) => b > a)
        .sort((a, b) => a[0] - b[0]);
      let best: [number, number] | null = null;
      let y = top;
      for (const [a, b] of [...busy, [bottom, bottom] as [number, number]]) {
        if (a - y > (best ? best[1] - best[0] : 0)) best = [y, a];
        y = Math.max(y, b);
      }
      return best && best[1] - best[0] >= 6 ? best : null;
    },
    [data.blocks, top, bottom],
  );

  const make = () => {
    setError(null);
    if (!cols.length) return setError('Choose at least one column.');
    const ops: FillCreate[] = [];
    const missing: string[] = [];
    for (const run of runs(cols)) {
      const x = g.margins.left + run[0]! * (colW + g.gutterMm);
      const w = run.length * colW + (run.length - 1) * g.gutterMm;
      let y0: number, y1: number;
      if (range === 'whole') [y0, y1] = [top, bottom];
      else if (range === 'custom') {
        y0 = Number(from);
        y1 = Number(to);
        if (!(y1 - y0 >= 2) || y0 < 0 || y1 > data.page.heightMm) return setError('Enter a “from” and “to” inside the page, at least 2 mm apart.');
      } else {
        const f = freeIn(x, x + w);
        if (!f) {
          missing.push(run.map((c) => c + 1).join('–'));
          continue;
        }
        [y0, y1] = f;
      }
      // Headlines, captions and rules sit at the top of the chosen height at their usual depth.
      const h = def.fixedH && range !== 'custom' ? Math.min(def.fixedH, y1 - y0) : y1 - y0;
      const props: Record<string, unknown> = {};
      if (kind === 'colour') Object.assign(props, { fill: colour ?? '#f3e7c9', background: true, border: false });
      if (kind === 'outline') Object.assign(props, { background: true, border: true });
      if ((kind === 'text' || kind === 'headline') && colour) props['fill'] = colour;
      const name = `${def.k}-col${run.map((c) => c + 1).join('')}-${Math.floor(Math.random() * 900 + 100)}`;
      ops.push({
        op: 'create',
        type: def.type,
        name,
        xMm: r2(x),
        yMm: r2(y0),
        widthMm: r2(w),
        heightMm: r2(Math.max(2, h)),
        styleKey: def.style && data.typography[def.style] ? def.style : null,
        ...(kind === 'colour' || kind === 'outline' ? { zIndex: -5 } : {}),
        ...(Object.keys(props).length ? { content: { props } } : {}),
      });
    }
    if (!ops.length) return setError(`No free space in column${missing.length > 1 || missing[0]?.includes('–') ? 's' : ''} ${missing.join(', ')}. Choose “Whole column” or “From – to”.`);
    const cs = runs(cols).map((r) => (r.length > 1 ? `${r[0]! + 1}–${r[r.length - 1]! + 1}` : `${r[0]! + 1}`)).join(', ');
    onCreate(ops, `${def.label} added in column${cols.length > 1 ? 's' : ''} ${cs}.${missing.length ? ` No free space in ${missing.join(', ')}.` : ''}${kind === 'text' || kind === 'headline' ? ' Select it to type, or “Use for a story”.' : kind === 'photo' ? ' Select it to choose a photo.' : ''}`);
  };

  const box = 'h-8 border border-border px-1 text-[12.5px]';
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-border bg-warm px-4 py-2 text-[12.5px]" data-testid="fill-columns">
      <div>
        <p className="mb-0.5 font-semibold">Columns</p>
        <div className="flex gap-1" role="group" aria-label="Columns to fill">
          {Array.from({ length: N }, (_, i) => (
            <label key={i} className={`flex h-8 w-8 cursor-pointer items-center justify-center border ${cols.includes(i) ? 'border-navy bg-navy-solid text-white' : 'border-border bg-paper'}`}>
              <input type="checkbox" className="sr-only" checked={cols.includes(i)} onChange={(e) => setCols((c) => (e.target.checked ? [...c, i] : c.filter((x) => x !== i)))} aria-label={`Column ${i + 1}`} data-testid={`fill-col-${i + 1}`} />
              {i + 1}
            </label>
          ))}
        </div>
      </div>
      <label className="flex flex-col gap-0.5">
        <span className="font-semibold">Fill with</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={box} data-testid="fill-kind">
          {KINDS.map((x) => <option key={x.k} value={x.k}>{x.label}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="font-semibold">Height</span>
        <select value={range} onChange={(e) => setRange(e.target.value as Range)} className={box} data-testid="fill-range">
          <option value="free">Free space in the column</option>
          <option value="whole">Whole column (top to bottom)</option>
          <option value="custom">From – to (mm)</option>
        </select>
      </label>
      {range === 'custom' && (
        <div className="flex items-end gap-1">
          <label className="flex flex-col gap-0.5"><span>From</span><input value={from} onChange={(e) => setFrom(e.target.value)} type="number" step="1" className={`${box} w-20`} aria-label="From (mm)" /></label>
          <label className="flex flex-col gap-0.5"><span>to (mm)</span><input value={to} onChange={(e) => setTo(e.target.value)} type="number" step="1" className={`${box} w-20`} aria-label="To (mm)" /></label>
        </div>
      )}
      {withColour && (
        <div>
          <p className="mb-0.5 font-semibold">{kind === 'colour' ? 'Colour' : 'Background colour'}</p>
          <div className="flex flex-wrap items-center gap-1">
            {kind !== 'colour' && (
              <button type="button" onClick={() => setColour(null)} className={`h-6 border px-1 text-[11px] ${colour === null ? 'outline outline-2 outline-offset-1 outline-ink' : 'border-border'}`}>None</button>
            )}
            {['#f3e7c9', '#fde2e2', '#dbeafe', '#dcfce7', '#fef3c7', '#ede9fe', ...TEXT_COLOURS.map((c) => c.hex)].map((c) => (
              <button key={c} type="button" aria-label={`Colour ${c}`} onClick={() => setColour(c)} className={`h-6 w-6 border ${colour === c ? 'outline outline-2 outline-offset-1 outline-ink' : 'border-border'}`} style={{ background: c }} />
            ))}
            <input type="color" value={colour ?? '#ffffff'} onChange={(e) => setColour(e.target.value)} aria-label="Any colour" className="h-6 w-7 cursor-pointer border border-border p-0" data-testid="fill-colour" />
          </div>
        </div>
      )}
      <div className="flex gap-1">
        <Button size="sm" onClick={make} data-testid="fill-make">Fill</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
      {error && <p className="w-full text-danger" role="alert">{error}</p>}
      <p className="w-full text-[11.5px] text-ink-2">Colours and outlined boxes go behind the page’s text and photos. Anything added can be moved, resized or deleted like any other element.</p>
    </div>
  );
}
