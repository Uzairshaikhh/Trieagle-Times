'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { LanguageCode } from '@trieagle/shared';

/** Remembers the reader's preferred edition (first-party, non-tracking cookie) and reloads the page. */
export function EditionPicker({ lang, editions, current, label, allLabel }: { lang: LanguageCode; editions: { slug: string; name: string }[]; current?: string | null; label: string; allLabel: string }) {
  const router = useRouter();
  if (!editions.length) return null;
  return (
    <label className="flex items-center gap-1.5">
      <span className="sr-only sm:not-sr-only">{label}:</span>
      <select
        aria-label={label}
        defaultValue={current ?? ''}
        className="max-w-[9rem] bg-transparent font-medium text-ink focus:outline-none"
        onChange={(e) => {
          const v = e.target.value;
          document.cookie = `tt_edition=${encodeURIComponent(v)}; path=/; max-age=${v ? 31536000 : 0}; samesite=lax`;
          router.push(`/${lang}${v ? `?edition=${encodeURIComponent(v)}` : ''}`);
          router.refresh();
        }}
      >
        <option value="">{allLabel}</option>
        {editions.map((e) => (
          <option key={e.slug} value={e.slug}>
            {e.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Scrolling breaking-news ticker. Pauses on hover/focus; static for reduced-motion users. */
export function Ticker({ label, items }: { label: string; items: { href: string; text: string }[] }) {
  if (!items.length) return null;
  const loop = [...items, ...items];
  return (
    <div className="tt-ticker flex items-stretch border-y border-brand-red/30 bg-paper" role="region" aria-label={label}>
      <span className="flex shrink-0 items-center gap-2 bg-brand-red px-3 text-[12px] font-bold uppercase tracking-wider text-white">
        <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-paper" />
        {label}
      </span>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <ul className="tt-ticker-track flex w-max gap-8 py-2 pl-4 text-[14px] font-medium">
          {loop.map((i, n) => (
            <li key={n} aria-hidden={n >= items.length ? true : undefined} className="flex items-center gap-8 whitespace-nowrap">
              <a href={i.href} tabIndex={n >= items.length ? -1 : undefined} className="hover:text-brand-red-fg hover:underline">
                {i.text}
              </a>
              <span aria-hidden className="text-brand-red-fg">•</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Cookie-less page-view beacon (skipped when the browser sends Do Not Track / GPC). */
export function PageView({ lang, articleId, section, edition }: { lang: LanguageCode; articleId?: string; section?: string; edition?: string }) {
  const path = usePathname();
  const sent = useRef<string | null>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.doNotTrack === '1' || nav.globalPrivacyControl) return;
    // Browsers signed in to the newsroom are marked (cookie set by the admin site): staff visits are not reader views.
    if (/(?:^|;\s*)tt_staff=1/.test(document.cookie)) return;
    if (sent.current === path) return;
    sent.current = path;
    const body = JSON.stringify({ path, language: lang, articleId, section, edition, referrer: document.referrer || undefined });
    const blob = new Blob([body], { type: 'application/json' });
    if (!navigator.sendBeacon?.('/api/v1/public/analytics/pv', blob)) void fetch('/api/v1/public/analytics/pv', { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true });
  }, [path, lang, articleId, section, edition]);
  return null;
}

/**
 * Header dropdown behaviour on top of native <details>: one open at a time, close on
 * outside click, Escape (focus returns to the toggle) or navigation. Works without JS too.
 */
export function DropdownManager() {
  useEffect(() => {
    const all = () => [...document.querySelectorAll<HTMLDetailsElement>('details[data-dd]')];
    const onToggle = (e: Event) => {
      const d = e.target as HTMLDetailsElement;
      if (d.matches?.('details[data-dd]') && d.open) for (const o of all()) if (o !== d) o.open = false;
    };
    const onClick = (e: MouseEvent) => {
      for (const d of all()) if (d.open && !d.contains(e.target as Node)) d.open = false;
      const t = e.target as HTMLElement;
      if (t.closest('details[data-dd] a') || t.closest('[data-dd-close]')) for (const d of all()) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      for (const d of all())
        if (d.open) {
          d.open = false;
          d.querySelector('summary')?.focus();
        }
    };
    document.addEventListener('toggle', onToggle, true);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('toggle', onToggle, true);
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  return null;
}

/** Copies the page link (falls back to selecting it when the clipboard is unavailable). */
export function CopyLink({ url, lang }: { url: string; lang: 'en' | 'hi' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      data-testid="copy-link"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          window.prompt(lang === 'hi' ? 'लिंक कॉपी करें' : 'Copy this link', url);
        }
      }}
      className="rounded-full border border-ink/30 px-3.5 py-1.5 text-ink transition-colors hover:border-brand-navy-fg hover:bg-brand-navy hover:text-white"
    >
      {done ? (lang === 'hi' ? 'कॉपी हो गया ✓' : 'Copied ✓') : lang === 'hi' ? 'लिंक कॉपी करें' : 'Copy link'}
    </button>
  );
}

/**
 * Counts an ad as viewed once at least half of it has been on screen for one second, and counts clicks.
 * Only per-booking daily totals are recorded; nothing about the reader.
 */
export function AdTrack({ bookingId, lang, children }: { bookingId: string; lang: LanguageCode; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          timer ??= setTimeout(() => {
            adBeacon(bookingId, 'view', lang);
            io.disconnect();
          }, 1000);
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [bookingId, lang]);
  return (
    <div ref={ref} onClickCapture={(e) => { if ((e.target as HTMLElement).closest('a')) adBeacon(bookingId, 'click', lang); }}>
      {children}
    </div>
  );
}
function adBeacon(bookingId: string, type: 'view' | 'click', language: LanguageCode) {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.doNotTrack === '1' || nav.globalPrivacyControl) return; // same rule as page views
  const body = JSON.stringify({ bookingId, type, language });
  if (navigator.sendBeacon?.('/api/v1/public/analytics/ad', new Blob([body], { type: 'application/json' }))) return;
  void fetch('/api/v1/public/analytics/ad', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => null);
}
