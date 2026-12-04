'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Pagination, Select, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDate, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { inr } from '@/lib/money';

interface Inv { id: string; invoiceNumber: string; status: string; issueDate: string; dueDate: string | null; grandTotal: string; amountPaid: string; balance: string; overdue: boolean; advertiser: { companyName: string } }
const INVOICE_TONE: Record<string, 'neutral' | 'gold' | 'success' | 'red' | 'navy'> = { DRAFT: 'neutral', ISSUED: 'navy', PARTIALLY_PAID: 'gold', PAID: 'success', VOID: 'red' };

function NewInvoice({ onCreated }: { onCreated: (id: string) => void }) {
  const { data: advs } = useApi<{ items: { id: string; companyName: string; stateCode: string | null }[] }>('/advertisers?pageSize=100');
  const [adv, setAdv] = useState('');
  const { data: bookings } = useApi<{ items: { id: string; bookingNumber: string; publishDate: string | null; webSlot: string | null; totalAmount: string; edition: { name: string } | null }[] }>(adv ? `/ad-bookings?advertiserId=${adv}&uninvoiced=true&pageSize=100` : null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const total = bookings?.items.filter((b) => picked.includes(b.id)).reduce((s, b) => s + Number(b.totalAmount), 0) ?? 0;
  return (
    <div className="space-y-4">
      <Select label="Advertiser" name="adv" value={adv} onChange={(e) => { setAdv(e.target.value); setPicked([]); }}>
        <option value="">Choose…</option>
        {advs?.items.map((a) => <option key={a.id} value={a.id}>{a.companyName}{a.stateCode ? '' : ' (no place of supply)'}</option>)}
      </Select>
      {adv && (
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium">Confirmed bookings not yet invoiced</legend>
          {bookings?.items.length === 0 && <p className="text-[13px] text-ink-2">Nothing to invoice for this advertiser.</p>}
          <ul className="divide-y divide-border border-y border-border">
            {bookings?.items.map((b) => (
              <li key={b.id}>
                <label className="flex items-center gap-3 py-2 text-[13px]">
                  <input type="checkbox" checked={picked.includes(b.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, b.id] : p.filter((x) => x !== b.id)))} />
                  <span className="flex-1">{b.bookingNumber} · {b.edition?.name ?? b.webSlot} · {fmtDate(b.publishDate)}</span>
                  <span className="tabular-nums">{inr(b.totalAmount)}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      {picked.length > 0 && <p className="text-[13px]">Selected: <strong className="tabular-nums">{inr(total)}</strong> (final GST split is computed on the invoice)</p>}
      <Notice>{error}</Notice>
      <Button
        disabled={!picked.length}
        onClick={async () => {
          try {
            const inv = await api<{ id: string }>('/ad-invoices', { method: 'POST', body: JSON.stringify({ advertiserId: adv, bookingIds: picked }) });
            onCreated(inv.id);
          } catch (e) {
            setError(errorMessage(e));
          }
        }}
      >
        Create draft invoice
      </Button>
    </div>
  );
}

export default function InvoicesPage() {
  const { can } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState('');
  const [overdue, setOverdue] = useState(false);
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ page: String(page), pageSize: '25', ...(status ? { status } : {}), ...(overdue ? { overdue: 'true' } : {}) });
  const { data, error } = useApi<{ items: Inv[]; total: number; page: number; pageSize: number }>(`/ad-invoices?${qs}`);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader kicker="Commercial" title="Invoices" description="GST tax invoices for advertising. Numbers are assigned in one unbroken series per financial year when an invoice is issued; issued invoices cannot be edited." actions={can('ad_invoices.create') && <Button onClick={() => setCreating(true)}>New invoice</Button>} />
      <Notice>{error}</Notice>
      <div className="mb-4 flex items-center gap-4">
        <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
          <option value="">All invoices</option>
          {Object.keys(INVOICE_TONE).map((s) => <option key={s} value={s}>{s.toLowerCase().replace('_', ' ')}</option>)}
        </select>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={overdue} onChange={(e) => { setOverdue(e.target.checked); setPage(1); }} /> Overdue only</label>
      </div>
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>Invoice</th>
            <th className={th}>Advertiser</th>
            <th className={th}>Issued</th>
            <th className={th}>Due</th>
            <th className={th}>Status</th>
            <th className={cx(th, 'text-right')}>Total</th>
            <th className={cx(th, 'text-right')}>Balance</th>
          </tr>
        </thead>
        <tbody>
          {data?.items.map((i) => (
            <tr key={i.id} className="hover:bg-warm">
              <td className={cx(td, 'font-mono text-[12.5px]')}><Link href={`/invoices/${i.id}`} className="hover:underline">{i.invoiceNumber}</Link></td>
              <td className={td}>{i.advertiser.companyName}</td>
              <td className={td}>{i.status === 'DRAFT' ? '—' : fmtDate(i.issueDate)}</td>
              <td className={cx(td, i.overdue && 'font-semibold text-danger')}>{fmtDate(i.dueDate)}{i.overdue ? ' · overdue' : ''}</td>
              <td className={td}><Badge tone={INVOICE_TONE[i.status]}>{i.status.toLowerCase().replace('_', ' ')}</Badge></td>
              <td className={cx(td, 'text-right tabular-nums')}>{inr(i.grandTotal)}</td>
              <td className={cx(td, 'text-right tabular-nums')}>{i.status === 'VOID' || i.status === 'DRAFT' ? '—' : inr(i.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && data.items.length === 0 && <p className="border-b border-border bg-paper px-3 py-8 text-center text-[13px] text-ink-2">No invoices.</p>}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      <Drawer open={creating} title="New invoice" onClose={() => setCreating(false)} width={600}>
        {creating && <NewInvoice onCreated={(id) => router.push(`/invoices/${id}`)} />}
      </Drawer>
    </>
  );
}
