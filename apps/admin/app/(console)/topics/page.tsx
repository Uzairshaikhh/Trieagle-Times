'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';

interface Suggestion { name: string; stories: { id: string; headline: string; publishedAt: string | null }[] }

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://trieagletimes.com';
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/**
 * Topic pages: one page per case, brand, bill or agency, listing every story about it (English and
 * Hindi). The names below run through several published stories and have no page yet. Untick a
 * story that doesn't belong, rename if needed, then create. Remove a topic on the Tags page.
 */
export default function TopicsPage() {
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<Suggestion[]>('/topics/suggestions');
  const [names, setNames] = useState<Record<string, string>>({});
  const [off, setOff] = useState<Record<string, Set<string>>>({});
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string; link?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function create(s: Suggestion) {
    const ids = s.stories.map((x) => x.id).filter((id) => !off[s.name]?.has(id));
    const name = (names[s.name] ?? s.name).trim();
    setBusy(s.name);
    setMsg(null);
    try {
      const r = await api<{ english: number; hindi: number; paths: { en: string; hi: string | null } }>('/topics', { method: 'POST', body: JSON.stringify({ name, articleIds: ids }) });
      setMsg({ tone: 'success', text: `Topic page “${name}” created: ${r.english} English and ${r.hindi} Hindi stories.`, link: `${SITE}${r.paths.en}` });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  if (!can('tags.create')) return <Notice>You do not have permission to create topic pages.</Notice>;
  return (
    <>
      <PageHeader
        kicker="Editorial"
        title="Topic pages"
        description="One page per case, brand, bill or agency, with every story about it in English and Hindi. These names run through several of your published stories and have no page yet. Untick a story that doesn't belong, rename if you like, then create the page. Stories keep their topic link; remove a topic any time on the Tags page."
      />
      {msg && (
        <Notice tone={msg.tone}>
          {msg.text}
          {msg.link && <> <a href={msg.link} target="_blank" rel="noreferrer" className="underline">See the page</a></>}
        </Notice>
      )}
      {error && <Notice>{errorMessage(error)}</Notice>}
      {loading && !data && <p className="text-[13px] text-ink-2">Reading your stories…</p>}
      {data && !data.length && <p className="py-6 text-center text-[13px] text-ink-2">No suggestions right now. New ones appear as more stories about the same names are published.</p>}
      <div className="grid gap-4 lg:grid-cols-2" data-testid="topic-suggestions">
        {data?.map((s) => (
          <section key={s.name} className="border border-border bg-paper p-4" data-testid="topic-suggestion">
            <div className="mb-2 flex items-center gap-2">
              <input
                className="min-w-0 flex-1 border border-border bg-white px-2 py-1 font-serif text-[17px] font-semibold"
                value={names[s.name] ?? s.name}
                maxLength={60}
                onChange={(e) => setNames((n) => ({ ...n, [s.name]: e.target.value }))}
                aria-label="Topic name"
              />
              <span className="shrink-0 text-[12px] text-ink-2">{s.stories.length} stories</span>
            </div>
            <ul className="mb-3 space-y-1 text-[13px]">
              {s.stories.map((a) => (
                <li key={a.id} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!off[s.name]?.has(a.id)}
                    onChange={(e) => setOff((o) => { const n = new Set(o[s.name] ?? []); if (e.target.checked) n.delete(a.id); else n.add(a.id); return { ...o, [s.name]: n }; })}
                    aria-label={`Include ${a.headline}`}
                  />
                  <span>
                    <Link href={`/articles/${a.id}`} target="_blank" className="text-navy hover:underline">{a.headline}</Link>
                    <span className="text-ink-2"> · {day(a.publishedAt)}</span>
                  </span>
                </li>
              ))}
            </ul>
            <Button size="sm" onClick={() => void create(s)} disabled={busy !== null || s.stories.every((a) => off[s.name]?.has(a.id))} data-testid="topic-create">
              {busy === s.name ? 'Creating…' : 'Create topic page'}
            </Button>
          </section>
        ))}
      </div>
    </>
  );
}
