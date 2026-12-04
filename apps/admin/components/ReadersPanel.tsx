'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { SectionLabel } from '@trieagle/ui';
import { api } from '@/lib/api-client';

interface Day { date: string; views: number; visitors: number; en: number; hi: number }
interface Readers {
  activeNow: number;
  today: Omit<Day, 'date'>;
  yesterday: Omit<Day, 'date'>;
  week: Day[];
  topToday: { id: string; views: number; headline: string; language: string | null }[];
  media: { videoViews: number; shortViews: number; podcastPlays: number; epaperViews: number; adViews: number; adClicks: number };
  counting: string;
}
const num = (v: number) => new Intl.NumberFormat('en-IN').format(v);
const dayLabel = (d: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

function Change({ now, before }: { now: number; before: number }) {
  if (!before) return <span className="text-ink-2">—</span>;
  const pct = Math.round(((now - before) / before) * 100);
  return <span className={pct >= 0 ? 'text-success' : 'text-danger'}>{pct >= 0 ? '▲' : '▼'} {Math.abs(pct)}% vs yesterday so far</span>;
}

/**
 * Genuine readership for the dashboard, refreshed every minute: one view per reader per page per
 * day; crawlers, headless browsers, newsroom previews and do-not-track readers are never counted.
 */
export function ReadersPanel() {
  const [d, setD] = useState<Readers | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => api<Readers>('/analytics/dashboard').then((x) => live && (setD(x), setErr(false))).catch(() => live && setErr(true));
    void load();
    const t = setInterval(() => !document.hidden && void load(), 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  if (err && !d) return <p className="text-[13px] text-danger">Reader figures could not be loaded.</p>;
  if (!d) return <p className="text-[13px] text-ink-2">Loading reader figures…</p>;
  const max = Math.max(1, ...d.week.map((w) => w.views));
  const ctr = d.media.adViews ? `${(Math.round((d.media.adClicks / d.media.adViews) * 1000) / 10).toFixed(1)}% click rate` : 'No ad views yet today';
  return (
    <section aria-labelledby="readers" data-testid="readers-panel">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
        <SectionLabel className="mb-0"><span id="readers">Readers — today</span></SectionLabel>
        <Link href="/analytics" className="text-[12.5px] font-semibold text-navy hover:underline">Full analytics →</Link>
      </div>
      <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
        <div className="border-t-2 border-ink pt-3">
          <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2"><span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-success" />Reading now</p>
          <p className="mt-1 font-serif text-[32px] font-semibold leading-none tabular-nums" data-testid="active-now">{num(d.activeNow)}</p>
          <p className="mt-1.5 text-[11.5px] text-ink-2">Different readers in the last 5 minutes</p>
        </div>
        <div className="border-t-2 border-ink pt-3">
          <p className="text-[12px] font-medium text-ink-2">Page views today</p>
          <p className="mt-1 font-serif text-[32px] font-semibold leading-none tabular-nums" data-testid="views-today">{num(d.today.views)}</p>
          <p className="mt-1.5 text-[11.5px]"><Change now={d.today.views} before={d.yesterday.views} /></p>
        </div>
        <div className="border-t-2 border-ink pt-3">
          <p className="text-[12px] font-medium text-ink-2">Readers today</p>
          <p className="mt-1 font-serif text-[32px] font-semibold leading-none tabular-nums">{num(d.today.visitors)}</p>
          <p className="mt-1.5 text-[11.5px] text-ink-2">Yesterday: {num(d.yesterday.visitors)}</p>
        </div>
        <div className="border-t-2 border-ink pt-3">
          <p className="text-[12px] font-medium text-ink-2">English / Hindi views</p>
          <p className="mt-1 font-serif text-[32px] font-semibold leading-none tabular-nums">{num(d.today.en)} <span className="text-[20px] text-ink-2">/ {num(d.today.hi)}</span></p>
          <p className="mt-1.5 text-[11.5px] text-ink-2">Today</p>
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <figure>
          <figcaption className="mb-3 text-[12px] font-semibold uppercase tracking-wider text-ink-2">Page views, last 7 days</figcaption>
          <div className="flex h-36 items-end gap-2 border-b border-ink/30" role="img" aria-label={d.week.map((w) => `${dayLabel(w.date)}: ${w.views} views`).join(', ')}>
            {d.week.map((w) => (
              <div key={w.date} className="group relative flex h-full flex-1 flex-col justify-end" title={`${dayLabel(w.date)}: ${num(w.views)} views, ${num(w.visitors)} readers`}>
                <span className="pointer-events-none absolute -top-1 left-1/2 hidden -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-shade px-2 py-1 text-[11px] text-white group-hover:block">{num(w.views)} views · {num(w.visitors)} readers</span>
                <div className="rounded-t-[4px] bg-navy-solid transition-colors group-hover:bg-brand-red" style={{ height: `${Math.max(w.views ? 3 : 0, (w.views / max) * 100)}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-2">{d.week.map((w) => <span key={w.date} className="flex-1 text-center text-[11px] text-ink-2">{dayLabel(w.date)}</span>)}</div>
        </figure>
        <div>
          <p className="mb-3 text-[12px] font-semibold uppercase tracking-wider text-ink-2">Most-read today</p>
          {d.topToday.length === 0 ? (
            <p className="text-[13px] text-ink-2">No story views yet today.</p>
          ) : (
            <ol className="space-y-2">
              {d.topToday.map((t, i) => (
                <li key={t.id} className="flex items-baseline gap-3 border-b border-border pb-2 text-[13.5px]">
                  <span className="w-4 font-serif font-semibold text-ink-2">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate" lang={t.language ?? undefined}>{t.headline}</span>
                  <span className="tabular-nums text-ink-2">{num(t.views)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <div className="mt-8 grid grid-cols-2 gap-x-8 gap-y-4 text-[13px] sm:grid-cols-3 lg:grid-cols-6">
        {[
          ['Video views', d.media.videoViews],
          ['Shorts views', d.media.shortViews],
          ['Podcast plays', d.media.podcastPlays],
          ['E-paper reads', d.media.epaperViews],
          ['Ad views', d.media.adViews],
          ['Ad clicks', d.media.adClicks],
        ].map(([l, v]) => (
          <div key={String(l)}>
            <p className="text-ink-2">{l}</p>
            <p className="font-serif text-[22px] font-semibold tabular-nums">{num(Number(v))}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11.5px] text-ink-2">{ctr}. {d.counting} Today starts at midnight India time.</p>
    </section>
  );
}
