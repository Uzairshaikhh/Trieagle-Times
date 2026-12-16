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

interface Pub { id: string; name: string; language: 'en' | 'hi'; editions: { id: string; name: string; isActive: boolean }[] }

/** Super Admin: an old issue made outside the system, uploaded as a PDF into the e-paper archive. */
function ImportOldIssue({ onDone }: { onDone: () => Promise<void> }) {
  const { data: pubs } = useApi<Pub[]>('/publications');
  const [editionId, setEditionId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [no, setNo] = useState('');
  const [vol, setVol] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const field = 'h-9 border border-border bg-paper px-2 text-[13px]';
  async function upload() {
    if (!file || !editionId || !from || !no) return setMsg({ tone: 'error', text: 'Choose the edition, the first date, the issue number and the PDF.' });
    if (file.size > 65 * 1024 * 1024) return setMsg({ tone: 'error', text: 'The PDF can be at most 65 MB.' });
    setBusy(true);
    setMsg({ tone: 'info', text: 'Uploading and making the page images… (about a minute for a 12-page issue)' });
    try {
      const fd = new FormData();
      fd.append('editionId', editionId);
      fd.append('issueDate', from);
      if (to) fd.append('periodEnd', to);
      fd.append('issueNumber', no);
      if (vol) fd.append('volumeNumber', vol);
      fd.append('file', file);
      const r = await api<{ pageCount: number; language: string; searchableText: boolean }>('/epaper-archives/import', { method: 'POST', body: fd });
      setMsg({ tone: 'success', text: `Added to the ${r.language === 'hi' ? 'Hindi' : 'English'} e-paper: ${r.pageCount} pages.${r.searchableText ? '' : ' (Its text is in old non-Unicode fonts, so the pages are shown as images and are not searchable.)'}` });
      setFile(null);
      await onDone();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Upload an old issue" className="mb-6 border border-border p-4 text-[13px]" data-testid="import-old-issue">
      <h2 className="mb-1 text-[12px] font-semibold uppercase tracking-wider">Upload an old issue</h2>
      <p className="mb-3 text-ink-2">A newspaper made before this system, as a PDF: its pages appear in the e-paper (English or Hindi, by the edition) with its dates and number, free to read like the others. To use its layout for new issues, upload it under Design library as well.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col">
          Edition
          <select className={`${field} w-64`} value={editionId} onChange={(e) => setEditionId(e.target.value)} aria-label="Edition">
            <option value="">Choose…</option>
            {pubs?.map((p) => (
              <optgroup key={p.id} label={p.name}>
                {p.editions.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({p.language === 'hi' ? 'Hindi' : 'English'})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="flex flex-col">
          First date
          <input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="First date" />
        </label>
        <label className="flex flex-col">
          Last date (optional)
          <input type="date" className={field} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Last date" />
        </label>
        <label className="flex flex-col">
          Issue No.
          <input type="number" min={1} className={`${field} w-24`} value={no} onChange={(e) => setNo(e.target.value)} aria-label="Issue number" />
        </label>
        <label className="flex flex-col">
          Volume (optional)
          <input type="number" min={1} className={`${field} w-24`} value={vol} onChange={(e) => setVol(e.target.value)} aria-label="Volume" />
        </label>
        <label className="flex flex-col">
          PDF (up to 65 MB)
          <input type="file" accept="application/pdf,.pdf" className="text-[13px]" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="PDF file" />
        </label>
        <Button disabled={busy} onClick={() => void upload()} data-testid="import-upload">
          {busy ? 'Uploading…' : 'Upload to the e-paper'}
        </Button>
      </div>
      {msg && <div className="mt-2"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
    </section>
  );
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

  /** An uploaded old issue (not made in the system) can be deleted. */
  async function removeImported(a: Archive) {
    if (!window.confirm(`Delete the uploaded old issue No. ${a.issueNumber} (${a.edition.name}) from the e-paper?`)) return;
    try {
      await api(`/epaper-archives/${a.id}/import`, { method: 'DELETE' });
      setMsg({ tone: 'success', text: 'The uploaded old issue was deleted from the e-paper.' });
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
      {can('epaper.publish') && can('epaper.replace') && <ImportOldIssue onDone={reload} />}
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
                    {!a.newspaper && can('epaper.publish') && can('epaper.replace') && (
                      <Button variant="ghost" onClick={() => void removeImported(a)}>Delete</Button>
                    )}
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
