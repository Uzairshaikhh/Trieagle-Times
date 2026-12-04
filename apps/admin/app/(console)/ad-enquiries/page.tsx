'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, TextArea } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Enquiry {
  id: string;
  reference: string;
  name: string;
  company: string | null;
  email: string;
  phone: string | null;
  interest: 'WEBSITE' | 'NEWSPAPER' | 'BOTH';
  editions: string | null;
  budget: string | null;
  message: string;
  language: 'en' | 'hi';
  status: 'NEW' | 'CONTACTED' | 'CONVERTED' | 'CLOSED';
  notes: string | null;
  createdAt: string;
  handledAt: string | null;
  advertiser: { id: string; companyName: string } | null;
}
const TABS = [
  { key: 'NEW', label: 'New' },
  { key: 'CONTACTED', label: 'Contacted' },
  { key: 'CONVERTED', label: 'Converted' },
  { key: 'CLOSED', label: 'Closed' },
  { key: '', label: 'All' },
];
const TONE = { NEW: 'red', CONTACTED: 'gold', CONVERTED: 'success', CLOSED: 'neutral' } as const;
const INTEREST = { WEBSITE: 'Website ads', NEWSPAPER: 'Newspaper / e-paper ads', BOTH: 'Website and newspaper' };

/** Enquiries from the website's "Advertise with us" page. */
export default function AdEnquiriesPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState('NEW');
  const { data, reload } = useApi<{ items: Enquiry[]; counts: Record<string, number> }>(`/ad-enquiries${tab ? `?status=${tab}` : ''}`);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'success', text: ok });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  const set = (e: Enquiry, status: Enquiry['status'], ok: string) => run(() => api(`/ad-enquiries/${e.id}`, { method: 'PATCH', body: JSON.stringify({ status }) }), ok);
  return (
    <>
      <PageHeader kicker="Commercial" title="Ad enquiries" description="People who want to advertise write in from the website's “Advertise with us” page. Reply by email or phone, mark the enquiry as contacted, and turn it into an advertiser to book space." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <nav aria-label="Enquiry status" className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button key={t.key || 'all'} type="button" onClick={() => setTab(t.key)} aria-pressed={tab === t.key} className={cx('rounded-full border px-3 py-1 text-[13px] font-medium', tab === t.key ? 'border-navy bg-navy-solid text-white' : 'border-border hover:border-navy')}>
            {t.label}
            {t.key && data?.counts[t.key] ? <span className="ml-1.5 text-[11px] opacity-80">{data.counts[t.key]}</span> : null}
          </button>
        ))}
      </nav>
      <ul className="space-y-3" data-testid="enquiry-list">
        {data?.items.map((e) => (
          <li key={e.id} className="border border-border bg-paper p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 max-w-3xl">
                <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-2">
                  <Badge tone={TONE[e.status]}>{TABS.find((t) => t.key === e.status)?.label}</Badge>
                  <span className="font-mono">{e.reference}</span>
                  <span>{fmtDateTime(e.createdAt)}</span>
                  <span className="font-semibold text-ink">{INTEREST[e.interest]}</span>
                </p>
                <h2 className="mt-1.5 text-[16px] font-semibold">{e.company ? `${e.company} — ${e.name}` : e.name}</h2>
                <p className="mt-0.5 text-[13.5px]">
                  <a href={`mailto:${e.email}?subject=${encodeURIComponent(`Your advertising enquiry ${e.reference}`)}`} className="font-semibold text-navy hover:underline">{e.email}</a>
                  {e.phone && <> · <a href={`tel:${e.phone.replace(/[^+0-9]/g, '')}`} className="font-semibold text-navy hover:underline">{e.phone}</a></>}
                </p>
                {(e.editions || e.budget) && (
                  <p className="mt-1 text-[13px] text-ink-2">
                    {e.editions && <>Editions: {e.editions}</>}
                    {e.editions && e.budget ? ' · ' : ''}
                    {e.budget && <>Budget: {e.budget}</>}
                  </p>
                )}
                <p className="mt-2 whitespace-pre-line text-[14.5px]" lang={e.language}>{e.message}</p>
                {e.advertiser && (
                  <p className="mt-2 text-[13px]">
                    Advertiser: <Link href="/advertisers" className="font-semibold text-navy hover:underline">{e.advertiser.companyName}</Link> — book space under <Link href="/ad-bookings" className="font-semibold text-navy hover:underline">Ad bookings</Link>.
                  </p>
                )}
                {can('advertisers.update') && (
                  <div className="mt-3 max-w-xl">
                    <TextArea label="Internal notes" name={`notes-${e.id}`} rows={2} defaultValue={e.notes ?? ''} onChange={(ev) => setNotes({ ...notes, [e.id]: ev.target.value })} />
                    {notes[e.id] !== undefined && notes[e.id] !== (e.notes ?? '') && (
                      <Button size="sm" variant="secondary" className="mt-1.5" onClick={() => void run(() => api(`/ad-enquiries/${e.id}`, { method: 'PATCH', body: JSON.stringify({ notes: notes[e.id] }) }), 'Notes saved.')}>Save notes</Button>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {can('advertisers.update') && e.status === 'NEW' && <Button size="sm" onClick={() => void set(e, 'CONTACTED', 'Marked as contacted.')}>Mark contacted</Button>}
                {can('advertisers.create') && !e.advertiser && e.status !== 'CLOSED' && (
                  <Button size="sm" variant="secondary" onClick={() => void run(() => api(`/ad-enquiries/${e.id}/convert`, { method: 'POST' }), 'Advertiser created. Book their space under Ad bookings.')}>Create advertiser</Button>
                )}
                {can('advertisers.update') && e.status !== 'CLOSED' && e.status !== 'CONVERTED' && <Button size="sm" variant="ghost" onClick={() => void set(e, 'CLOSED', 'Enquiry closed.')}>Close</Button>}
                {can('advertisers.update') && e.status === 'CLOSED' && <Button size="sm" variant="ghost" onClick={() => void set(e, 'NEW', 'Enquiry reopened.')}>Reopen</Button>}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {data && data.items.length === 0 && <p className="py-10 text-center text-[14px] text-ink-2">{tab === 'NEW' ? 'No new enquiries.' : 'None.'}</p>}
    </>
  );
}
