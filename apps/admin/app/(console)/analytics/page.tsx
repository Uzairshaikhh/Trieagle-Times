'use client';

import { useState } from 'react';
import { Button, SectionLabel, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, td, th } from '@/components/Kit';
import { PublishingChart } from '@/components/PublishingChart';
import { getAccessToken } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

interface Overview {
  totals: { pageViews: number; visitors: number };
  daily: { date: string; pageViews: number; visitors: number }[];
  topArticles: { id: string; views: number; article: { headline: string; language: string } | null }[];
  categories: { key: string; views: number }[];
  sources: { key: string; views: number }[];
  devices: { key: string; views: number }[];
  editions: { key: string; views: number }[];
  languages: { key: string; views: number; visitors: number }[];
  epaper: { views: number; downloads: number };
  media?: {
    totals: { videoViews: number; shortViews: number; podcastPlays: number; adViews: number; adClicks: number };
    videos: { id: string; views: number; video: { title: string; language: string } | null }[];
    shorts: { id: string; views: number; video: { title: string; language: string } | null }[];
    podcasts: { id: string; plays: number; episode: { title: string; show: string; language: string } | null }[];
    ads: { bookingId: string; booking: string | null; advertiser: string | null; views: number; clicks: number; ctr: number | null }[];
  };
}

function Top({ title, rows, unit, empty }: { title: string; rows: { id: string; label: string; lang?: string; n: number }[]; unit: string; empty: string }) {
  return (
    <div>
      <SectionLabel className="mb-3">{title}</SectionLabel>
      <table className="w-full border-collapse bg-paper">
        <thead><tr><th className={th}>Title</th><th className={cx(th, 'text-right')}>{unit}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td className={td} lang={r.lang}>{r.label}</td><td className={cx(td, 'text-right tabular-nums')}>{n(r.n)}</td></tr>)}</tbody>
      </table>
      {rows.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-ink-2">{empty}</p>}
    </div>
  );
}
const n = (v: number) => new Intl.NumberFormat('en-IN').format(v);
const iso = (d: Date) => d.toISOString().slice(0, 10);

function Share({ title, rows }: { title: string; rows: { key: string; views: number }[] }) {
  const total = rows.reduce((s, r) => s + r.views, 0) || 1;
  return (
    <div>
      <SectionLabel className="mb-3">{title}</SectionLabel>
      {rows.length === 0 ? <p className="text-[13px] text-ink-2">No data.</p> : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.key} className="text-[13px]">
              <div className="flex justify-between"><span>{r.key}</span><span className="tabular-nums text-ink-2">{n(r.views)} · {Math.round((r.views / total) * 100)}%</span></div>
              <div className="mt-1 h-1.5 bg-neutral-50"><div className="h-full bg-[#2a78d6]" style={{ width: `${(r.views / total) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AnalyticsPage() {
  const { can } = useAuth();
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86400000)));
  const [to, setTo] = useState(iso(new Date()));
  const [lang, setLang] = useState('all');
  const qs = `from=${from}&to=${to}&language=${lang}`;
  const { data, error } = useApi<Overview>(`/analytics/overview?${qs}`);
  async function csv() {
    const res = await fetch(`/api/v1/analytics/overview?${qs}&format=csv`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
    const url = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href: url, download: `website-analytics-${from}-to-${to}.csv` }).click();
    URL.revokeObjectURL(url);
  }
  const sel = 'h-9 rounded-sm border border-border bg-paper px-2 text-sm';
  return (
    <>
      <PageHeader kicker="Website" title="Website analytics" description="Cookie-less and privacy-preserving: no reader is identified; visitors are counted with a daily-rotating anonymous key that is deleted after two days. Readers who send Do Not Track or Global Privacy Control are not counted." />
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="text-[13px]">From<br /><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={sel} /></label>
        <label className="text-[13px]">To<br /><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={sel} /></label>
        <label className="text-[13px]">Language<br /><select value={lang} onChange={(e) => setLang(e.target.value)} className={sel}><option value="all">Both</option><option value="en">English</option><option value="hi">Hindi</option></select></label>
        {can('analytics.export') && <Button variant="secondary" onClick={() => void csv()}>Download CSV</Button>}
      </div>
      <Notice>{error}</Notice>
      {data && (
        <div className="space-y-10">
          <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
            {[['Page views', data.totals.pageViews], ['Visitors (daily unique, summed)', data.totals.visitors], ['E-paper views', data.epaper.views], ['E-paper downloads', data.epaper.downloads]].map(([l, v]) => (
              <div key={String(l)} className="border-t-2 border-ink pt-3"><p className="text-[12px] text-ink-2">{l}</p><p className="mt-1 font-serif text-[30px] font-semibold tabular-nums">{n(Number(v))}</p></div>
            ))}
          </div>
          <PublishingChart data={data.daily.map((d) => ({ date: d.date, en: d.pageViews, hi: 0 }))} series={[{ key: 'en', label: 'Page views', color: '#2a78d6' }]} caption="Page views per day" />
          <div>
            <SectionLabel className="mb-3">Most-read stories</SectionLabel>
            <table className="w-full border-collapse bg-paper">
              <thead><tr><th className={th}>Story</th><th className={cx(th, 'text-right')}>Views</th></tr></thead>
              <tbody>{data.topArticles.map((a) => <tr key={a.id}><td className={td} lang={a.article?.language}>{a.article?.headline ?? '(deleted story)'}</td><td className={cx(td, 'text-right tabular-nums')}>{n(a.views)}</td></tr>)}</tbody>
            </table>
            {data.topArticles.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-ink-2">No story views in this period.</p>}
          </div>
          <div className="grid gap-10 md:grid-cols-2 xl:grid-cols-4">
            <Share title="Sections" rows={data.categories} />
            <Share title="Traffic sources" rows={data.sources} />
            <Share title="Devices" rows={data.devices} />
            <Share title="Editions" rows={data.editions} />
          </div>
          <Share title="Language" rows={data.languages.map((l) => ({ key: l.key === 'hi' ? 'Hindi' : 'English', views: l.views }))} />
          {data.media && (
            <section aria-labelledby="media-stats" className="space-y-8 border-t border-border pt-8" data-testid="media-analytics">
              <h2 id="media-stats" className="font-serif text-[22px] font-semibold">Video, audio and ads</h2>
              <div className="grid grid-cols-2 gap-8 lg:grid-cols-5">
                {[['Video views', data.media.totals.videoViews], ['Shorts views', data.media.totals.shortViews], ['Podcast plays', data.media.totals.podcastPlays], ['Ad views', data.media.totals.adViews], ['Ad clicks', data.media.totals.adClicks]].map(([l, v]) => (
                  <div key={String(l)} className="border-t-2 border-ink pt-3"><p className="text-[12px] text-ink-2">{l}</p><p className="mt-1 font-serif text-[26px] font-semibold tabular-nums">{n(Number(v))}</p></div>
                ))}
              </div>
              <div className="grid gap-10 lg:grid-cols-3">
                <Top title="Top videos" unit="Views" empty="No video views in this period." rows={data.media.videos.map((v) => ({ id: v.id, label: v.video?.title ?? '(deleted video)', lang: v.video?.language, n: v.views }))} />
                <Top title="Top Shorts" unit="Views" empty="No Shorts views in this period." rows={data.media.shorts.map((v) => ({ id: v.id, label: v.video?.title ?? '(deleted)', lang: v.video?.language, n: v.views }))} />
                <Top title="Top podcast episodes" unit="Plays" empty="No podcast plays in this period." rows={data.media.podcasts.map((p) => ({ id: p.id, label: p.episode ? `${p.episode.show}: ${p.episode.title}` : '(deleted episode)', lang: p.episode?.language, n: p.plays }))} />
              </div>
              <div>
                <SectionLabel className="mb-3">Website ads</SectionLabel>
                <table className="w-full border-collapse bg-paper">
                  <thead><tr><th className={th}>Booking</th><th className={th}>Advertiser</th><th className={cx(th, 'text-right')}>Views</th><th className={cx(th, 'text-right')}>Clicks</th><th className={cx(th, 'text-right')}>Click rate</th></tr></thead>
                  <tbody>{data.media.ads.map((a) => <tr key={a.bookingId}><td className={cx(td, 'font-mono')}>{a.booking ?? '—'}</td><td className={td}>{a.advertiser ?? '—'}</td><td className={cx(td, 'text-right tabular-nums')}>{n(a.views)}</td><td className={cx(td, 'text-right tabular-nums')}>{n(a.clicks)}</td><td className={cx(td, 'text-right tabular-nums')}>{a.ctr === null ? '—' : `${a.ctr}%`}</td></tr>)}</tbody>
                </table>
                {data.media.ads.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-ink-2">No ads were shown in this period.</p>}
                <p className="mt-2 text-[12px] text-ink-2">An ad counts as viewed when at least half of it is on screen for one second. Counts only; readers are not tracked.</p>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
