'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

export interface DayPoint {
  date: string; // YYYY-MM-DD (IST)
  en: number;
  hi: number;
}

/**
 * Stories published per day, stacked by language.
 * Palette validated with the dataviz validator (light surface): blue #2a78d6 (English),
 * orange #eb6834 (Hindi) — all six checks pass, CVD ΔE 24.7. Dark surface #18202b: marks 3.7:1
 * and 5.1:1 (≥ 3:1); grid and labels follow the theme tokens.
 * Marks: columns ≤ 24 px, 4 px rounded top, square baseline, 2 px surface gap between
 * stacked segments; recessive grid; legend with totals; hover tooltip; table view.
 */
const SERIES: { key: 'en' | 'hi'; label: string; color: string }[] = [
  { key: 'en' as const, label: 'English', color: '#2a78d6' },
  { key: 'hi' as const, label: 'Hindi', color: '#eb6834' },
];
const H = 200;
const PAD = { top: 12, right: 8, bottom: 26, left: 32 };

const dayLabel = (d: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));

function niceMax(v: number) {
  if (v <= 4) return 4;
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  return Math.ceil(v / step) * step;
}

/** SVG path for a column segment; only the top segment gets rounded corners. */
function segPath(x: number, y: number, w: number, h: number, roundTop: boolean) {
  const r = roundTop ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h}V${y + r}${r ? `Q${x},${y} ${x + r},${y}` : ''}H${x + w - r}${r ? `Q${x + w},${y} ${x + w},${y + r}` : ''}V${y + h}Z`;
}

export function PublishingChart({ data, series = SERIES, caption = 'Stories published per day · last 30 days', unit = 'stories' }: { data: DayPoint[]; series?: { key: 'en' | 'hi'; label: string; color: string }[]; caption?: string; unit?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, Math.floor(e!.contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [asTable]); // the chart container remounts when returning from the table view

  const totals = useMemo(() => ({ en: data.reduce((s, d) => s + d.en, 0), hi: data.reduce((s, d) => s + d.hi, 0) }), [data]);
  const max = niceMax(Math.max(1, ...data.map((d) => d.en + d.hi)));
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / data.length;
  const barW = Math.min(24, Math.max(4, band * 0.62));
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];

  return (
    <figure className="border border-border bg-paper p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        <figcaption className="text-[13px] font-semibold text-ink">{caption}</figcaption>
        <div className="flex items-center gap-5 text-[12.5px] text-ink-2">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: s.color }} />
              {s.label} <span className="font-semibold tabular-nums text-ink">{totals[s.key]}</span>
            </span>
          ))}
          <button className="underline-offset-2 hover:underline" onClick={() => setAsTable((v) => !v)}>
            {asTable ? 'View chart' : 'View as table'}
          </button>
        </div>
      </div>

      {asTable ? (
        <div className="max-h-[220px] overflow-y-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-ink-2">
                <th className="py-1 font-medium">Date</th>
                {series.map((s) => <th key={s.key} className="py-1 text-right font-medium">{s.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {[...data].reverse().map((d) => (
                <tr key={d.date} className="border-t border-border">
                  <td className="py-1">{dayLabel(d.date)}</td>
                  {series.map((s) => <td key={s.key} className="py-1 text-right tabular-nums">{d[s.key]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={wrap} className="relative" onMouseLeave={() => setHover(null)}>
          <svg width={width} height={H} role="img" aria-label={`${caption}: ${series.map((s) => `${totals[s.key]} ${s.label}`).join(', ')}`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? 'stroke-rule' : 'stroke-border'} strokeWidth={1} />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} className="fill-ink-2 tabular-nums">
                  {t}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const x = PAD.left + i * band + (band - barW) / 2;
              let base = 0;
              const segs = series.filter((s) => d[s.key] > 0);
              return (
                <g key={d.date} opacity={hover === null || hover === i ? 1 : 0.45}>
                  {segs.map((s, si) => {
                    const v = d[s.key];
                    const top = y(base + v);
                    const bottom = y(base);
                    base += v;
                    // 2 px surface gap above each segment that has another on top of it.
                    const h = Math.max(1, bottom - top - (si < segs.length - 1 ? 2 : 0));
                    return <path key={s.key} d={segPath(x, bottom - h, barW, h, si === segs.length - 1)} fill={s.color} />;
                  })}
                  {/* hit target: the whole column band */}
                  <rect x={PAD.left + i * band} y={PAD.top} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} />
                  {(i === 0 || i === data.length - 1 || (i % 7 === 0 && data.length - 1 - i >= 4)) && (
                    <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize={11} className="fill-ink-2">
                      {dayLabel(d.date)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {hover !== null && data[hover] && (
            <div
              role="tooltip"
              className="pointer-events-none absolute z-10 min-w-36 border border-border bg-paper px-3 py-2 text-[12px] shadow-lift"
              style={{ left: Math.min(PAD.left + hover * band + band / 2 + 10, width - 160), top: 8 }}
            >
              <p className="mb-1 font-semibold text-ink">{dayLabel(data[hover]!.date)}</p>
              {series.map((s) => (
                <p key={s.key} className="flex items-center justify-between gap-4 text-ink-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden className="inline-block h-2 w-2 rounded-[2px]" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span className="font-semibold tabular-nums text-ink">{data[hover]![s.key]}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
