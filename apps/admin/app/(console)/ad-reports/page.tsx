'use client';

import { useState } from 'react';
import { Button, SectionLabel, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, td, th } from '@/components/Kit';
import { getAccessToken } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';
import { inr } from '@/lib/money';

interface Revenue { rows: { key: string; label: string; count: number; taxable: string; tax: string; total: string }[]; totals: { taxable: string; tax: string; total: string } }
interface Outstanding { rows: Record<string, string | number>[]; totals: Record<string, string> }
const BUCKETS = ['current', '1-30', '31-60', '61-90', '90+'];
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function ReportsPage() {
  const [from, setFrom] = useState(iso(new Date(Date.now() - 90 * 86400000)));
  const [to, setTo] = useState(iso(new Date(Date.now() + 90 * 86400000)));
  const [basis, setBasis] = useState('invoiced');
  const [groupBy, setGroupBy] = useState('advertiser');
  const qs = `from=${from}&to=${to}&basis=${basis}&groupBy=${groupBy}`;
  const { data, error } = useApi<Revenue>(`/ad-reports/revenue?${qs}`);
  const { data: out } = useApi<Outstanding>('/ad-reports/outstanding');

  async function csv() {
    const res = await fetch(`/api/v1/ad-reports/revenue?${qs}&format=csv`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
    const url = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href: url, download: `revenue-${basis}-${groupBy}-${from}-to-${to}.csv` }).click();
    URL.revokeObjectURL(url);
  }

  const sel = 'h-9 rounded-sm border border-border bg-paper px-2 text-sm';
  return (
    <>
      <PageHeader kicker="Commercial" title="Revenue reports" description="Booked = confirmed bookings by publication date. Invoiced = issued invoices by invoice date (void excluded). Received = payments by date." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-[13px]">From<br /><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={sel} /></label>
        <label className="text-[13px]">To<br /><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={sel} /></label>
        <label className="text-[13px]">Basis<br />
          <select value={basis} onChange={(e) => { setBasis(e.target.value); if (e.target.value === 'received' && ['edition', 'publication'].includes(groupBy)) setGroupBy('advertiser'); }} className={sel}>
            <option value="booked">Booked</option><option value="invoiced">Invoiced</option><option value="received">Received</option>
          </select>
        </label>
        <label className="text-[13px]">Group by<br />
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className={sel}>
            <option value="advertiser">Advertiser</option><option value="month">Month</option>
            {basis !== 'received' && <><option value="edition">Edition</option><option value="publication">Publication</option></>}
          </select>
        </label>
        <Button variant="secondary" onClick={() => void csv()}>Download CSV</Button>
      </div>
      <Notice>{error}</Notice>
      {data && (
        <table className="w-full border-collapse bg-paper">
          <thead>
            <tr>
              <th className={th}>{groupBy}</th>
              <th className={cx(th, 'text-right')}>Items</th>
              {basis !== 'received' && <><th className={cx(th, 'text-right')}>Taxable</th><th className={cx(th, 'text-right')}>GST</th></>}
              <th className={cx(th, 'text-right')}>Total</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.key}>
                <td className={td}>{r.label}</td>
                <td className={cx(td, 'text-right tabular-nums')}>{r.count}</td>
                {basis !== 'received' && <><td className={cx(td, 'text-right tabular-nums')}>{inr(r.taxable)}</td><td className={cx(td, 'text-right tabular-nums')}>{inr(r.tax)}</td></>}
                <td className={cx(td, 'text-right tabular-nums')}>{inr(r.total)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className={td}>Total</td>
              <td className={td} />
              {basis !== 'received' && <><td className={cx(td, 'text-right tabular-nums')}>{inr(data.totals.taxable)}</td><td className={cx(td, 'text-right tabular-nums')}>{inr(data.totals.tax)}</td></>}
              <td className={cx(td, 'text-right tabular-nums')}>{inr(data.totals.total)}</td>
            </tr>
          </tbody>
        </table>
      )}
      {data && data.rows.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-ink-2">No revenue in this period.</p>}

      <SectionLabel className="mb-4 mt-12">Receivables ageing (days past due)</SectionLabel>
      {out && (
        <table className="w-full border-collapse bg-paper">
          <thead>
            <tr>
              <th className={th}>Advertiser</th>
              {BUCKETS.map((b) => <th key={b} className={cx(th, 'text-right')}>{b === 'current' ? 'Not yet due' : b}</th>)}
              <th className={cx(th, 'text-right')}>Total</th>
            </tr>
          </thead>
          <tbody>
            {out.rows.map((r) => (
              <tr key={String(r['advertiserId'])}>
                <td className={td}>{String(r['advertiser'])}</td>
                {BUCKETS.map((b) => <td key={b} className={cx(td, 'text-right tabular-nums', b === '90+' && Number(r[b]) > 0 && 'font-semibold text-danger')}>{inr(String(r[b]))}</td>)}
                <td className={cx(td, 'text-right font-semibold tabular-nums')}>{inr(String(r['total']))}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className={td}>Total</td>
              {BUCKETS.map((b) => <td key={b} className={cx(td, 'text-right tabular-nums')}>{inr(out.totals[b])}</td>)}
              <td className={cx(td, 'text-right tabular-nums')}>{inr(out.totals['total'])}</td>
            </tr>
          </tbody>
        </table>
      )}
    </>
  );
}
