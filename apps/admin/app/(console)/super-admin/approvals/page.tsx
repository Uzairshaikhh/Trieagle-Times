'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { LangBadge, Notice, Select, StatusBadge, td, th } from '@/components/Kit';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { api } from '@/lib/api-client';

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

interface ArticleRow { id: string; language: string; status: string; headline: string; updatedAt: string; isBreaking: boolean; author: { displayName: string } | null; category: { slug: string } | null }
interface ArticleList { items: ArticleRow[]; total: number; statusCounts: Record<string, number> }
const ARTICLE_TABS = [
  ['SUBMITTED', 'Submitted'],
  ['UNDER_REVIEW', 'Under review'],
  ['APPROVED', 'Approved, not published'],
] as const;

/** Super Admin: stories waiting for a decision, each publishable in one click. */
function ArticleApprovals() {
  const [status, setStatus] = useState<string>('SUBMITTED');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { data, reload } = useApi<ArticleList>(`/articles?status=${status}&pageSize=50&sort=updated`);
  const publish = async (a: ArticleRow) => {
    setBusy(a.id);
    setMsg(null);
    try {
      await api(`/articles/${a.id}/transitions`, { method: 'POST', body: JSON.stringify({ action: 'publish' }) });
      setMsg({ tone: 'success', text: `Published: ${a.headline}` });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section data-testid="article-approvals">
      <p className="mb-3 text-[13.5px] text-ink-2">Stories written by admins and reporters. As Super Admin you can publish any of them straight away — no review steps needed — or open a story to edit it first, return it or reject it.</p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <nav aria-label="Article status" className="mb-4 flex flex-wrap gap-1 border-b border-border text-[13.5px]">
        {ARTICLE_TABS.map(([k, label]) => (
          <button key={k} onClick={() => setStatus(k)} aria-pressed={status === k} className={cx('-mb-px border-b-2 px-3 py-2', status === k ? 'border-navy font-semibold' : 'border-transparent text-ink-2 hover:text-ink')}>
            {label}
            {(data?.statusCounts?.[k] ?? 0) > 0 && <span className="ml-1.5 bg-brand-red px-1.5 text-[11px] font-bold text-white">{data!.statusCounts[k]}</span>}
          </button>
        ))}
      </nav>
      {data && !data.items.length && <p className="text-[13.5px] text-ink-2">Nothing here.</p>}
      {data && data.items.length > 0 && (
        <table className="w-full border-collapse bg-paper">
          <thead><tr><th className={th}>Headline</th><th className={th}>Section</th><th className={th}>Language</th><th className={th}>By</th><th className={th}>Updated</th><th className={th}></th></tr></thead>
          <tbody>
            {data.items.map((a) => (
              <tr key={a.id}>
                <td className={td}><Link href={`/articles/${a.id}`} className="font-semibold text-navy hover:underline">{a.headline}</Link>{a.isBreaking && <Badge tone="red">breaking</Badge>}</td>
                <td className={td}>{a.category?.slug ?? '—'}</td>
                <td className={td}><LangBadge lang={a.language} /></td>
                <td className={td}>{a.author?.displayName ?? '—'}</td>
                <td className={td}>{fmtDateTime(a.updatedAt)}</td>
                <td className={td}>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy === a.id} onClick={() => void publish(a)} data-testid="publish-now">Publish now</Button>
                    <Link href={`/articles/${a.id}`} className="self-center text-[13px] text-navy underline">Open</Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

interface VideoRow { id: string; title: string; language: string; status: string; processing: string; updatedAt?: string; createdAt?: string }
interface VideoList { items: VideoRow[]; counts: { byStatus: Record<string, number> } }

/** Videos submitted for review by admins, publishable in one click. */
function VideoApprovals() {
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { data, reload } = useApi<VideoList>('/videos?status=PENDING_REVIEW');
  const publish = async (v: VideoRow) => {
    setBusy(v.id);
    setMsg(null);
    try {
      await api(`/videos/${v.id}/transitions`, { method: 'POST', body: JSON.stringify({ action: 'publish' }) });
      setMsg({ tone: 'success', text: `Published: ${v.title}` });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section data-testid="video-approvals">
      <p className="mb-3 text-[13.5px] text-ink-2">Videos submitted by admins for review. Your own videos can be published directly from the video page.</p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {data && !data.items.length && <p className="text-[13.5px] text-ink-2">No videos waiting.</p>}
      {data && data.items.length > 0 && (
        <table className="w-full border-collapse bg-paper">
          <thead><tr><th className={th}>Title</th><th className={th}>Language</th><th className={th}>Processing</th><th className={th}></th></tr></thead>
          <tbody>
            {data.items.map((v) => (
              <tr key={v.id}>
                <td className={td}><Link href={`/videos/${v.id}`} className="font-semibold text-navy hover:underline">{v.title}</Link></td>
                <td className={td}><LangBadge lang={v.language} /></td>
                <td className={td}>{v.processing}</td>
                <td className={td}>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy === v.id} onClick={() => void publish(v)}>Publish now</Button>
                    <Link href={`/videos/${v.id}`} className="self-center text-[13px] text-navy underline">Open</Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Super Admin approvals: articles and newspapers in one place. */
export default function Approvals() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'articles' | 'videos' | 'newspapers'>('articles');
  const { data: arts } = useApi<ArticleList>(can('articles.publish') ? '/articles?pageSize=1' : null);
  const { data: issues } = useApi<{ pending: number }>(can('issues.approve') ? '/newspapers-approvals/count' : null);
  const { data: vids } = useApi<VideoList>(can('videos.publish') ? '/videos?status=PENDING_REVIEW' : null);
  const vWaiting = vids?.counts?.byStatus?.['PENDING_REVIEW'] ?? 0;
  const waiting = (arts?.statusCounts?.['SUBMITTED'] ?? 0) + (arts?.statusCounts?.['UNDER_REVIEW'] ?? 0) + (arts?.statusCounts?.['APPROVED'] ?? 0);
  return (
    <>
      <PageHeader kicker="Super Admin panel" title="Approvals" description="Everything waiting for your decision: stories and videos to publish on the website, and newspaper issues to approve and publish." />
      <div role="tablist" className="mb-6 flex gap-1 border-b-2 border-ink">
        {(['articles', 'videos', 'newspapers'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('px-4 py-2 text-[15px] font-semibold', tab === t ? 'bg-navy-solid text-white' : 'text-ink-2 hover:text-ink')}>
            {t === 'articles' ? 'Articles' : t === 'videos' ? 'Videos' : 'Newspapers'}
            {t === 'videos' && vWaiting > 0 && <span className="ml-2 bg-brand-red px-1.5 text-[11px] font-bold text-white">{vWaiting}</span>}
            {t === 'articles' && waiting > 0 && <span className="ml-2 bg-brand-red px-1.5 text-[11px] font-bold text-white">{waiting}</span>}
            {t === 'newspapers' && (issues?.pending ?? 0) > 0 && <span className="ml-2 bg-brand-red px-1.5 text-[11px] font-bold text-white">{issues!.pending}</span>}
          </button>
        ))}
      </div>
      {tab === 'articles' ? (can('articles.publish') ? <ArticleApprovals /> : <Notice>Only the Super Admin publishes from here.</Notice>) : tab === 'videos' ? <VideoApprovals /> : <NewspaperApprovals />}
    </>
  );
}

/** Every newspaper submitted by admins arrives here automatically. */
function NewspaperApprovals() {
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
      <h2 className="sr-only">Newspaper Approval Centre</h2>
      <p className="mb-4 text-[13.5px] text-ink-2">Issues submitted by admins, and issues you prepared yourself (open one and choose “Publish now”).</p>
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
