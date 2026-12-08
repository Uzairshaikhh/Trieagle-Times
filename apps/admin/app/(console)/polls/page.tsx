'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, LangBadge, Notice, Select } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { DeleteButton } from '@/components/DeleteButton';

interface Poll {
  id: string;
  language: 'en' | 'hi';
  question: string;
  status: 'DRAFT' | 'OPEN' | 'CLOSED';
  articleId: string | null;
  closesAt: string | null;
  createdAt: string;
  _count: { votes: number };
}
interface Results { id: string; total: number; status: string; options: { id: string; label: string; votes: number; percent: number }[] }
interface Story { id: string; headline: string }

/** Reader polls: one question, 2–8 answers, shown under a story or on the homepage. One vote per reader; no personal data is kept. */
export default function PollsPage() {
  const { can } = useAuth();
  const { data, reload } = useApi<Poll[]>('/polls');
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [options, setOptions] = useState(['', '']);
  const { data: stories } = useApi<{ items: Story[] }>(open ? `/articles?status=PUBLISHED&language=${lang}&pageSize=50&sort=published` : null);
  const [results, setResults] = useState<Results | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const manage = can('engagement.manage');

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setMsg(null);
    try {
      await api('/polls', { method: 'POST', body: JSON.stringify({ language: lang, question: f.question, options: options.map((o) => o.trim()).filter(Boolean), articleId: f.articleId || null, closesAt: f.closesAt ? new Date(f.closesAt).toISOString() : null }) });
      setOpen(false);
      setOptions(['', '']);
      setMsg({ tone: 'success', text: 'Poll created as a draft. Press “Open for votes” to show it to readers.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  const setStatus = async (p: Poll, status: 'OPEN' | 'CLOSED') => {
    try {
      await api(`/polls/${p.id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  };

  return (
    <>
      <PageHeader kicker="Readers" title="Polls" description="Ask readers one question. A poll attached to a story appears under it; the newest open poll without a story appears on the homepage. Each reader can vote once; no names or IP addresses are stored." actions={manage && <Button onClick={() => setOpen(true)}>New poll</Button>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <ul className="space-y-3" data-testid="poll-list">
        {data?.map((p) => (
          <li key={p.id} className="border border-border bg-paper p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2">
                  <LangBadge lang={p.language} />
                  <Badge tone={p.status === 'OPEN' ? 'success' : p.status === 'DRAFT' ? 'gold' : 'neutral'}>{p.status === 'OPEN' ? 'Open' : p.status === 'DRAFT' ? 'Draft' : 'Closed'}</Badge>
                  <span className="text-[12px] text-ink-2">{p.articleId ? 'Under a story' : 'Homepage'}</span>
                </p>
                <h2 className="mt-1.5 font-serif text-[17px] font-semibold" lang={p.language}>{p.question}</h2>
                <p className="mt-1 text-[12.5px] text-ink-2">{p._count.votes} vote{p._count.votes === 1 ? '' : 's'} · created {fmtDateTime(p.createdAt)}{p.closesAt ? ` · closes ${fmtDateTime(p.closesAt)}` : ''}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={async () => setResults(await api<Results>(`/polls/${p.id}`))}>Results</Button>
                {manage && (p.status === 'OPEN' ? <Button variant="ghost" size="sm" onClick={() => void setStatus(p, 'CLOSED')}>Close</Button> : <Button size="sm" onClick={() => void setStatus(p, 'OPEN')}>{p.status === 'DRAFT' ? 'Open for votes' : 'Reopen'}</Button>)}
                {manage && <DeleteButton type="poll" id={p.id} name={p.question} warn="Its votes are deleted too." onDeleted={() => void reload()} />}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {data && data.length === 0 && <p className="py-10 text-center text-[14px] text-ink-2">No polls yet.</p>}

      <Drawer open={open} title="New poll" onClose={() => setOpen(false)}>
        <form onSubmit={create} className="space-y-4">
          <Select label="Language" value={lang} onChange={(e) => setLang(e.target.value as 'en' | 'hi')}>
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </Select>
          <Field label="Question" name="question" required minLength={5} maxLength={300} />
          <fieldset className="space-y-2">
            <legend className="mb-1 text-[13px] font-medium">Answers (2–8)</legend>
            {options.map((o, i) => (
              <div key={i} className="flex items-end gap-2">
                <Field label={`Answer ${i + 1}`} name={`o${i}`} value={o} required={i < 2} maxLength={120} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} className="flex-1" />
                {options.length > 2 && <Button type="button" variant="ghost" size="sm" onClick={() => setOptions(options.filter((_, j) => j !== i))}>Remove</Button>}
              </div>
            ))}
            {options.length < 8 && <Button type="button" variant="ghost" size="sm" onClick={() => setOptions([...options, ''])}>+ Add answer</Button>}
          </fieldset>
          <Select label="Show under a story (optional)" name="articleId" defaultValue="">
            <option value="">No story: show on the homepage</option>
            {stories?.items.map((s) => <option key={s.id} value={s.id}>{s.headline}</option>)}
          </Select>
          <Field label="Close automatically (optional)" name="closesAt" type="datetime-local" />
          <Button type="submit">Create poll</Button>
        </form>
      </Drawer>

      <Drawer open={!!results} title="Results" onClose={() => setResults(null)}>
        {results && (
          <div>
            <p className="mb-3 text-[13px] text-ink-2">{results.total} vote{results.total === 1 ? '' : 's'}</p>
            <ul className="space-y-3">
              {results.options.map((o) => (
                <li key={o.id}>
                  <div className="flex justify-between text-[14px]"><span>{o.label}</span><span className="font-semibold tabular-nums">{o.percent}% <span className="font-normal text-ink-2">({o.votes})</span></span></div>
                  <div className="mt-1 h-2 rounded-full bg-neutral-100"><div className="h-2 rounded-full bg-navy-solid" style={{ width: `${o.percent}%` }} /></div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Drawer>
    </>
  );
}
