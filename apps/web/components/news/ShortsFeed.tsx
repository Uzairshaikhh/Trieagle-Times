'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cx } from '@trieagle/ui';
import type { VideoCard } from '@/lib/site';
import { countView } from './VideoPlayer';

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? '';

/** Smallest rendition that still looks sharp on a phone screen. */
const srcFor = (v: VideoCard) => {
  const s = [...v.sources].sort((a, b) => Math.min(a.width, a.height) - Math.min(b.width, b.height));
  return (s.find((x) => Math.min(x.width, x.height) >= 700) ?? s[s.length - 1])?.url;
};

const Icon = ({ d, filled }: { d: string; filled?: boolean }) => (
  <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

/**
 * TRIEAGLE SHORTS — a vertical, swipeable feed. One short fills the frame at a time (scroll-snap):
 * swipe or scroll on phones, arrow keys / buttons on desktop. The visible short plays muted by
 * default (browsers only allow muted autoplay); others pause. Landscape clips keep their shape
 * on a blurred backdrop instead of being stretched into the 9:16 frame.
 */
export function ShortsFeed({ initial, lang, pages }: { initial: VideoCard[]; lang: 'en' | 'hi'; pages: number }) {
  const [items, setItems] = useState(initial);
  const [page, setPage] = useState(1);
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Computers get a side-by-side layout (details · player · up next); phones keep the swipe feed.
  // Starts false on server and client alike (no hydration mismatch), then follows the screen width.
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const feed = useRef<HTMLDivElement>(null);
  const videos = useRef(new Map<number, HTMLVideoElement>());
  const hi = lang === 'hi';

  // Which slide is on screen.
  useEffect(() => {
    const root = feed.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting && e.intersectionRatio > 0.6) setActive(Number((e.target as HTMLElement).dataset['index']));
      },
      { root, threshold: [0.6] },
    );
    root.querySelectorAll('[data-index]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items.length, desktop]);

  // Play the active short, pause the rest; keep the link shareable; load more near the end.
  useEffect(() => {
    videos.current.forEach((v, i) => {
      v.muted = muted; // must be set before play(): browsers only autoplay muted video
      // Only a real autoplay block counts as paused; an interrupted play (the clip was still
      // loading) is retried when the video can play (onCanPlay below).
      if (i === active && !paused) void v.play().catch((e: DOMException) => e?.name === 'NotAllowedError' && setPaused(true));
      else v.pause();
    });
    const v = items[active];
    if (v) {
      const url = new URL(location.href);
      url.searchParams.set('start', v.slug);
      history.replaceState(null, '', url);
    }
    if (active >= items.length - 3 && page < pages) {
      const next = page + 1;
      setPage(next);
      void fetch(`/api/v1/public/shorts/${lang}?page=${next}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { items: VideoCard[] } | null) => d && setItems((cur) => [...cur, ...d.items.filter((x) => !cur.some((c) => c.slug === x.slug))]));
    }
  }, [active, paused, items, page, pages, lang, desktop]); // desktop: the player element is new after the layout switch

  useEffect(() => videos.current.forEach((v) => (v.muted = muted)), [muted]);

  const go = useCallback((i: number) => {
    const n = Math.max(0, Math.min(items.length - 1, i));
    if (desktop) setActive(n);
    else feed.current?.querySelector(`[data-index="${n}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setPaused(false);
  }, [items.length, desktop]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'ArrowRight') { e.preventDefault(); go(active + 1); }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'ArrowLeft') { e.preventDefault(); go(active - 1); }
      else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); setPaused((p) => !p); }
      else if (e.key === 'm') setMuted((m) => !m);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [active, go]);

  async function share(v: VideoCard) {
    const url = `${SITE || location.origin}/${lang}/shorts?start=${encodeURIComponent(v.slug)}`;
    try {
      if (navigator.share) await navigator.share({ title: v.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setNote(hi ? 'लिंक कॉपी हो गया' : 'Link copied');
        setTimeout(() => setNote(null), 1800);
      }
    } catch {
      /* the reader closed the share sheet */
    }
  }

  function fullscreen(i: number) {
    const el = document.querySelector<HTMLElement>(`[data-index="${i}"] [data-frame]`);
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el?.requestFullscreen?.();
  }

  const btn = 'flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white';

  if (desktop) {
    const v = items[active];
    if (!v) return null;
    const landscape = (v.width ?? 9) > (v.height ?? 16);
    const pill = 'inline-flex h-10 items-center gap-2 rounded-full border border-border bg-paper px-4 text-[13.5px] font-semibold text-ink transition hover:border-ink-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-navy';
    const arrowBase = 'flex h-12 w-12 items-center justify-center rounded-full shadow-sm transition disabled:opacity-30';
    const arrow = `${arrowBase} border border-border bg-paper text-ink hover:border-ink-2`;
    const arrowNext = `${arrowBase} bg-brand-red text-white hover:bg-[#a30000]`;
    const upNext = items.slice(active + 1, active + 9);
    return (
      <div className="relative mx-auto grid max-w-[1280px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-8 px-6 pb-10 pt-2" data-testid="shorts-desktop" aria-label={hi ? 'शॉर्ट वीडियो' : 'Short videos'}>
        {/* Details */}
        <section className="pt-6" lang={lang}>
          <p className="flex flex-wrap items-center gap-2">
            <span className="kicker rounded-sm bg-brand-red px-2 py-0.5 text-white">{v.isBreaking ? (hi ? 'ब्रेकिंग' : 'Breaking') : 'TRIEAGLE SHORTS'}</span>
            {v.category && <span className="kicker text-brand-red-fg">{v.category.name}</span>}
          </p>
          <h2 className="mt-3 font-serif text-[28px] font-bold leading-tight">{v.title}</h2>
          <p className="mt-2 text-[13.5px] text-ink-2">
            {[v.reporter?.name, v.location, v.views > 0 ? `${v.views.toLocaleString(hi ? 'hi-IN' : 'en-IN')} ${hi ? 'बार देखा गया' : 'views'}` : null].filter(Boolean).join(' · ')}
          </p>
          {v.description && <p className="mt-4 line-clamp-6 whitespace-pre-line text-[15px] leading-relaxed text-ink">{v.description}</p>}
          <div className="mt-6 flex flex-wrap gap-2">
            {v.sources.length > 0 && (
              <>
                <button type="button" className={pill} onClick={() => setMuted((m) => !m)} aria-pressed={!muted} data-testid="shorts-mute">
                  <Icon d={muted ? 'M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6' : 'M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14'} />
                  {muted ? (hi ? 'आवाज़ चालू करें' : 'Unmute') : hi ? 'आवाज़ बंद करें' : 'Mute'}
                </button>
                <button type="button" className={pill} onClick={() => setPaused((p) => !p)}>
                  <Icon d={paused ? 'M8 5v14l11-7z' : 'M7 5h3v14H7zM14 5h3v14h-3z'} filled />
                  {paused ? (hi ? 'चलाएँ' : 'Play') : hi ? 'रोकें' : 'Pause'}
                </button>
                <button type="button" className={pill} onClick={() => fullscreen(active)}>
                  <Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                  {hi ? 'पूर्ण स्क्रीन' : 'Full screen'}
                </button>
              </>
            )}
            <button type="button" className={pill} onClick={() => void share(v)}>
              <Icon d="M4 12v7a1 1 0 001 1h14a1 1 0 001-1v-7M16 6l-4-4-4 4M12 2v13" />
              {hi ? 'शेयर' : 'Share'}
            </button>
            <Link href={v.path} className={pill}>
              <Icon d="M14 3h7v7M21 3l-9 9M10 5H5a1 1 0 00-1 1v13a1 1 0 001 1h13a1 1 0 001-1v-5" />
              {hi ? 'वीडियो पेज' : 'Video page'}
            </Link>
          </div>
          <p className="mt-6 text-[12.5px] text-ink-2">{hi ? '← → या ↑ ↓ से अगला/पिछला · M से आवाज़' : '← → or ↑ ↓ for next / previous · M to unmute'}</p>
        </section>

        {/* Player with arrows beside it */}
        <div className="flex items-center gap-4">
          <div data-index={active} className="relative">
            <div data-frame className="relative h-[min(calc(100dvh-230px),760px)] min-h-[480px] overflow-hidden rounded-2xl bg-shade shadow-[0_18px_50px_rgba(1,28,52,0.25)]" style={{ aspectRatio: '9/16' }}>
              {landscape && v.thumbnail && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={v.thumbnail} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-2xl" />
              )}
              {v.sources.length ? (
                <video
                  key={v.slug}
                  ref={(el) => {
                    videos.current.clear();
                    if (el) videos.current.set(active, el);
                  }}
                  src={srcFor(v)}
                  poster={v.thumbnail ?? undefined}
                  muted={muted}
                  loop
                  playsInline
                  controlsList="nodownload"
                  autoPlay
                  preload="auto"
                  onPlay={() => countView(v.id)}
                  onCanPlay={(e) => {
                    const el = e.currentTarget;
                    el.muted = muted;
                    if (!paused && el.paused) void el.play().catch(() => undefined);
                  }}
                  onClick={() => setPaused((p) => !p)}
                  className="relative h-full w-full cursor-pointer object-contain"
                  aria-label={v.title}
                />
              ) : v.embedUrl ? (
                <iframe key={v.slug} src={v.embedUrl} title={v.title} className="relative h-full w-full" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                v.thumbnail && <img src={v.thumbnail} alt="" className="relative h-full w-full object-contain" />
              )}
              {paused && v.sources.length > 0 && (
                <button type="button" onClick={() => setPaused(false)} aria-label={hi ? 'चलाएँ' : 'Play'} className="absolute inset-0 m-auto flex h-20 w-20 items-center justify-center rounded-full bg-black/50 text-white">
                  <Icon d="M8 5v14l11-7z" filled />
                </button>
              )}
            </div>
            <p className="mt-2 text-center text-[12.5px] tabular-nums text-ink-2">{active + 1} / {items.length}{page < pages ? '+' : ''}</p>
          </div>
          <div className="flex flex-col gap-3">
            <button type="button" onClick={() => go(active - 1)} disabled={active === 0} aria-label={hi ? 'पिछला शॉर्ट' : 'Previous short'} className={arrow} data-testid="shorts-prev">
              <Icon d="M6 15l6-6 6 6" />
            </button>
            <button type="button" onClick={() => go(active + 1)} disabled={active >= items.length - 1} aria-label={hi ? 'अगला शॉर्ट' : 'Next short'} className={arrowNext} data-testid="shorts-next">
              <Icon d="M6 9l6 6 6-6" />
            </button>
          </div>
        </div>

        {/* Up next */}
        <aside className="pt-6" aria-label={hi ? 'आगे देखें' : 'Up next'}>
          <h3 className="kicker mb-3 border-b-2 border-ink pb-1.5 text-ink">{hi ? 'आगे देखें' : 'Up next'}</h3>
          {upNext.length ? (
            <ul className="space-y-3">
              {upNext.map((x, k) => (
                <li key={x.slug}>
                  <button type="button" onClick={() => go(active + 1 + k)} className="group flex w-full gap-3 text-left">
                    <span className="relative block h-[96px] w-[54px] shrink-0 overflow-hidden rounded-md bg-shade">
                      {x.thumbnail && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={x.thumbnail} srcSet={x.thumbnailSrcset ?? undefined} sizes="54px" alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition group-hover:scale-105" />
                      )}
                    </span>
                    <span className="min-w-0">
                      {x.category && <span className="kicker block text-[10.5px] text-brand-red-fg">{x.category.name}</span>}
                      <span className="mt-0.5 line-clamp-3 font-serif text-[15px] font-semibold leading-snug group-hover:underline">{x.title}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13.5px] text-ink-2">{hi ? 'आपने सभी शॉर्ट देख लिए हैं।' : 'You have seen all the shorts.'}</p>
          )}
        </aside>
        {note && <p role="status" className="absolute left-1/2 top-2 -translate-x-1/2 rounded-full bg-paper px-4 py-1.5 text-[13px] font-semibold text-ink shadow">{note}</p>}
        <p className="sr-only" aria-live="polite">{v.title}</p>
      </div>
    );
  }

  return (
    <div className="relative">
      <div ref={feed} className="tt-shorts h-[calc(100dvh-110px)] min-h-[540px] snap-y snap-mandatory overflow-y-auto overscroll-contain bg-[#05080d] [scrollbar-width:none] md:h-[calc(100dvh-220px)]" data-testid="shorts-feed" aria-label={hi ? 'शॉर्ट वीडियो' : 'Short videos'}>
        {items.map((v, i) => {
          const landscape = (v.width ?? 9) > (v.height ?? 16);
          const near = Math.abs(i - active) <= 1;
          return (
            <section key={v.slug} data-index={i} aria-label={v.title} className="relative flex h-full snap-start snap-always items-center justify-center py-3">
              <div data-frame className="relative h-full max-h-full overflow-hidden rounded-xl bg-black shadow-[0_20px_60px_rgba(0,0,0,0.6)]" style={{ aspectRatio: '9/16' }}>
                {landscape && v.thumbnail && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={v.thumbnail} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-2xl" />
                )}
                {v.sources.length ? (
                  near ? (
                    <video
                      ref={(el) => {
                        if (el) videos.current.set(i, el);
                        else videos.current.delete(i);
                      }}
                      src={srcFor(v)}
                      poster={v.thumbnail ?? undefined}
                      muted={muted}
                      loop
                      playsInline
                      controlsList="nodownload"
                      preload={i === active ? 'auto' : 'metadata'}
                      onPlay={() => countView(v.id)}
                      onClick={() => setPaused((p) => !p)}
                      className="relative h-full w-full cursor-pointer object-contain"
                      aria-label={v.title}
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    v.thumbnail && <img src={v.thumbnail} alt="" className="relative h-full w-full object-contain" />
                  )
                ) : v.embedUrl && i === active ? (
                  <iframe src={v.embedUrl} title={v.title} className="relative h-full w-full" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  v.thumbnail && <img src={v.thumbnail} alt="" className="relative h-full w-full object-contain" />
                )}
                {i === active && paused && v.sources.length > 0 && (
                  <button type="button" onClick={() => setPaused(false)} aria-label={hi ? 'चलाएँ' : 'Play'} className="absolute inset-0 m-auto flex h-20 w-20 items-center justify-center rounded-full bg-black/50 text-white">
                    <Icon d="M8 5v14l11-7z" filled />
                  </button>
                )}
                {/* Caption */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-4 pr-20 pt-20 text-white" lang={lang}>
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="kicker rounded-sm bg-brand-red px-2 py-0.5 text-white">{v.isBreaking ? (hi ? 'ब्रेकिंग' : 'Breaking') : 'TRIEAGLE SHORTS'}</span>
                    {v.category && <span className="kicker text-white/80">{v.category.name}</span>}
                  </p>
                  <h2 className="mt-2 font-serif text-[19px] font-bold leading-snug">{v.title}</h2>
                  <p className="mt-1 text-[12.5px] text-white/75">
                    {[v.reporter?.name, v.location, v.views > 0 ? `${v.views.toLocaleString(hi ? 'hi-IN' : 'en-IN')} ${hi ? 'बार देखा गया' : 'views'}` : null].filter(Boolean).join(' · ')}
                  </p>
                </div>
                {/* Actions */}
                <div className="absolute bottom-24 right-3 flex flex-col gap-3">
                  {v.sources.length > 0 && (
                    <>
                      <button type="button" className={btn} onClick={() => setMuted((m) => !m)} aria-label={muted ? (hi ? 'आवाज़ चालू करें' : 'Unmute') : hi ? 'आवाज़ बंद करें' : 'Mute'} aria-pressed={!muted} data-testid="shorts-mute">
                        <Icon d={muted ? 'M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6' : 'M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14'} />
                      </button>
                      <button type="button" className={btn} onClick={() => setPaused((p) => !p)} aria-label={paused ? (hi ? 'चलाएँ' : 'Play') : hi ? 'रोकें' : 'Pause'}>
                        <Icon d={paused ? 'M8 5v14l11-7z' : 'M7 5h3v14H7zM14 5h3v14h-3z'} filled />
                      </button>
                      <button type="button" className={btn} onClick={() => fullscreen(i)} aria-label={hi ? 'पूर्ण स्क्रीन' : 'Full screen'}>
                        <Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                      </button>
                    </>
                  )}
                  <button type="button" className={btn} onClick={() => void share(v)} aria-label={hi ? 'शेयर करें' : 'Share'}>
                    <Icon d="M4 12v7a1 1 0 001 1h14a1 1 0 001-1v-7M16 6l-4-4-4 4M12 2v13" />
                  </button>
                  <Link href={v.path} className={btn} aria-label={hi ? 'वीडियो पेज खोलें' : 'Open the video page'}>
                    <Icon d="M14 3h7v7M21 3l-9 9M10 5H5a1 1 0 00-1 1v13a1 1 0 001 1h13a1 1 0 001-1v-5" />
                  </Link>
                </div>
              </div>
            </section>
          );
        })}
      </div>
      {/* Desktop up/down */}
      <div className="absolute right-6 top-1/2 hidden -translate-y-1/2 flex-col gap-3 md:flex">
        <button type="button" onClick={() => go(active - 1)} disabled={active === 0} aria-label={hi ? 'पिछला शॉर्ट' : 'Previous short'} className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-navy text-white shadow-lg disabled:opacity-30" data-testid="shorts-prev">
          <Icon d="M6 15l6-6 6 6" />
        </button>
        <button type="button" onClick={() => go(active + 1)} disabled={active >= items.length - 1} aria-label={hi ? 'अगला शॉर्ट' : 'Next short'} className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-red text-white shadow-lg disabled:opacity-30" data-testid="shorts-next">
          <Icon d="M6 9l6 6 6-6" />
        </button>
      </div>
      {note && <p role="status" className="absolute left-1/2 top-4 -translate-x-1/2 rounded-full bg-paper px-4 py-1.5 text-[13px] font-semibold text-ink shadow">{note}</p>}
      <p className={cx('sr-only')} aria-live="polite">{items[active]?.title}</p>
    </div>
  );
}
