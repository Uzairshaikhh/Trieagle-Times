'use client';

import { useState } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { COMPLIANCE_DISCLAIMER } from '@trieagle/shared';
import { PageHeader } from '@/components/PageHeader';
import { Notice } from '@/components/Kit';
import { RichTextEditor } from '@/components/RichTextEditor';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

interface Row { language: 'en' | 'hi'; key: string; title: string | null; status: string | null; updatedAt: string | null; body: unknown }
const NAMES: Record<string, string> = { about: 'About us', contact: 'Contact us', advertise: 'Advertise with us', privacy: 'Privacy policy', terms: 'Terms & conditions', disclaimer: 'Disclaimer', corrections: 'Corrections policy', grievance: 'Grievance Officer', ethics: 'Code of ethics' };

export default function PagesPage() {
  const { can } = useAuth();
  const { data, reload } = useApi<Row[]>('/pages');
  const [sel, setSel] = useState<Row | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState<unknown>(null);
  const [key, setKey] = useState(0);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const open = (r: Row) => { setSel(r); setTitle(r.title ?? NAMES[r.key]!); setBody(r.body ?? { type: 'doc', content: [] }); setKey((k) => k + 1); setMsg(null); };
  const save = async (status: 'DRAFT' | 'PUBLISHED') => {
    if (!sel) return;
    try {
      await api(`/pages/${sel.language}/${sel.key}`, { method: 'PUT', body: JSON.stringify({ title, body, status }) });
      setMsg({ tone: 'success', text: status === 'PUBLISHED' ? 'Published — now linked in the website footer.' : 'Saved as draft.' });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  return (
    <>
      <PageHeader kicker="Website" title="Pages & policies" description="About, contact and policy pages in English and Hindi. The platform supplies no legal wording — paste the text approved by your legal adviser. Unpublished pages are not shown or linked." />
      <div className="grid gap-8 xl:grid-cols-[300px_minmax(0,1fr)]">
        <ul className="self-start divide-y divide-border border-y border-border bg-paper">
          {data?.map((r) => (
            <li key={`${r.language}-${r.key}`}>
              <button onClick={() => open(r)} className={cx('flex w-full items-center justify-between px-3 py-2 text-left text-[13.5px] hover:bg-warm', sel?.key === r.key && sel.language === r.language && 'bg-warm font-semibold')}>
                <span>{NAMES[r.key]} <span className="text-ink-2">· {r.language.toUpperCase()}</span></span>
                {r.status === 'PUBLISHED' ? <Badge tone="success">live</Badge> : r.status ? <Badge tone="neutral">draft</Badge> : <span className="text-[11px] text-ink-2">empty</span>}
              </button>
            </li>
          ))}
        </ul>
        {sel ? (
          <div className="space-y-4" lang={sel.language}>
            {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
            <Field label="Page title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <RichTextEditor key={key} value={body} onChange={setBody} language={sel.language} editable={can('pages.update')} />
            {['privacy', 'terms', 'disclaimer', 'grievance', 'corrections', 'ethics'].includes(sel.key) && <p className="border-l-[3px] border-gold bg-paper px-3 py-2 text-[12.5px]">{COMPLIANCE_DISCLAIMER}</p>}
            {can('pages.update') && (
              <div className="flex gap-2">
                <Button onClick={() => void save('PUBLISHED')}>Publish</Button>
                <Button variant="secondary" onClick={() => void save('DRAFT')}>Save draft (unpublish)</Button>
              </div>
            )}
            {sel.updatedAt && <p className="text-[12px] text-ink-2">Last saved {fmtDateTime(sel.updatedAt)}</p>}
          </div>
        ) : (
          <p className="text-[13px] text-ink-2">Choose a page to edit.</p>
        )}
      </div>
    </>
  );
}
