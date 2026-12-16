'use client';

import { periodLabel } from '@trieagle/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';
import { Notice } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { problemHref } from '@/lib/problem-link';
import { errorMessage, fmtDateTime } from '@/lib/use-api';

export interface Workflow {
  status: string;
  currentVersion: number;
  deadlineAt: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  editable: boolean;
  assignedEditor: { id: string; displayName: string } | null;
  assignedDesigner: { id: string; displayName: string } | null;
  actions: string[];
  versions: { version: number; reason: string | null; reference: string | null; statusAtSnapshot: string; createdAt: string; by: string | null }[];
  reviews: { id: string; action: string; notes: string | null; pages: number[]; createdAt: string; by: string | null; issueVersion: number }[];
  checks: { level: 'error' | 'warning'; code: string; message: string; page?: number }[];
}

interface IssueInfo { id: string; title?: string | null; edition: { name: string }; language: string; issueDate: string; periodEnd?: string | null; issueNumber: number; pageCount: number }

const PATH = [
  ['DRAFT', 'Draft'],
  ['IN_DESIGN', 'In design'],
  ['PENDING_APPROVAL', 'Pending Super Admin approval'],
  ['PUBLISHED', 'Approved & published'],
] as const;
const SIDE: Record<string, string> = { REVISION_REQUESTED: 'Revision requested', REJECTED: 'Rejected', ARCHIVED: 'Archived' };
const REVIEW_LABEL: Record<string, string> = { SUBMIT: 'Submitted', REQUEST_CORRECTIONS: 'Corrections requested', REJECT: 'Rejected', APPROVE_PUBLISH: 'Approved & published', ALLOW_RESUBMISSION: 'Resubmission allowed', ARCHIVE: 'Archived' };

type Dialog = { action: 'request_corrections' | 'reject' | 'allow_resubmission' | 'approve_publish' | 'submit' | 'reopen' } | null;

export function IssueWorkflowPanel({ issue, wf, onChanged }: { issue: IssueInfo; wf: Workflow; onChanged: () => Promise<void> }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notes, setNotes] = useState('');
  const [pages, setPages] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string; details?: { message: string; page?: number; block?: string }[] } | null>(null);
  const [receipt, setReceipt] = useState<{ reference: string | null; at: string; by: string | null } | null>(null);
  const idx = PATH.findIndex(([s]) => s === wf.status);
  const errors = wf.checks.filter((c) => c.level === 'error');

  async function run(action: string, comment?: string, pg?: number[]) {
    setBusy(true);
    setMsg({ tone: 'info', text: action === 'submit' ? 'Validating the issue and running preflight on every page…' : action === 'approve_publish' ? 'Final checks, preflight and the final print PDF are being produced…' : 'Saving…' });
    try {
      const r = await api<Workflow & { reference: string | null }>(`/newspapers/${issue.id}/transitions`, { method: 'POST', body: JSON.stringify({ action, comment: comment || null, pages: pg ?? [] }) });
      await onChanged();
      setDialog(null);
      setNotes('');
      setPages([]);
      if (action === 'submit') {
        const sub = r.reviews.find((x) => x.action === 'SUBMIT');
        setReceipt({ reference: r.reference, at: sub?.createdAt ?? new Date().toISOString(), by: sub?.by ?? null });
        setMsg(null);
      } else setMsg({ tone: 'success', text: action === 'approve_publish' ? 'Approved and published. The final PDF is ready below; the submitting admin has been notified.' : action === 'request_corrections' ? 'Corrections requested. The admin has been notified and can edit and resubmit.' : action === 'reject' ? 'Issue rejected. The admin has been notified.' : 'Done.' });
    } catch (e) {
      const body = (e as { body?: { details?: { message: string; page?: number; block?: string }[] } }).body;
      setMsg({ tone: 'error', text: errorMessage(e).split(':')[0] ?? 'Failed', details: body?.details });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Workflow" className="mb-8 border border-border bg-warm p-4">
      <ol className="mb-3 flex flex-wrap items-center gap-1 text-[11.5px]">
        {PATH.map(([s, label], i) => (
          <li key={s} className={cx('px-2 py-1', idx >= 0 && i < idx ? 'bg-info-tint text-navy' : i === idx ? 'bg-navy-solid font-semibold text-white' : 'bg-paper text-ink-2')}>
            {label}
          </li>
        ))}
        {SIDE[wf.status] && <li className={cx('px-2 py-1 font-semibold', wf.status === 'REJECTED' ? 'bg-[#a11212] text-white' : 'bg-warning-tint text-warning')}>{SIDE[wf.status]}</li>}
      </ol>

      {receipt && (
        <div role="status" className="mb-4 border-l-[3px] border-success bg-paper px-4 py-3 text-[13.5px]">
          <p className="font-semibold">Newspaper successfully submitted to Super Admin for review and approval.</p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
            <dt className="text-ink-2">Issue</dt><dd>{issue.title ?? `${issue.edition.name} — No. ${issue.issueNumber}`}</dd>
            <dt className="text-ink-2">Edition</dt><dd>{issue.edition.name}</dd>
            <dt className="text-ink-2">Language</dt><dd>{issue.language === 'hi' ? 'Hindi' : 'English'}</dd>
            <dt className="text-ink-2">Covers</dt><dd>{periodLabel(issue.issueDate, issue.periodEnd, 'en')}</dd>
            <dt className="text-ink-2">Submitted</dt><dd>{fmtDateTime(receipt.at)}{receipt.by ? ` by ${receipt.by}` : ''}</dd>
            <dt className="text-ink-2">Status</dt><dd>Pending Super Admin approval</dd>
            <dt className="text-ink-2">Reference</dt><dd className="font-mono">{receipt.reference}</dd>
          </dl>
        </div>
      )}
      {msg && (
        <Notice tone={msg.tone}>
          {msg.text}
          {msg.details && msg.details.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {msg.details.map((d, i) => (
                <li key={i}>
                  {d.page ? `p. ${d.page}: ` : ''}
                  {d.message}
                  {d.page ? (
                    <>
                      {' '}
                      <Link className="font-semibold text-navy underline" href={problemHref(issue.id, d.page, d.block)} data-testid="go-to-problem">
                        Show on page {d.page} →
                      </Link>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Notice>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {wf.actions.includes('submit') && !wf.actions.includes('approve_publish') && (
          <Button disabled={busy} onClick={() => void run('submit')}>
            Submit to Super Admin for approval
          </Button>
        )}
        {wf.actions.includes('approve_publish') && (
          <Button disabled={busy} onClick={() => setDialog({ action: 'approve_publish' })}>
            {wf.status === 'PENDING_APPROVAL' ? 'Approve and publish' : 'Publish now (Super Admin)'}
          </Button>
        )}
        {wf.actions.includes('request_corrections') && (
          <Button variant="secondary" disabled={busy} onClick={() => setDialog({ action: 'request_corrections' })}>
            Request corrections
          </Button>
        )}
        {wf.actions.includes('reject') && (
          <Button variant="danger" disabled={busy} onClick={() => setDialog({ action: 'reject' })}>
            Reject
          </Button>
        )}
        {wf.actions.includes('allow_resubmission') && (
          <Button variant="secondary" disabled={busy} onClick={() => setDialog({ action: 'allow_resubmission' })}>
            Allow a corrected resubmission
          </Button>
        )}
        {wf.actions.includes('reopen') && (
          <Button variant="secondary" disabled={busy} onClick={() => setDialog({ action: 'reopen' })} data-testid="reopen-issue">
            Reopen for changes
          </Button>
        )}
        {wf.actions.includes('archive') && (
          <Button variant="ghost" disabled={busy} onClick={() => void run('archive')}>
            Archive
          </Button>
        )}
        {wf.actions.length === 0 && (
          <span className="text-[13px] text-ink-2">
            {wf.status === 'PENDING_APPROVAL' ? 'Submitted — waiting for the Super Admin. You can preview it but not change it.' : wf.status === 'PUBLISHED' ? 'Published.' : wf.status === 'REJECTED' ? 'Rejected. The Super Admin can allow a corrected resubmission.' : 'No workflow step available to you at this stage.'}
          </span>
        )}
      </div>

      {dialog && (
        <div className="mt-4 border border-border bg-paper p-4">
          {dialog.action === 'reopen' && (
            <p className="mb-2 text-[13px] text-ink-2">The issue becomes editable again as a new version. Readers keep seeing the published e-paper until you publish it again — then its print PDF and e-paper are replaced (and its Hindi edition is made again if it was not published).</p>
          )}
          {dialog.action === 'approve_publish' ? (
            <>
              <p className="text-[14px] font-semibold">Approve and publish this issue?</p>
              <p className="mt-1 text-[13px] text-ink-2">Final checks and preflight run first. If they pass, the final print PDF is produced, the issue is published to the e-paper and archive, and the submitting admin is notified. Afterwards only the Super Admin can reopen it for changes.</p>
            </>
          ) : (
            <>
              <label className="flex flex-col gap-1 text-[13.5px] font-semibold">
                {dialog.action === 'request_corrections' ? 'Correction instructions' : dialog.action === 'reject' ? 'Reason for rejection (required)' : dialog.action === 'reopen' ? 'What will be changed (recorded)' : 'Reason (recorded)'}
                <textarea aria-label="Review notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} className="border border-border p-2 font-normal" />
              </label>
              {dialog.action === 'request_corrections' && (
                <fieldset className="mt-2 text-[13px]">
                  <legend className="mb-1 font-semibold">Affected pages</legend>
                  <div className="flex flex-wrap gap-3">
                    {Array.from({ length: issue.pageCount }, (_, i) => i + 1).map((p) => (
                      <label key={p} className="flex items-center gap-1">
                        <input type="checkbox" checked={pages.includes(p)} onChange={(e) => setPages((cur) => (e.target.checked ? [...cur, p].sort((a, b) => a - b) : cur.filter((x) => x !== p)))} /> Page {p}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            </>
          )}
          <div className="mt-3 flex gap-2">
            <Button size="sm" disabled={busy || (dialog.action !== 'approve_publish' && !notes.trim())} variant={dialog.action === 'reject' ? 'danger' : 'primary'} onClick={() => void run(dialog.action, notes, pages)}>
              {dialog.action === 'approve_publish' ? 'Yes, approve and publish' : dialog.action === 'request_corrections' ? 'Send correction request' : dialog.action === 'reject' ? 'Reject issue' : dialog.action === 'reopen' ? 'Reopen the issue' : 'Confirm'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      <div className="mt-4 grid gap-6 lg:grid-cols-3">
        <div>
          <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wider">Checks</h2>
          {wf.checks.length === 0 && <p className="text-[13px] text-success">All issue checks pass.</p>}
          <ul className="space-y-1 text-[13px]">
            {wf.checks.map((c, i) => (
              <li key={i} className={c.level === 'error' ? 'text-danger' : 'text-warning'}>
                {c.level === 'error' ? '✕' : '!'} {c.page ? `p. ${c.page}: ` : ''}
                {c.message}
              </li>
            ))}
          </ul>
          {errors.length > 0 && <p className="mt-2 text-[12px] text-ink-2">Errors must be fixed before submission. Submitting also runs print preflight on every page.</p>}
        </div>
        <div>
          <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wider">Review history</h2>
          {wf.reviews.length === 0 ? (
            <p className="text-[13px] text-ink-2">Not submitted yet.</p>
          ) : (
            <ul className="space-y-2 text-[13px]">
              {wf.reviews.map((r) => (
                <li key={r.id} className="border-b border-border pb-2">
                  <span className="font-semibold">{REVIEW_LABEL[r.action] ?? r.action}</span> · v{r.issueVersion} · {fmtDateTime(r.createdAt)}
                  {r.by ? ` · ${r.by}` : ''}
                  {r.pages.length > 0 && <Badge tone="warning">pages {r.pages.join(', ')}</Badge>}
                  {r.notes && <p className="mt-0.5 whitespace-pre-line text-ink-2">{r.notes}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wider">Versions</h2>
          {wf.versions.length ? (
            <ul className="space-y-1 text-[13px]">
              {wf.versions.map((v) => (
                <li key={v.version}>
                  <Link className="text-navy hover:underline" href={`/issues/${issue.id}/versions/${v.version}`}>
                    Snapshot {v.version}
                  </Link>{' '}
                  · {v.statusAtSnapshot === 'PENDING_APPROVAL' ? 'as submitted' : v.statusAtSnapshot.toLowerCase().replace(/_/g, ' ')} · {fmtDateTime(v.createdAt)}
                  {v.reference ? <span className="font-mono"> · {v.reference}</span> : ''}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-2">The exact submitted version and the published version are kept as read-only snapshots.</p>
          )}
        </div>
      </div>
    </section>
  );
}
