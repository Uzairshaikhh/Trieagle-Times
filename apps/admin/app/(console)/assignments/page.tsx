'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Select, TextArea } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Assignment {
  id: string;
  title: string;
  brief: string | null;
  beat: string | null;
  language: 'en' | 'hi';
  priority: string;
  deadline: string | null;
  status: string;
  overdue: boolean;
  feedback: string | null;
  articleId: string | null;
  filedAt: string | null;
  reporter: { id: string; displayNameEn: string; displayNameHi: string | null; beat: string | null };
}
interface Reporter { id: string; displayNameEn: string; beat: string | null; isActive?: boolean }
interface Cat { id: string; isActive: boolean; name: { en?: string; hi?: string } }
interface Pub { name: string; editions: { id: string; name: string; isActive: boolean }[] }
interface Story { id: string; headline: string; status: string }

const STATUS: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'red' | 'navy' | 'gold' }> = {
  ASSIGNED: { label: 'Assigned', tone: 'navy' },
  ACCEPTED: { label: 'Accepted', tone: 'navy' },
  IN_PROGRESS: { label: 'In progress', tone: 'warning' },
  FILED: { label: 'Filed — to review', tone: 'gold' },
  RETURNED: { label: 'Returned with feedback', tone: 'red' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};
const PRIORITY_TONE: Record<string, 'neutral' | 'warning' | 'red' | 'navy'> = { LOW: 'neutral', NORMAL: 'navy', HIGH: 'warning', URGENT: 'red' };
const TABS = [
  { key: 'open', label: 'Open', q: 'open=true' },
  { key: 'FILED', label: 'Filed', q: 'status=FILED' },
  { key: 'RETURNED', label: 'Returned', q: 'status=RETURNED' },
  { key: 'COMPLETED', label: 'Completed', q: 'status=COMPLETED' },
  { key: 'all', label: 'All', q: '' },
];

export default function AssignmentsPage() {
  const { can } = useAuth();
  const desk = can('assignments.read');
  const [tab, setTab] = useState('open');
  const [mine, setMine] = useState(!desk);
  const [reporter, setReporter] = useState('');
  const q = [TABS.find((t) => t.key === tab)!.q, mine ? 'mine=true' : '', reporter ? `reporterId=${reporter}` : ''].filter(Boolean).join('&');
  const { data, reload } = useApi<{ items: Assignment[]; counts: Record<string, number> }>(`/assignments?${q}`);
  const { data: reporters } = useApi<Reporter[]>('/reporters');
  const { data: cats } = useApi<Cat[]>(desk ? '/categories' : null);
  const { data: pubs } = useApi<Pub[]>(desk ? '/publications' : null);
  const { data: myStories } = useApi<{ items: Story[] }>('/articles?mine=true&pageSize=50');
  const [open, setOpen] = useState(false);
  const [filing, setFiling] = useState<Assignment | null>(null);
  const [returning, setReturning] = useState<Assignment | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const editions = (pubs ?? []).flatMap((p) => p.editions.filter((e) => e.isActive).map((e) => ({ id: e.id, name: `${e.name} — ${p.name}` })));

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'success', text: ok });
      await reload();
      return true;
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
      return false;
    }
  };
  const move = (a: Assignment, status: string, extra: Record<string, unknown> = {}, ok = 'Updated.') => run(() => api(`/assignments/${a.id}/status`, { method: 'POST', body: JSON.stringify({ status, ...extra }) }), ok);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => (f.get(k) as string | null)?.trim() || undefined;
    const ok = await run(
      () => api('/assignments', { method: 'POST', body: JSON.stringify({ title: v('title'), brief: v('brief') ?? null, beat: v('beat') ?? null, language: v('language'), categoryId: v('categoryId') ?? null, editionId: v('editionId') ?? null, reporterId: v('reporterId'), priority: v('priority'), deadline: v('deadline') ? new Date(v('deadline')!).toISOString() : null }) }),
      'Assignment sent to the reporter.',
    );
    if (ok) setOpen(false);
  }

  return (
    <>
      <PageHeader
        kicker="Editorial"
        title="Story assignments"
        description="The desk briefs reporters with a deadline; reporters accept, work on and file their story here; the desk completes it or returns it with feedback."
        actions={can('assignments.create') && <Button onClick={() => setOpen(true)}>New assignment</Button>}
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <nav aria-label="Assignment filters" className="flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)} aria-pressed={tab === t.key} className={cx('rounded-full border px-3.5 py-1.5 text-[13px] font-medium', tab === t.key ? 'border-navy bg-navy-solid text-white' : 'border-border bg-paper')}>
              {t.label}
              {t.key !== 'open' && t.key !== 'all' && data?.counts[t.key] ? <span className="ml-1.5 text-[11px] opacity-80">{data.counts[t.key]}</span> : null}
            </button>
          ))}
        </nav>
        {desk && (
          <div className="ml-auto flex items-end gap-3">
            <Select label="Reporter" value={reporter} onChange={(e) => setReporter(e.target.value)} className="w-56">
              <option value="">Everyone</option>
              {reporters?.map((r) => <option key={r.id} value={r.id}>{r.displayNameEn}</option>)}
            </Select>
            <label className="flex items-center gap-2 pb-2 text-[13px]"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only mine</label>
          </div>
        )}
      </div>

      <ul className="space-y-3" data-testid="assignment-list">
        {data?.items.map((a) => (
          <li key={a.id} className={cx('border bg-paper p-4', a.overdue ? 'border-danger' : 'border-border')}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={STATUS[a.status]?.tone ?? 'neutral'}>{STATUS[a.status]?.label ?? a.status}</Badge>
                  <Badge tone={PRIORITY_TONE[a.priority] ?? 'neutral'}>{a.priority.toLowerCase()}</Badge>
                  {a.overdue && <Badge tone="red">Overdue</Badge>}
                  {a.beat && <span className="text-[12px] text-ink-2">{a.beat}</span>}
                </p>
                <h2 className="mt-1.5 font-serif text-[18px] font-semibold" lang={a.language}>{a.title}</h2>
                {a.brief && <p className="mt-1 max-w-3xl whitespace-pre-line text-[13.5px] text-ink-2">{a.brief}</p>}
                <p className="mt-1.5 text-[12.5px] text-ink-2">
                  {a.reporter.displayNameEn}
                  {a.deadline ? ` · deadline ${fmtDateTime(a.deadline)}` : ' · no deadline'}
                  {a.filedAt ? ` · filed ${fmtDateTime(a.filedAt)}` : ''}
                  {a.articleId && <> · <Link href={`/articles/${a.articleId}`} className="font-semibold text-navy hover:underline">open the story</Link></>}
                </p>
                {a.feedback && <p className="mt-2 border-l-[3px] border-brand-red bg-warm px-3 py-1.5 text-[13px]">Feedback: {a.feedback}</p>}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {a.status === 'ASSIGNED' && <Button size="sm" onClick={() => void move(a, 'ACCEPTED', {}, 'Accepted.')}>Accept</Button>}
                {['ACCEPTED', 'RETURNED'].includes(a.status) && <Button size="sm" variant="secondary" onClick={() => void move(a, 'IN_PROGRESS', {}, 'Marked in progress.')}>Start</Button>}
                {['ACCEPTED', 'IN_PROGRESS', 'RETURNED'].includes(a.status) && <Button size="sm" onClick={() => setFiling(a)}>File story</Button>}
                {can('assignments.update') && a.status === 'FILED' && (
                  <>
                    <Button size="sm" onClick={() => void move(a, 'COMPLETED', {}, 'Completed.')}>Complete</Button>
                    <Button size="sm" variant="secondary" onClick={() => setReturning(a)}>Return with feedback</Button>
                  </>
                )}
                {can('assignments.update') && ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'RETURNED'].includes(a.status) && <Button size="sm" variant="ghost" onClick={() => window.confirm('Cancel this assignment?') && void move(a, 'CANCELLED', {}, 'Cancelled.')}>Cancel</Button>}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {data && data.items.length === 0 && <p className="py-10 text-center text-[14px] text-ink-2">No assignments here.</p>}

      <Drawer open={open} title="New assignment" onClose={() => setOpen(false)} width={560}>
        <form onSubmit={create} className="space-y-4">
          <Field label="Story / headline idea" name="title" required minLength={3} />
          <TextArea label="Brief" name="brief" rows={4} placeholder="Angle, sources to call, photos or video needed…" />
          <Select label="Reporter" name="reporterId" required defaultValue="">
            <option value="" disabled>Choose…</option>
            {reporters?.filter((r) => r.isActive !== false).map((r) => <option key={r.id} value={r.id}>{r.displayNameEn}{r.beat ? ` — ${r.beat}` : ''}</option>)}
          </Select>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Deadline" name="deadline" type="datetime-local" />
            <Select label="Priority" name="priority" defaultValue="NORMAL">
              <option value="LOW">Low</option>
              <option value="NORMAL">Normal</option>
              <option value="HIGH">High</option>
              <option value="URGENT">Urgent</option>
            </Select>
            <Field label="Beat" name="beat" placeholder="Defaults to the reporter's beat" />
            <Select label="Language" name="language" defaultValue="en">
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </Select>
            <Select label="Section" name="categoryId" defaultValue="">
              <option value="">—</option>
              {cats?.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name.en}</option>)}
            </Select>
            <Select label="Edition" name="editionId" defaultValue="">
              <option value="">—</option>
              {editions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
          </div>
          <Button type="submit">Send to the reporter</Button>
        </form>
      </Drawer>

      <Drawer open={Boolean(filing)} title="File your story" onClose={() => setFiling(null)}>
        {filing && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const articleId = new FormData(e.currentTarget).get('articleId') as string;
              if (await move(filing, 'FILED', { articleId }, 'Filed — the desk has been told.')) setFiling(null);
            }}
          >
            <p className="text-[13.5px]">Choose the story you wrote for “{filing.title}”. Write it first under Articles → New if you have not.</p>
            <Select label="Your story" name="articleId" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {myStories?.items.map((s) => <option key={s.id} value={s.id}>{s.headline} ({s.status.toLowerCase().replace(/_/g, ' ')})</option>)}
            </Select>
            <Button type="submit">File story</Button>
          </form>
        )}
      </Drawer>

      <Drawer open={Boolean(returning)} title="Return with feedback" onClose={() => setReturning(null)}>
        {returning && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const feedback = new FormData(e.currentTarget).get('feedback') as string;
              if (await move(returning, 'RETURNED', { feedback }, 'Returned to the reporter.')) setReturning(null);
            }}
          >
            <TextArea label="What needs to change" name="feedback" rows={5} required />
            <Button type="submit">Send back</Button>
          </form>
        )}
      </Drawer>
    </>
  );
}
