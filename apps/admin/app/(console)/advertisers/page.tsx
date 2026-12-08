'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Pagination, Select, TextArea, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDate, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { inr, paiseToInr } from '@/lib/money';

interface Advertiser {
  id: string;
  companyName: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  stateCode: string | null;
  postalCode: string | null;
  gstin: string | null;
  pan: string | null;
  billingName: string | null;
  billingEmail: string | null;
  status: 'ACTIVE' | 'ON_HOLD' | 'INACTIVE';
  notes: string | null;
  bookingCount: number;
  invoiceCount: number;
  outstandingPaise: number;
}
interface Detail extends Advertiser {
  bookings: { id: string; bookingNumber: string; status: string; publishDate: string | null; totalAmount: string; edition: { name: string } | null; webSlot: string | null }[];
  invoices: { id: string; invoiceNumber: string; status: string; grandTotal: string; amountPaid: string; issueDate: string }[];
}
const FIELDS: [keyof Advertiser, string, string?][] = [
  ['companyName', 'Company name'],
  ['contactPerson', 'Contact person'],
  ['email', 'Email', 'email'],
  ['phone', 'Phone', 'tel'],
  ['addressLine1', 'Address line 1'],
  ['addressLine2', 'Address line 2'],
  ['city', 'City'],
  ['state', 'State'],
  ['postalCode', 'PIN code'],
  ['gstin', 'GSTIN'],
  ['pan', 'PAN'],
  ['stateCode', 'GST state code (if no GSTIN)'],
  ['billingName', 'Billing name (if different)'],
  ['billingEmail', 'Billing email', 'email'],
];

export default function AdvertisersPage() {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, reload } = useApi<{ items: Advertiser[]; total: number; page: number; pageSize: number }>(`/advertisers?page=${page}&pageSize=25${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  const [edit, setEdit] = useState<Advertiser | 'new' | null>(null);
  const [view, setView] = useState<Detail | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const a = edit && edit !== 'new' ? edit : null;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = Object.fromEntries([...FIELDS.map(([k]) => [k, f.get(k as string)]), ['status', f.get('status')], ['notes', f.get('notes')]]);
    try {
      await api(a ? `/advertisers/${a.id}` : '/advertisers', { method: a ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      setEdit(null);
      setMsg({ tone: 'success', text: 'Advertiser saved.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  return (
    <>
      <PageHeader kicker="Commercial" title="Advertisers" description="Clients and their billing details. GSTIN is checked (including its check digit); state and PAN are taken from it." actions={can('advertisers.create') && <Button onClick={() => setEdit('new')}>New advertiser</Button>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <input type="search" aria-label="Search advertisers" placeholder="Company, contact, GSTIN…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="mb-4 h-9 w-80 rounded-sm border border-border bg-paper px-3 text-sm" />
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>Advertiser</th>
            <th className={th}>GSTIN</th>
            <th className={th}>Bookings</th>
            <th className={cx(th, 'text-right')}>Outstanding</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {data?.items.map((x) => (
            <tr key={x.id} className="hover:bg-warm">
              <td className={td}>
                <button className="text-left font-medium hover:underline" onClick={() => void api<Detail>(`/advertisers/${x.id}`).then((d) => setView({ ...x, ...d }))}>
                  {x.companyName}
                </button>{' '}
                {x.status !== 'ACTIVE' && <Badge tone="warning">{x.status.toLowerCase().replace('_', ' ')}</Badge>}
                <p className="text-[12px] text-ink-2">{[x.contactPerson, x.city].filter(Boolean).join(' · ')}</p>
              </td>
              <td className={cx(td, 'font-mono text-[12.5px]')}>{x.gstin ?? '—'}</td>
              <td className={cx(td, 'tabular-nums')}>{x.bookingCount}</td>
              <td className={cx(td, 'text-right tabular-nums', x.outstandingPaise > 0 && 'font-semibold')}>{paiseToInr(x.outstandingPaise)}</td>
              <td className={cx(td, 'text-right')}>
                {can('advertisers.update') && <button className="text-[13px] text-navy hover:underline" onClick={() => setEdit(x)}>Edit</button>}
                {can('advertisers.delete') && (
                  <button
                    className="ml-3 text-[13px] text-danger hover:underline"
                    onClick={() => {
                      if (!window.confirm(`Delete advertiser “${x.companyName}” permanently? This cannot be undone.`)) return;
                      void api(`/advertisers/${x.id}`, { method: 'DELETE' }).then(() => reload()).catch((e) => window.alert(errorMessage(e)));
                    }}
                  >
                    Delete
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && data.items.length === 0 && <p className="border-b border-border bg-paper px-3 py-8 text-center text-[13px] text-ink-2">No advertisers yet.</p>}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      <Drawer open={Boolean(edit)} title={a ? `Edit ${a.companyName}` : 'New advertiser'} onClose={() => setEdit(null)} width={600}>
        <form key={a?.id ?? 'new'} onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map(([k, label, type]) => (
            <Field key={k} label={label} name={k} type={type ?? 'text'} defaultValue={(a?.[k] as string | null) ?? ''} required={k === 'companyName'} className={k === 'companyName' || k.startsWith('address') ? 'sm:col-span-2' : undefined} />
          ))}
          <Select label="Account status" name="status" defaultValue={a?.status ?? 'ACTIVE'}>
            <option value="ACTIVE">Active</option>
            <option value="ON_HOLD">On hold (no new bookings)</option>
            <option value="INACTIVE">Inactive</option>
          </Select>
          <TextArea label="Notes" name="notes" defaultValue={a?.notes ?? ''} className="sm:col-span-2" />
          <div className="sm:col-span-2">
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={Boolean(view)} title={view?.companyName ?? ''} onClose={() => setView(null)} width={640}>
        {view && (
          <div className="space-y-6 text-[13.5px]">
            <dl className="grid grid-cols-[140px_1fr] gap-y-1">
              <dt className="text-ink-2">GSTIN</dt>
              <dd className="font-mono">{view.gstin ?? '—'}</dd>
              <dt className="text-ink-2">Place of supply</dt>
              <dd>{view.stateCode ?? <span className="text-danger">not set — needed for invoicing</span>}</dd>
              <dt className="text-ink-2">Contact</dt>
              <dd>{[view.contactPerson, view.email, view.phone].filter(Boolean).join(' · ') || '—'}</dd>
              <dt className="text-ink-2">Outstanding</dt>
              <dd className="font-semibold">{paiseToInr(view.outstandingPaise)}</dd>
            </dl>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[12px] font-semibold uppercase tracking-wider text-ink-2">Recent bookings</p>
                {can('ad_bookings.create') && <Link href={`/ad-bookings?new=${view.id}`} className="text-[12.5px] text-navy hover:underline">New booking →</Link>}
              </div>
              <ul className="divide-y divide-border border-y border-border">
                {view.bookings.map((b) => (
                  <li key={b.id} className="flex justify-between py-2">
                    <Link href={`/ad-bookings?id=${b.id}`} className="hover:underline">
                      {b.bookingNumber} · {b.edition?.name ?? b.webSlot} · {fmtDate(b.publishDate)}
                    </Link>
                    <span className="tabular-nums">
                      {inr(b.totalAmount)} <Badge tone={b.status === 'CANCELLED' ? 'red' : 'neutral'}>{b.status.toLowerCase()}</Badge>
                    </span>
                  </li>
                ))}
                {view.bookings.length === 0 && <li className="py-3 text-ink-2">No bookings.</li>}
              </ul>
            </div>
            <div>
              <p className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-2">Invoices</p>
              <ul className="divide-y divide-border border-y border-border">
                {view.invoices.map((i) => (
                  <li key={i.id} className="flex justify-between py-2">
                    <Link href={`/invoices/${i.id}`} className="hover:underline">
                      {i.invoiceNumber}
                    </Link>
                    <span className="tabular-nums">
                      {inr(i.grandTotal)} <Badge tone={i.status === 'PAID' ? 'success' : i.status === 'VOID' ? 'red' : 'gold'}>{i.status.toLowerCase().replace('_', ' ')}</Badge>
                    </span>
                  </li>
                ))}
                {view.invoices.length === 0 && <li className="py-3 text-ink-2">No invoices.</li>}
              </ul>
            </div>
          </div>
        )}
      </Drawer>
    </>
  );
}
