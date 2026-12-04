'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { LangBadge, Notice, Select, StatusBadge, td, th } from '@/components/Kit';
import { useAuth } from '@/lib/auth-context';
import { fmtDateTime, useApi } from '@/lib/use-api';

interface Row { id: string; title: string; edition: string; language: string; issueDate: string; pageCount: number; template: string | null; status: string; version: number; reference: string | null; submittedBy: string | null; submittedAt: string | null; resubmission: boolean; updatedAt: string; priority: 'urgent' | 'high' | 'normal' | null; lastReview: { action: string; notes: string | null } | null }
interface Pub { language: string; editions: { id: string; name: string }[] }

const TABS = [
  ['PENDING_APPROVAL', 'Pending approval'],
  ['REVISION_REQUESTED', 'Revision requested'],
  ['REJECTED', 'Rejected'],
  ['PUBLISHED', 'Published'],
  ['ARCHIVED', 'Archived'],
  ['', 'All'],
] as const;

/** Super Admin: every newspaper submitted by admins arrives here automatically. */
export default function ApprovalCentre() {
  const { can } = useAuth();
  const [status, setStatus] = useState('PENDING_APPROVAL');
  const [language, setLanguage] = useState('');
  const [editionId, setEditionId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const qs = new URLSearchParams(Object.entries({ status, language, editionId, from, to }).filter(([, v]) => v)).toString();
  const allowed = can('issues.approve');
  const { data, error } = useApi<Row[]>(allowed ? `/newspapers-approvals?${qs}` : null);
  const { data: pending } = useApi<{ pending: number }>(allowed ? '/newspapers-approvals/count' : null);
  const { data: pubs } = useApi<Pub[]>(allowed ? '/publications' : null);
  if (!allowed) return <Notice>Only the Super Admin approves and publishes newspapers.</Notice>;
  const editions = pubs?.flatMap((p) => p.editions.map((e) => ({ ...e, label: `${e.name} (${p.language.toUpperCase()})` }))) ?? [];
  return (
    <>
      <PageHeader kicker="Super Admin panel" title="Newspaper Approval Centre" description="Every issue an admin submits appears here automatically, with the exact submitted version preserved. Open an issue to review all pages, make final corrections, then approve and publish, request corrections or reject." />
      {error && <Notice>{error}</Notice>}
      <nav aria-label="Status" className="mb-4 flex flex-wrap gap-1 border-b border-border text-[13.5px]">
        {TABS.map(([k, label]) => (
          <button key={k} onClick={() => setStatus(k)} aria-pressed={status === k} className={cx('-mb-px border-b-2 px-3 py-2', status === k ? 'border-navy font-semibold' : 'border-transparent text-ink-2 hover:text-ink')}>
            {label}
            {k === 'PENDING_APPROVAL' && (pending?.pending ?? 0) > 0 && <span className="ml-1.5 bg-brand-red px-1.5 text-[11px] font-bold text-white">{pending!.pending}</span>}
          </button>
        ))}
      </nav>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <Select label="Language" value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">Hindi and English</option>
          <option value="hi">Hindi editions</option>
          <option value="en">English editions</option>
        </Select>
        <Select label="Edition" value={editionId} onChange={(e) => setEditionId(e.target.value)}>
          <option value="">All editions</option>
          {editions.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </Select>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
          Publication from
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 border border-border px-2" />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
          to
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 border border-border px-2" />
        </label>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Issue</th>
            <th className={th}>Publication date</th>
            <th className={th}>Pages / template</th>
            <th className={th}>Submitted</th>
            <th className={th}>Status</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {data?.map((r) => (
            <tr key={r.id}>
              <td className={td}>
                <span className="font-medium">{r.title}</span> <LangBadge lang={r.language} />
                <span className="block text-[12px] text-ink-2">
                  {r.edition}
                  {r.reference && <span className="font-mono"> · {r.reference}</span>} · v{r.version}
                  {r.resubmission && ' · resubmission'}
                </span>
              </td>
              <td className={td}>
                {new Date(r.issueDate).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}
                {r.priority && r.priority !== 'normal' && <Badge tone="red">{r.priority === 'urgent' ? 'due today' : 'due tomorrow'}</Badge>}
              </td>
              <td className={td}>
                {r.pageCount} pages
                <span className="block text-[12px] text-ink-2">{r.template}</span>
              </td>
              <td className={td}>
                {r.submittedBy ?? '—'}
                <span className="block text-[12px] text-ink-2">{r.submittedAt ? fmtDateTime(r.submittedAt) : ''} · modified {fmtDateTime(r.updatedAt)}</span>
              </td>
              <td className={td}>
                <StatusBadge status={r.status} />
                {r.lastReview?.notes && <span className="mt-1 block max-w-[260px] truncate text-[12px] text-ink-2" title={r.lastReview.notes}>{r.lastReview.notes}</span>}
              </td>
              <td className={td}>
                <Link className="font-medium text-navy hover:underline" href={`/issues/${r.id}`}>
                  {r.status === 'PENDING_APPROVAL' ? 'Review' : 'Open'}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && data.length === 0 && <p className="mt-6 text-[14px] text-ink-2">{status === 'PENDING_APPROVAL' ? 'Nothing is waiting for approval.' : 'No issues match these filters.'}</p>}
    </>
  );
}
