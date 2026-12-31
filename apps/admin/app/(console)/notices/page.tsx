'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Select, TextArea, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';

interface PublicNoticeRow { id: string; language: 'en' | 'hi'; kind: string; title: string; body: string; placedBy: string | null; reference: string | null; status: 'DRAFT' | 'PUBLISHED'; publishedAt: string | null; expiresAt: string | null }

const KIND_LABEL: Record<string, string> = { LEGAL: 'Legal notice', NAME_CHANGE: 'Change of name', LOST_FOUND: 'Lost / found document', TENDER: 'Tender', OTHER: 'Other notice' };
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://trieagletimes.com';
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/**
 * Public notices — legal notices, change of name, lost documents, tenders. Typed (or pasted) exactly
 * as the client gave them; shown on the website's "Public notices" page, never translated and never
 * in the news sections. Bill the client through Ad bookings / Invoices as usual.
 */
export default function NoticesPage() {
  const { can } = useAuth();
  const edit = can('ad_bookings.update');
  const { data, reload } = useApi<PublicNoticeRow[]>('/notices');
  const [open, setOpen] = useState<PublicNoticeRow | 'new' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'success', text: ok });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      language: f.get('language'),
      kind: f.get('kind'),
      title: f.get('title'),
      body: f.get('body'),
      placedBy: String(f.get('placedBy') ?? '').trim() || null,
      reference: String(f.get('reference') ?? '').trim() || null,
      expiresAt: f.get('expiresAt') ? new Date(`${f.get('expiresAt')}T23:59:59+05:30`).toISOString() : null,
    };
    const cur = open !== 'new' ? open : null;
    await act(() => (cur ? api(`/notices/${cur.id}`, { method: 'PATCH', body: JSON.stringify(body) }) : api('/notices', { method: 'POST', body: JSON.stringify(body) })), cur ? 'Notice saved.' : 'Notice saved as a draft. Publish it when the client has approved the text.');
    setOpen(null);
  }

  const cur = open && open !== 'new' ? open : null;
  return (
    <>
      <PageHeader
        kicker="Commercial"
        title="Public notices"
        description="Legal notices, change of name, lost documents and tenders, shown on the website's Public notices page exactly as typed — never translated, never in the news sections. Bill the client through Ad bookings and Invoices as usual."
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {edit && <div className="mb-4"><Button onClick={() => setOpen('new')} data-testid="notice-new">New notice</Button></div>}
      <table className="w-full border-collapse bg-paper" data-testid="notices">
        <thead><tr><th className={th}>Notice</th><th className={th}>Kind</th><th className={th}>Published · until</th><th className={th}></th></tr></thead>
        <tbody>
          {data?.map((n) => (
            <tr key={n.id}>
              <td className={td}>
                <div className="font-semibold" lang={n.language}>{n.title}</div>
                <div className="text-[12px] text-ink-2">{n.language === 'hi' ? 'Hindi' : 'English'}{n.placedBy ? ` · ${n.placedBy}` : ''}{n.reference ? ` · Ref. ${n.reference}` : ''}</div>
              </td>
              <td className={td}>{KIND_LABEL[n.kind] ?? n.kind}</td>
              <td className={td}>
                {n.status === 'PUBLISHED' ? <Badge tone="success">On the website</Badge> : <Badge tone="neutral">Draft</Badge>}
                <div className="text-[12px] text-ink-2">{day(n.publishedAt)} · {n.expiresAt ? `until ${day(n.expiresAt)}` : 'no end'}</div>
              </td>
              <td className={td}>
                <div className="flex flex-wrap gap-1">
                  {n.status === 'PUBLISHED' && <a className="text-[12.5px] text-navy underline" href={`${SITE}/${n.language}/notices/${n.id}`} target="_blank" rel="noreferrer">View</a>}
                  {edit && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => setOpen(n)}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => { if (n.status === 'DRAFT' && !window.confirm(`Publish this notice on the website?\n\n“${n.title}”`)) return; void act(() => api(`/notices/${n.id}`, { method: 'PATCH', body: JSON.stringify({ status: n.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED' }) }), n.status === 'PUBLISHED' ? 'Taken off the website.' : 'Published.'); }} data-testid="notice-publish">
                        {n.status === 'PUBLISHED' ? 'Take off website' : 'Publish'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => { if (window.confirm(`Delete this notice for good?\n\n“${n.title}”`)) void act(() => api(`/notices/${n.id}`, { method: 'DELETE' }), 'Deleted.'); }}>Delete</Button>
                    </>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && !data.length && <p className="py-6 text-center text-[13px] text-ink-2">No notices yet.</p>}
      <Drawer open={open !== null} title={cur ? 'Edit notice' : 'New notice'} onClose={() => setOpen(null)} width={620}>
        <form key={cur?.id ?? 'new'} onSubmit={(e) => void save(e)} className="space-y-3" data-testid="notice-form">
          <div className="grid grid-cols-2 gap-3">
            <Select label="Language" name="language" defaultValue={cur?.language ?? 'en'}>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </Select>
            <Select label="Kind" name="kind" defaultValue={cur?.kind ?? 'LEGAL'}>
              {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </div>
          <Field label="Title" name="title" required minLength={3} maxLength={200} defaultValue={cur?.title ?? ''} />
          <TextArea label="Text of the notice (exactly as the client gave it)" name="body" required minLength={10} maxLength={20000} rows={12} defaultValue={cur?.body ?? ''} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Placed by (optional)" name="placedBy" maxLength={200} defaultValue={cur?.placedBy ?? ''} hint="e.g. the advocate or company" />
            <Field label="Reference (optional)" name="reference" maxLength={100} defaultValue={cur?.reference ?? ''} hint="e.g. booking or invoice number" />
          </div>
          <Field label="Show until (optional)" name="expiresAt" type="date" defaultValue={cur?.expiresAt ? cur.expiresAt.slice(0, 10) : ''} hint="Leave empty to keep it on the website." />
          <Button type="submit">Save</Button>
        </form>
      </Drawer>
    </>
  );
}
