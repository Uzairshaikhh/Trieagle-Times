'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { cx } from '@trieagle/ui';

interface Poll { id: string; question: string; status: 'OPEN' | 'CLOSED'; total: number; voted: string | null; options: { id: string; label: string; votes: number; percent: number }[] }

/**
 * Reader poll. Loaded in the browser so the "you voted" state belongs to this reader. One vote per
 * reader (a keyed hash on the server; no IP address or name is stored). Results appear after voting
 * or when the poll is closed.
 */
export function PollWidget({ lang, articleId }: { lang: 'en' | 'hi'; articleId?: string }) {
  const hi = lang === 'hi';
  const [poll, setPoll] = useState<Poll | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch(`/api/v1/public/poll/${lang}${articleId ? `?article=${articleId}` : ''}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => setPoll(p && p.id ? p : null))
      .catch(() => null);
  }, [lang, articleId]);
  if (!poll) return null;
  const showResults = !!poll.voted || poll.status === 'CLOSED';
  async function vote(optionId: string) {
    setBusy(true);
    setErr(null);
    const r = await fetch(`/api/v1/public/poll/${poll!.id}/vote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ optionId }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (r?.ok) setPoll(j);
    else setErr(j?.message ?? (hi ? 'वोट दर्ज नहीं हो सका।' : 'Your vote could not be recorded.'));
    setBusy(false);
  }
  return (
    <section aria-labelledby={`poll-${poll.id}`} className="tt-panel border-t-4 border-brand-red p-5" data-testid="poll">
      <p className="kicker text-brand-red-fg">{hi ? 'पाठक सर्वे' : 'Readers’ poll'}</p>
      <h2 id={`poll-${poll.id}`} className="mt-1 font-serif text-[19px] font-bold leading-snug" lang={lang}>{poll.question}</h2>
      {showResults ? (
        <ul className="mt-4 space-y-3" aria-live="polite">
          {poll.options.map((o) => (
            <li key={o.id}>
              <div className="flex justify-between gap-3 text-[14.5px]">
                <span className={cx(poll.voted === o.id && 'font-bold')}>{o.label}{poll.voted === o.id && <span className="ml-1.5 text-[12px] font-semibold text-brand-red-fg">✓ {hi ? 'आपका वोट' : 'your vote'}</span>}</span>
                <span className="font-semibold tabular-nums">{o.percent}%</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-highlight"><div className={cx('h-2 rounded-full', poll.voted === o.id ? 'bg-brand-red' : 'bg-brand-navy')} style={{ width: `${o.percent}%` }} /></div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-4 grid gap-2">
          {poll.options.map((o) => (
            <button key={o.id} type="button" disabled={busy} onClick={() => void vote(o.id)} className="rounded-md border border-border bg-paper px-4 py-2.5 text-left text-[15px] font-medium transition-colors hover:border-brand-navy-fg hover:bg-info-tint disabled:opacity-60">
              {o.label}
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-[12.5px] text-ink-2">
        {poll.total} {hi ? 'वोट' : poll.total === 1 ? 'vote' : 'votes'}
        {poll.status === 'CLOSED' && <> · {hi ? 'सर्वे बंद' : 'Poll closed'}</>}
      </p>
      {err && <p role="alert" className="mt-2 text-[13px] text-danger">{err}</p>}
    </section>
  );
}

interface ReaderComment { id: string; name: string; body: string; createdAt: string }

/** Approved reader comments and the form to add one. Every comment is checked by the newsroom before it appears. */
export function Comments({ lang, slug, initial }: { lang: 'en' | 'hi'; slug: string; initial: ReaderComment[] }) {
  const hi = lang === 'hi';
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    setErr(null);
    const r = await fetch(`/api/v1/public/comments/${lang}/${encodeURIComponent(slug)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: f.name, body: f.body, website: f.website }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (r?.ok) {
      setSent(true);
      form.reset();
    } else setErr(r?.status === 429 ? (hi ? 'बहुत अधिक टिप्पणियाँ। कृपया बाद में प्रयास करें।' : 'Too many comments from you. Please try again later.') : Array.isArray(j?.message) ? j.message.join(' ') : (j?.message ?? (hi ? 'कुछ गलत हो गया।' : 'Something went wrong.')));
    setBusy(false);
  }
  const fmt = (iso: string) => new Intl.DateTimeFormat(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
  return (
    <section aria-labelledby="comments" className="mt-10" data-testid="comments">
      <h2 id="comments" className="flex items-center gap-2 border-b-2 border-brand-navy-fg pb-2 font-serif text-[20px] font-bold">
        <span aria-hidden className="h-4 w-1.5 bg-brand-red" />
        {hi ? 'पाठकों की टिप्पणियाँ' : 'Readers’ comments'} {initial.length > 0 && <span className="text-[15px] font-normal text-ink-2">({initial.length})</span>}
      </h2>
      {initial.length > 0 ? (
        <ul className="divide-y divide-border">
          {initial.map((c) => (
            <li key={c.id} className="py-4">
              <p className="text-[13px]"><strong className="text-ink">{c.name}</strong> <time className="ml-2 text-ink-2" dateTime={c.createdAt}>{fmt(c.createdAt)}</time></p>
              <p className="mt-1 whitespace-pre-line text-[15.5px] leading-relaxed">{c.body}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-4 text-[14.5px] text-ink-2">{hi ? 'अभी कोई टिप्पणी नहीं। पहली टिप्पणी आप करें।' : 'No comments yet. Be the first.'}</p>
      )}
      {sent ? (
        <p role="status" className="mt-2 border-l-[3px] border-success bg-warm px-4 py-3 text-[15px]">{hi ? 'धन्यवाद! आपकी टिप्पणी जाँच के बाद दिखाई देगी।' : 'Thank you. Your comment will appear after it is checked by our team.'}</p>
      ) : (
        <form onSubmit={submit} className="mt-2 space-y-3 rounded-lg bg-warm p-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="c-name" className="text-[13px] font-medium">{hi ? 'आपका नाम' : 'Your name'}</label>
            <input id="c-name" name="name" required minLength={2} maxLength={60} autoComplete="name" className="rounded-sm border border-border bg-paper px-3 py-2 text-[15px] focus:border-navy focus:outline-none sm:max-w-xs" />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="c-body" className="text-[13px] font-medium">{hi ? 'आपकी टिप्पणी' : 'Your comment'}</label>
            <textarea id="c-body" name="body" required minLength={3} maxLength={2000} rows={4} className="rounded-sm border border-border bg-paper px-3 py-2 text-[15px] focus:border-navy focus:outline-none" />
          </div>
          <div aria-hidden="true" className="absolute -left-[10000px]"><input name="website" tabIndex={-1} autoComplete="off" /></div>
          <p className="text-[12.5px] text-ink-2">{hi ? 'सभी टिप्पणियाँ प्रकाशन से पहले जाँची जाती हैं। ईमेल की आवश्यकता नहीं है।' : 'Comments are checked before they appear. No email needed; please be civil.'}</p>
          {err && <p role="alert" className="text-[13.5px] text-danger">{err}</p>}
          <button type="submit" disabled={busy} className="rounded-full bg-brand-navy px-5 py-2 text-[14px] font-semibold text-white disabled:opacity-60">{busy ? (hi ? 'भेजा जा रहा है…' : 'Sending…') : hi ? 'टिप्पणी भेजें' : 'Post comment'}</button>
        </form>
      )}
    </section>
  );
}

/** Podcast audio with a play counted once per page view (no reader tracking). */
export function PodcastPlayer({ id, src, title }: { id: string; src: string; title: string }) {
  const counted = useRef(false);
  return (
    <audio
      controls
      preload="metadata"
      src={src}
      aria-label={title}
      className="w-full"
      data-testid="podcast-audio"
      onPlay={() => {
        if (counted.current) return;
        counted.current = true;
        void fetch(`/api/v1/public/podcast-play/${id}`, { method: 'POST' }).catch(() => null);
      }}
    />
  );
}
