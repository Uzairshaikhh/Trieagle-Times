'use client';

import { periodLabel } from '@trieagle/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { LangBadge, Notice, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

interface Archive {
  id: string;
  language: 'en' | 'hi';
  issueDate: string;
  periodEnd?: string | null;
  issueNumber: number;
  pageCount: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  publishedAt: string | null;
  viewCount: number;
  downloadCount: number;
  edition: { name: string };
  publication: { name: string };
  newspaper: { id: string; status: string } | null;
}

/** E-paper archive: what readers can see, with withdraw/restore and the PDF-download switch for the Super Admin. */
export default function EpaperArchivePage() {
  const { can } = useAuth();
  const { data, reload, error } = useApi<{ items: Archive[]; policy: { allowPdfDownload: boolean } }>('/epaper-archives');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function visibility(a: Archive, visible: boolean) {
    let reason: string | undefined;
    if (!visible) {
      reason = window.prompt('Why is this e-paper being withdrawn from the public site? (kept in the audit log)') ?? undefined;
      if (!reason?.trim()) return;
    }
    try {
      await api(`/epaper-archives/${a.id}/visibility`, { method: 'POST', body: JSON.stringify({ visible, reason }) });
      setMsg({ tone: 'success', text: visible ? 'The e-paper is public again.' : 'The e-paper was withdrawn from the public site.' });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }

  async function policy(allowPdfDownload: boolean) {
    try {
      await api('/epaper-policy', { method: 'POST', body: JSON.stringify({ allowPdfDownload }) });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }

  return (
    <>
      <PageHeader
        kicker="Newspaper"
        title="E-paper Archive"
        description="When the Super Admin approves and publishes an issue, its pages are rendered from the same files as print and released here — free to read on the website. Nothing appears before approval."
        actions={<a href={`${SITE}/en/epaper`} target="_blank" rel="noreferrer" className="text-[14px] font-semibold text-brand-red-fg hover:underline">Open the public e-paper ↗</a>}
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {data && (
        <div className="mb-6 flex flex-wrap items-center gap-3 border border-border bg-warm p-4 text-[14px]">
          <span>Reader PDF download: <strong>{data.policy.allowPdfDownload ? 'allowed (free)' : 'turned off — page images only'}</strong></span>
          {can('settings.update_system') && <Button variant="secondary" onClick={() => policy(!data.policy.allowPdfDownload)}>{data.policy.allowPdfDownload ? 'Turn off PDF download' : 'Allow PDF download'}</Button>}
        </div>
      )}
      {error ? (
        <Notice>{error}</Notice>
      ) : !data ? (
        <p className="text-ink-2">Loading…</p>
      ) : !data.items.length ? (
        <p className="border border-border p-6 text-ink-2">No e-paper yet. Prepare an issue under <Link href="/issues" className="text-brand-red-fg hover:underline">Issues</Link> and submit it; it appears here when the Super Admin approves and publishes it.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr><th className={th}>Edition</th><th className={th}>Date</th><th className={th}>Issue</th><th className={th}>Pages</th><th className={th}>Public</th><th className={th}>Views</th><th className={th}>PDF downloads</th><th className={th} /></tr>
            </thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td className={td}><LangBadge lang={a.language} /> {a.edition.name}<div className="text-[12px] text-ink-2">{a.publication.name}</div></td>
                  <td className={td}>{periodLabel(a.issueDate, a.periodEnd, 'en')}</td>
                  <td className={td}>{a.newspaper ? <Link href={`/issues/${a.newspaper.id}`} className="hover:text-brand-red-fg">No. {a.issueNumber}</Link> : `No. ${a.issueNumber}`}</td>
                  <td className={td}>{a.pageCount}</td>
                  <td className={td}>{a.status === 'PUBLISHED' ? <span className="font-semibold text-success">Live</span> : <span className="text-ink-2">Not public</span>}</td>
                  <td className={td}>{a.viewCount}</td>
                  <td className={td}>{a.downloadCount}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    {a.status === 'PUBLISHED' && <a href={`${SITE}/${a.language}/epaper/${a.id}`} target="_blank" rel="noreferrer" className="mr-3 text-brand-red-fg hover:underline">Read ↗</a>}
                    {can('epaper.publish') && (a.status === 'PUBLISHED' ? <Button variant="secondary" onClick={() => visibility(a, false)}>Withdraw</Button> : <Button variant="secondary" onClick={() => visibility(a, true)}>Make public</Button>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
