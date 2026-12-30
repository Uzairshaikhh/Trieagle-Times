'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { cx } from '@trieagle/ui';
import { Watermark } from '@/components/news/Watermark';

export interface LiveUpdate {
  id: string;
  headline: string | null;
  body: string;
  image: string | null;
  video: { path: string; title: string } | null;
  isPinned: boolean;
  isKeyEvent: boolean;
  at: string;
  edited: boolean;
}

const time = (iso: string, lang: 'en' | 'hi') => new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso));

/**
 * Live updates, newest first. While the blog is live the page asks for new updates every 20 seconds
 * (only what changed); new ones wait behind a "Show N new updates" button so the page never jumps.
 */
export function LiveFeed({ lang, slug, initial, live, serverTime }: { lang: 'en' | 'hi'; slug: string; initial: LiveUpdate[]; live: boolean; serverTime: string }) {
  const [items, setItems] = useState(initial);
  const [pending, setPending] = useState<LiveUpdate[]>([]);
  const since = useRef(serverTime);
  const hi = lang === 'hi';

  useEffect(() => {
    if (!live) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      const r = await fetch(`/api/v1/public/live/${lang}/${encodeURIComponent(slug)}?since=${encodeURIComponent(since.current)}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!r) return;
      since.current = r.serverTime;
      const fresh = r.updates as LiveUpdate[];
      if (!fresh.length) return;
      setItems((cur) => cur.map((c) => fresh.find((f) => f.id === c.id) ?? c)); // edits apply in place
      setPending((p) => [...fresh.filter((f) => !items.some((c) => c.id === f.id) && !p.some((x) => x.id === f.id)), ...p]);
    }, 20000);
    return () => clearInterval(t);
  }, [live, lang, slug, items]);

  const pinned = items.filter((u) => u.isPinned);
  const keyEvents = items.filter((u) => u.isKeyEvent);
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div>
        {pending.length > 0 && (
          <button type="button" onClick={() => { setItems((c) => [...pending, ...c]); setPending([]); }} className="sticky top-16 z-10 mb-4 w-full rounded-full bg-brand-red py-2 text-[14px] font-semibold text-white shadow-lg" data-testid="live-new">
            {hi ? `${pending.length} नए अपडेट दिखाएँ` : `Show ${pending.length} new update${pending.length === 1 ? '' : 's'}`}
          </button>
        )}
        {pinned.map((u) => (
          <article key={`pin-${u.id}`} className="mb-6 border-2 border-brand-navy-fg bg-info-tint p-4">
            <p className="kicker text-brand-navy-fg">📌 {hi ? 'पिन किया गया' : 'Pinned'}</p>
            {u.headline && <h2 className="mt-1 font-serif text-[20px] font-bold">{u.headline}</h2>}
            <p className="mt-1 whitespace-pre-line text-[16px] leading-relaxed">{u.body}</p>
          </article>
        ))}
        <ol className="relative border-l-2 border-border pl-6" data-testid="live-updates">
          {items.map((u) => (
            <li key={u.id} id={`u-${u.id}`} className="relative mb-8">
              <span aria-hidden className={cx('absolute -left-[33px] top-1 h-4 w-4 rounded-full border-2 border-white', u.isKeyEvent ? 'bg-brand-red' : 'bg-brand-navy')} />
              <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-brand-red-fg">
                <time dateTime={u.at}>{time(u.at, lang)}</time>
                {u.isKeyEvent && <span className="kicker rounded-sm bg-brand-red px-1.5 py-0.5 text-white">{hi ? 'अहम' : 'Key event'}</span>}
                {u.edited && <span className="font-normal text-ink-2">{hi ? '(संपादित)' : '(updated)'}</span>}
              </p>
              {u.headline && <h2 className="mt-1 font-serif text-[21px] font-bold leading-snug">{u.headline}</h2>}
              <p className="mt-1.5 whitespace-pre-line font-serif text-[17px] leading-relaxed">{u.body}</p>
              {u.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <span className="tt-wm-box mt-3 block max-w-2xl"><img src={u.image} alt="" loading="lazy" className="block w-full" /><Watermark /></span>
              )}
              {u.video && <Link href={u.video.path} className="mt-3 inline-flex items-center gap-2 rounded-full bg-brand-navy px-4 py-1.5 text-[13px] font-semibold text-white">▶ {u.video.title}</Link>}
            </li>
          ))}
        </ol>
        {items.length === 0 && <p className="text-ink-2">{hi ? 'जल्द ही अपडेट आएँगे।' : 'Updates will appear here shortly.'}</p>}
      </div>
      {keyEvents.length > 0 && (
        <aside className="hidden lg:block">
          <div className="sticky top-16 border-t-4 border-brand-red bg-warm p-4">
            <h2 className="mb-3 font-serif text-[17px] font-bold">{hi ? 'अहम घटनाएँ' : 'Key events'}</h2>
            <ol className="space-y-2.5 text-[14px]">
              {keyEvents.map((u) => (
                <li key={u.id}>
                  <a href={`#u-${u.id}`} className="hover:text-brand-red-fg">
                    <span className="block text-[12px] font-semibold text-brand-red-fg">{time(u.at, lang)}</span>
                    {u.headline ?? u.body.slice(0, 90)}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      )}
    </div>
  );
}
