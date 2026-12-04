'use client';

import { useState } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { LangBadge, Notice } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Comment {
  id: string;
  name: string;
  body: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  moderatedAt: string | null;
  hasLink: boolean;
  article: { id: string; headline: string; slug: string; language: 'en' | 'hi'; category: { slug: string } | null } | null;
}
const TABS = [
  { key: 'PENDING', label: 'Waiting' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
];
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/** Every reader comment waits here; nothing appears on the website until a moderator approves it. */
export default function CommentsPage() {
  const [tab, setTab] = useState('PENDING');
  const { data, reload } = useApi<Comment[]>(`/comments?status=${tab}`);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const act = async (c: Comment, status: 'APPROVED' | 'REJECTED') => {
    setMsg(null);
    try {
      await api(`/comments/${c.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setMsg({ tone: 'success', text: status === 'APPROVED' ? 'Approved: the comment is now on the story.' : 'Rejected: the comment will not be shown.' });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  return (
    <>
      <PageHeader kicker="Readers" title="Comment moderation" description="Readers comment under stories with a name only (no email or account). Every comment is held until approved here. Comments containing links are flagged as likely spam." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <nav aria-label="Comment status" className="mb-4 flex gap-1.5">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)} aria-pressed={tab === t.key} className={cx('rounded-full border px-3 py-1 text-[13px] font-medium', tab === t.key ? 'border-navy bg-navy-solid text-white' : 'border-border hover:border-navy')}>
            {t.label}
          </button>
        ))}
      </nav>
      <ul className="space-y-3" data-testid="comment-queue">
        {data?.map((c) => (
          <li key={c.id} className="border border-border bg-paper p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 max-w-3xl">
                <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-2">
                  <strong className="text-[14px] text-ink">{c.name}</strong>
                  <span>{fmtDateTime(c.createdAt)}</span>
                  {c.hasLink && <Badge tone="warning">Contains a link</Badge>}
                </p>
                <p className="mt-1.5 whitespace-pre-line text-[14.5px]">{c.body}</p>
                {c.article && (
                  <p className="mt-2 flex items-center gap-2 text-[12.5px] text-ink-2">
                    <LangBadge lang={c.article.language} /> On:{' '}
                    <a href={`${SITE}/${c.article.language}/${c.article.category?.slug ?? 'news'}/${encodeURIComponent(c.article.slug)}`} target="_blank" rel="noreferrer" className="font-semibold text-navy hover:underline">{c.article.headline}</a>
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                {c.status !== 'APPROVED' && <Button size="sm" onClick={() => void act(c, 'APPROVED')}>Approve</Button>}
                {c.status !== 'REJECTED' && <Button size="sm" variant="ghost" onClick={() => void act(c, 'REJECTED')}>Reject</Button>}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {data && data.length === 0 && <p className="py-10 text-center text-[14px] text-ink-2">{tab === 'PENDING' ? 'Nothing waiting. All caught up.' : 'None.'}</p>}
    </>
  );
}
