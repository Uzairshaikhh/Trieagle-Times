'use client';

import { useState } from 'react';
import { Badge, Button } from '@trieagle/ui';
import { Notice } from '@/components/Kit';
import Link from 'next/link';
import { api } from '@/lib/api-client';
import { problemHref } from '@/lib/problem-link';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Report { id: string; newspaperVersion: number; passed: boolean; errorCount: number; warningCount: number; createdAt: string; results: { items: { level: 'error' | 'warning' | 'info'; code: string; message: string; page?: number; block?: string }[] } }
interface Export { id: string; kind: 'PROOF' | 'PRINT'; settings?: { watermark?: boolean } | null; status: string; newspaperVersion: number; queuedAt: string; errorMessage: string | null; media: { sizeBytes: number } | null }

/** Preflight, proofs and print files for one issue (Phase 9). */
export function PrintPanel({ issueId, status, currentVersion, onChange }: { issueId: string; status: string; currentVersion: number; onChange: () => void }) {
  const { can } = useAuth();
  const { data: reports, reload } = useApi<Report[]>(`/newspapers/${issueId}/preflight`);
  const { data: exports, reload: reloadExports } = useApi<Export[]>(`/newspapers/${issueId}/exports`);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const latest = reports?.[0];
  const current = latest && latest.newspaperVersion === currentVersion ? latest : null;

  const run = async (label: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(label);
    setMsg({ tone: 'info', text: `${label}… this renders every page in the print engine and can take a little while.` });
    try {
      await fn();
      setMsg({ tone: 'success', text: ok });
      await Promise.all([reload(), reloadExports()]);
      onChange();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
      await Promise.all([reload(), reloadExports()]);
    } finally {
      setBusy(null);
    }
  };
  /** The browser downloads the PDF itself from a short-lived link (its own progress bar; never blocked). */
  async function download(e: Export) {
    try {
      const { url } = await api<{ url: string }>(`/exports/${e.id}/link`, { method: 'POST' });
      const a = document.createElement('a');
      a.href = url;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setMsg({ tone: 'success', text: 'Download started — see your browser’s downloads.' });
    } catch (err) {
      setMsg({ tone: 'error', text: `Download failed: ${errorMessage(err)}` });
    }
  }

  return (
    <section aria-label="Print production" className="mt-10">
      <h2 className="mb-2 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Print production</h2>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="mb-4 flex flex-wrap gap-2">
        {(can('issues.export_proof') || can('issues.submit')) && (
          <Button size="sm" disabled={!!busy} onClick={() => void run('Running preflight', () => api(`/newspapers/${issueId}/preflight`, { method: 'POST' }), 'Preflight finished.')}>
            Run preflight
          </Button>
        )}
        {can('issues.export_proof') && (
          <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => void run('Making a proof', () => api(`/newspapers/${issueId}/exports`, { method: 'POST', body: JSON.stringify({ kind: 'PROOF', cropMarks: true }) }), 'Proof PDF ready.')}>
            Make proof PDF
          </Button>
        )}
        {(can('issues.export_print') || can('roles.manage')) && (
          <Button size="sm" variant="secondary" disabled={!!busy} data-testid="clean-pdf" title="The same pages without the “PROOF — NOT FOR PRINT” watermark" onClick={() => void run('Making a PDF without watermark', () => api(`/newspapers/${issueId}/exports`, { method: 'POST', body: JSON.stringify({ kind: 'PROOF', cropMarks: false, watermark: false }) }), 'PDF without watermark ready — download it below.')}>
            Make PDF without watermark
          </Button>
        )}
        {can('issues.export_print') && ['PUBLISHED', 'ARCHIVED'].includes(status) && (
          <Button size="sm" variant="secondary" disabled={!!busy || !current?.passed} title={current?.passed ? '' : 'Needs a passed preflight of this version'} onClick={() => void run('Making the print PDF again', () => api(`/newspapers/${issueId}/exports`, { method: 'POST', body: JSON.stringify({ kind: 'PRINT', cropMarks: true }) }), 'Print PDF ready.')}>
            Regenerate final PDF
          </Button>
        )}
        {!can('issues.export_proof') && !can('issues.export_print') && <span className="self-center text-[12.5px] text-ink-2">PDF files are produced and downloaded by the Super Admin. Preview the pages in the designer.</span>}
      </div>
      {current ? (
        <div className="mb-6">
          <p className="mb-2 text-[13.5px]">
            Preflight of version {current.newspaperVersion}: {current.passed ? <Badge tone="success">passed</Badge> : <Badge tone="red">failed</Badge>} · {current.errorCount} error(s), {current.warningCount} warning(s) · {fmtDateTime(current.createdAt)}
          </p>
          <ul className="space-y-1 text-[13px]">
            {current.results.items.map((i, k) => (
              <li key={k} className={i.level === 'error' ? 'text-danger' : i.level === 'warning' ? 'text-warning' : 'text-ink-2'}>
                {i.level === 'error' ? '✕' : i.level === 'warning' ? '!' : 'i'} {i.page ? `p. ${i.page}: ` : ''}
                {i.message}
                {i.page ? (
                  <>
                    {' '}
                    <Link className="font-semibold text-navy underline" href={problemHref(issueId, i.page, i.block)} data-testid="go-to-problem">
                      Show on page {i.page} →
                    </Link>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mb-6 text-[13px] text-ink-2">{latest ? `The last preflight was for version ${latest.newspaperVersion}; run it again for version ${currentVersion}.` : 'No preflight yet. Preflight renders every page in the print engine and checks overset text, photo resolution, fonts, trim safety and the statutory particulars.'}</p>
      )}
      {exports && exports.length > 0 && (
        <ul className="divide-y divide-border text-[13.5px]">
          {exports.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 py-2">
              <Badge tone={e.kind === 'PRINT' ? 'navy' : 'neutral'}>{e.kind}</Badge>
              <span>version {e.newspaperVersion}</span>
              <span className="text-ink-2">{fmtDateTime(e.queuedAt)}</span>
              {e.status === 'SUCCEEDED' ? (
                can(e.kind === 'PRINT' ? 'issues.export_print' : 'issues.export_proof') ? (
                  <button className="font-medium text-navy hover:underline" onClick={() => void download(e)}>
                    {e.kind === 'PRINT' ? 'Download final PDF' : e.settings?.watermark === false ? 'Download PDF (no watermark)' : 'Download proof PDF'}
                    {e.media ? ` (${(e.media.sizeBytes / 1048576).toFixed(1)} MB)` : ''}
                  </button>
                ) : (
                  <span className="text-ink-2">ready — downloadable by the Super Admin</span>
                )
              ) : (
                <span className={e.status === 'FAILED' ? 'text-danger' : ''}>
                  {e.status.toLowerCase()}
                  {e.errorMessage ? `: ${e.errorMessage}` : ''}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
