'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';
import { APPLICATION_STATUSES } from '@trieagle/shared';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Pagination, Select, TextArea, td, th } from '@/components/Kit';
import { api, getAccessToken } from '@/lib/api-client';
import { errorMessage, fmtDate, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

interface Row {
  id: string;
  fullName: string;
  email: string;
  city: string | null;
  experienceYears: number | null;
  currentRole: string | null;
  status: string;
  createdAt: string;
  retainUntil: string | null;
  jobPost: { id: string; title: string };
}
interface Detail extends Row {
  phone: string | null;
  portfolioUrl: string | null;
  coverLetter: string | null;
  internalNotes: string | null;
  resume: { mimeType: string; sizeBytes: number } | null;
  consent: { noticeVersion: string; grantedAt: string } | null;
  events: { id: string; fromStatus: string | null; toStatus: string; actor: string; note: string | null; createdAt: string }[];
}

const LABEL: Record<string, string> = { RECEIVED: 'Received', SCREENING: 'Screening', SHORTLISTED: 'Shortlisted', INTERVIEW: 'Interview', OFFERED: 'Offered', HIRED: 'Hired', REJECTED: 'Not selected', WITHDRAWN: 'Withdrawn' };
const TONE: Record<string, 'neutral' | 'navy' | 'gold' | 'success' | 'red'> = { RECEIVED: 'neutral', SCREENING: 'navy', SHORTLISTED: 'gold', INTERVIEW: 'gold', OFFERED: 'success', HIRED: 'success', REJECTED: 'red', WITHDRAWN: 'neutral' };

function Applications() {
  const { can } = useAuth();
  const params = useSearchParams();
  const [jobPostId, setJobPostId] = useState(params.get('jobPostId') ?? '');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ page: String(page), pageSize: '25', ...(jobPostId ? { jobPostId } : {}), ...(status ? { status } : {}), ...(q ? { q } : {}) });
  const { data, reload } = useApi<{ items: Row[]; total: number; page: number; pageSize: number; statusCounts: Record<string, number> }>(`/careers/applications?${qs}`);
  const { data: jobs } = useApi<{ items: { id: string; title: string }[] }>(can('careers.read') ? '/careers/jobs?pageSize=100' : null);
  const [openId, setOpenId] = useState<string | null>(params.get('id'));
  const [detail, setDetail] = useState<Detail | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [nextStatus, setNextStatus] = useState('');
  const [note, setNote] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!openId) return setDetail(null);
    api<Detail>(`/careers/applications/${openId}`)
      .then((d) => {
        setDetail(d);
        setNotes(d.internalNotes ?? '');
        setNextStatus('');
        setNote('');
      })
      .catch((e) => setMsg({ tone: 'error', text: errorMessage(e) }));
  }, [openId]);

  async function changeStatus() {
    if (!detail || !nextStatus) return;
    try {
      setDetail(await api<Detail>(`/careers/applications/${detail.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus, note: note || null }) }));
      setNextStatus('');
      setNote('');
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }
  async function saveNotes() {
    if (!detail) return;
    try {
      await api(`/careers/applications/${detail.id}/notes`, { method: 'PATCH', body: JSON.stringify({ internalNotes: notes || null }) });
      setMsg({ tone: 'success', text: 'Notes saved.' });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }
  async function download() {
    if (!detail) return;
    const res = await fetch(`/api/v1/careers/applications/${detail.id}/resume`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
    if (!res.ok) return setMsg({ tone: 'error', text: 'Download failed.' });
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'resume';
    const url = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    URL.revokeObjectURL(url);
  }
  async function erase() {
    if (!detail) return;
    const reason = window.prompt(`Permanently delete ${detail.fullName}'s application and resume? This cannot be undone.\n\nReason (e.g. "Applicant asked for deletion"):`);
    if (reason === null) return;
    try {
      await api(`/careers/applications/${detail.id}?reason=${encodeURIComponent(reason)}`, { method: 'DELETE' });
      setOpenId(null);
      setMsg({ tone: 'success', text: 'Application and resume permanently deleted.' });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }

  return (
    <>
      <PageHeader kicker="People" title="Applications" description="Applicant personal data. Opening an application and downloading a resume are recorded in the audit log. Applications are deleted automatically after the retention period." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="mb-4 flex flex-wrap gap-3">
        {jobs && (
          <select aria-label="Vacancy" value={jobPostId} onChange={(e) => { setJobPostId(e.target.value); setPage(1); }} className="h-9 max-w-xs rounded-sm border border-border bg-paper px-2 text-sm">
            <option value="">All vacancies</option>
            {jobs.items.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
              </option>
            ))}
          </select>
        )}
        <select aria-label="Stage" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
          <option value="">All stages</option>
          {APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LABEL[s]} {data?.statusCounts[s] ? `(${data.statusCounts[s]})` : ''}
            </option>
          ))}
        </select>
        <input type="search" aria-label="Search applicants" placeholder="Name, email or city…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="h-9 w-64 rounded-sm border border-border bg-paper px-3 text-sm" />
      </div>
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>Applicant</th>
            <th className={th}>Vacancy</th>
            <th className={th}>Experience</th>
            <th className={th}>Stage</th>
            <th className={th}>Received</th>
          </tr>
        </thead>
        <tbody>
          {data?.items.map((a) => (
            <tr key={a.id} className="cursor-pointer hover:bg-warm" onClick={() => setOpenId(a.id)}>
              <td className={td}>
                <p className="font-medium">{a.fullName}</p>
                <p className="text-[12px] text-ink-2">{[a.email, a.city].filter(Boolean).join(' · ')}</p>
              </td>
              <td className={td}>{a.jobPost.title}</td>
              <td className={cx(td, 'text-ink-2')}>{[a.experienceYears != null ? `${a.experienceYears} yrs` : null, a.currentRole].filter(Boolean).join(' · ') || '—'}</td>
              <td className={td}>
                <Badge tone={TONE[a.status]}>{LABEL[a.status]}</Badge>
              </td>
              <td className={cx(td, 'whitespace-nowrap text-ink-2')}>{fmtDate(a.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && data.items.length === 0 && <p className="border-b border-border bg-paper px-3 py-8 text-center text-[13px] text-ink-2">No applications.</p>}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      <Drawer open={Boolean(openId)} title={detail?.fullName ?? 'Application'} onClose={() => setOpenId(null)} width={620}>
        {detail && (
          <div className="space-y-6">
            <div>
              <p className="text-[13px] text-ink-2">{detail.jobPost.title}</p>
              <Badge tone={TONE[detail.status]}>{LABEL[detail.status]}</Badge>
            </div>
            <dl className="grid grid-cols-[150px_1fr] gap-y-1.5 text-[13.5px]">
              <dt className="text-ink-2">Email</dt>
              <dd>
                <a className="text-navy hover:underline" href={`mailto:${detail.email}`}>
                  {detail.email}
                </a>
              </dd>
              <dt className="text-ink-2">Phone</dt>
              <dd>{detail.phone ?? '—'}</dd>
              <dt className="text-ink-2">City</dt>
              <dd>{detail.city ?? '—'}</dd>
              <dt className="text-ink-2">Experience</dt>
              <dd>{detail.experienceYears != null ? `${detail.experienceYears} years` : '—'}</dd>
              <dt className="text-ink-2">Current role</dt>
              <dd>{detail.currentRole ?? '—'}</dd>
              <dt className="text-ink-2">Portfolio</dt>
              <dd className="truncate">
                {detail.portfolioUrl ? (
                  <a className="text-navy hover:underline" href={detail.portfolioUrl} target="_blank" rel="noreferrer noopener nofollow">
                    {detail.portfolioUrl}
                  </a>
                ) : (
                  '—'
                )}
              </dd>
              <dt className="text-ink-2">Consent</dt>
              <dd>{detail.consent ? `${detail.consent.noticeVersion}, ${fmtDateTime(detail.consent.grantedAt)}` : '—'}</dd>
              <dt className="text-ink-2">Delete after</dt>
              <dd>{fmtDate(detail.retainUntil)}</dd>
            </dl>
            {detail.coverLetter && (
              <div>
                <p className="mb-1 text-[12px] font-semibold uppercase tracking-wider text-ink-2">Cover letter</p>
                <p className="whitespace-pre-wrap text-[14px] leading-relaxed">{detail.coverLetter}</p>
              </div>
            )}
            {detail.resume && can('applications.download_resume') && (
              <Button variant="secondary" onClick={() => void download()}>
                Download resume ({detail.resume.mimeType === 'application/pdf' ? 'PDF' : 'Word'}, {detail.resume.sizeBytes < 1024 ? '<1 KB' : detail.resume.sizeBytes < 1048576 ? `${Math.round(detail.resume.sizeBytes / 1024)} KB` : `${(detail.resume.sizeBytes / 1048576).toFixed(1)} MB`})
              </Button>
            )}
            {can('applications.update_status') && (
              <div className="space-y-3 border-t border-border pt-4">
                <Select label="Move to stage" name="next-status" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                  <option value="">Choose…</option>
                  {APPLICATION_STATUSES.filter((s) => s !== detail.status).map((s) => (
                    <option key={s} value={s}>
                      {LABEL[s]}
                    </option>
                  ))}
                </Select>
                <TextArea label="Note (internal)" name="status-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
                <Button size="sm" disabled={!nextStatus} onClick={() => void changeStatus()}>
                  Update stage
                </Button>
                <TextArea label="Internal notes" name="internal-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} hint="Visible to recruitment staff only; deleted with the application." />
                <Button size="sm" variant="secondary" onClick={() => void saveNotes()}>
                  Save notes
                </Button>
              </div>
            )}
            <div className="border-t border-border pt-4">
              <p className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-2">History</p>
              <ol className="space-y-2">
                {detail.events.map((e) => (
                  <li key={e.id} className="text-[13px]">
                    <span className="font-medium">{e.actor}</span> → {LABEL[e.toStatus]} <span className="text-ink-2">· {fmtDateTime(e.createdAt)}</span>
                    {e.note && <p className="text-ink-2">“{e.note}”</p>}
                  </li>
                ))}
              </ol>
            </div>
            {can('applications.delete') && (
              <div className="border-t border-border pt-4">
                <Button variant="danger" size="sm" onClick={() => void erase()}>
                  Delete application permanently
                </Button>
                <p className="mt-1.5 text-[12px] text-ink-2">Use when an applicant asks for their data to be erased.</p>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </>
  );
}

export default function ApplicationsPage() {
  return (
    <Suspense>
      <Applications />
    </Suspense>
  );
}
