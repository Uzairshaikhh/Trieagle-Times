'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@trieagle/ui';
import { Notice, td, th } from '@/components/Kit';
import { errorMessage, useApi } from '@/lib/use-api';

interface Report {
  ad: { id: string; title: string; clickUrl: string | null; slots: string[]; languages: string[]; startAt: string | null; endAt: string | null; image: string | null };
  from: string;
  to: string;
  totals: { views: number; clicks: number; ctr: number; english: number; hindi: number };
  days: { date: string; views: number; clicks: number }[];
}

const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const num = (n: number) => n.toLocaleString('en-IN');

/**
 * Results report for an advertiser: views and clicks of one website ad, day by day. "Print / Save
 * as PDF" gives a clean page (the admin menu is hidden when printing) to send to the advertiser.
 */
export default function AdReportPage() {
  const { id } = useParams<{ id: string }>();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const qs = new URLSearchParams(Object.entries({ from, to }).filter(([, v]) => v)).toString();
  const { data, error } = useApi<Report>(`/web-ads/${id}/report${qs ? `?${qs}` : ''}`);
  const max = Math.max(1, ...(data?.days.map((d) => d.views) ?? [1]));
  const input = 'h-9 rounded-sm border border-border bg-paper px-2 text-sm';
  return (
    <div className="mx-auto max-w-[820px] bg-paper p-8 print:p-0" data-testid="ad-report">
      <div className="mb-6 flex flex-wrap items-end gap-3 print:hidden">
        <label className="text-[13px]">From<br /><input type="date" value={from || data?.from || ''} onChange={(e) => setFrom(e.target.value)} className={input} /></label>
        <label className="text-[13px]">To<br /><input type="date" value={to || data?.to || ''} onChange={(e) => setTo(e.target.value)} className={input} /></label>
        <Button onClick={() => window.print()}>Print / Save as PDF</Button>
      </div>
      {error && <Notice>{errorMessage(error)}</Notice>}
      {data && (
        <>
          <header className="mb-6 flex items-start justify-between gap-6 border-b-2 border-ink pb-4">
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/trieagle-times-logo.webp" alt="Trieagle Times" className="mb-3 h-9 w-auto" />
              <h1 className="font-serif text-[26px] font-bold leading-tight">Advertisement results</h1>
              <p className="mt-1 text-[15px] font-semibold">{data.ad.title}</p>
              <p className="text-[13px] text-ink-2">{day(data.from)} – {day(data.to)} · trieagletimes.com</p>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {data.ad.image && <img src={data.ad.image} alt="" className="max-h-24 max-w-[220px] border border-border object-contain" />}
          </header>
          <div className="mb-6 grid grid-cols-3 gap-4 text-center">
            {[
              ['Times seen', num(data.totals.views)],
              ['Clicks', num(data.totals.clicks)],
              ['Click rate', `${data.totals.ctr}%`],
            ].map(([k, v]) => (
              <div key={k} className="border border-border p-4">
                <div className="font-serif text-[30px] font-bold">{v}</div>
                <div className="text-[12px] uppercase tracking-wider text-ink-2">{k}</div>
              </div>
            ))}
          </div>
          <p className="mb-4 text-[13px] text-ink-2">
            Shown in: {data.ad.slots.join(' · ')}. Language: {data.ad.languages.map((l) => (l === 'hi' ? 'Hindi' : 'English')).join(' + ')}
            {data.totals.english + data.totals.hindi > 0 && ` (seen ${num(data.totals.english)} times on English pages, ${num(data.totals.hindi)} on Hindi pages)`}.
            {data.ad.clickUrl && <> Clicks open {data.ad.clickUrl}.</>} “Seen” counts the ad actually on a reader’s screen; automated visitors are not counted.
          </p>
          {data.days.length ? (
            <table className="w-full border-collapse text-[13px]">
              <thead><tr><th className={th}>Date</th><th className={th}>Times seen</th><th className={th}>Clicks</th><th className={th}></th></tr></thead>
              <tbody>
                {data.days.map((d) => (
                  <tr key={d.date}>
                    <td className={td}>{day(d.date)}</td>
                    <td className={td}>{num(d.views)}</td>
                    <td className={td}>{num(d.clicks)}</td>
                    <td className={`${td} w-[40%]`}><span className="block h-2.5 bg-navy-solid print:[print-color-adjust:exact]" style={{ width: `${Math.round((d.views / max) * 100)}%` }} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="py-6 text-center text-[13px] text-ink-2">No views in these dates.</p>
          )}
          <p className="mt-8 text-[11px] text-ink-2">Trieagle Times · Report made {new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
        </>
      )}
    </div>
  );
}
