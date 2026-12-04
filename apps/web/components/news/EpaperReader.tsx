'use client';

import { ThemeToggle } from '@trieagle/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EpaperIssue } from '@/lib/site';

const ZOOMS = [1, 1.5, 2, 3] as const;

/**
 * Page-by-page e-paper reader: fit-to-width page, zoom (buttons, +/- keys, double-click),
 * full screen, thumbnails, keyboard/swipe navigation, deep links (#page=N), share, PDF download.
 */
export function EpaperReader({ issue, lang, title }: { issue: EpaperIssue; lang: 'en' | 'hi'; title: string }) {
  const hi = lang === 'hi';
  const n = issue.pages.length;
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(0);
  const [full, setFull] = useState(false);
  const [note, setNote] = useState('');
  const [textMode, setTextMode] = useState(false);
  const [texts, setTexts] = useState<{ pageNumber: number; text: string }[] | null>(null);
  useEffect(() => {
    if (!textMode || texts) return;
    fetch(`/api/v1/public/epaper-text/${issue.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { pages: { pageNumber: number; text: string }[] } | null) => setTexts(d?.pages ?? []))
      .catch(() => setTexts([]));
  }, [textMode, texts, issue.id]);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);

  useEffect(() => {
    const fromHash = () => {
      const m = /page=(\d+)/.exec(window.location.hash);
      if (m) setPage(Math.min(n, Math.max(1, Number(m[1]))));
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, [n]);

  const go = useCallback((p: number) => {
    const next = Math.min(n, Math.max(1, p));
    setPage(next);
    setZoom(0);
    history.replaceState(null, '', `#page=${next}`);
    stage.current?.scrollTo({ top: 0, left: 0 });
  }, [n]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,select,textarea')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') go(page + 1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(page - 1);
      else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(ZOOMS.length - 1, z + 1));
      else if (e.key === '-') setZoom((z) => Math.max(0, z - 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, page]);

  useEffect(() => {
    const onFs = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      /* not supported (e.g. iPhone Safari): the reader still works inline */
    }
  };

  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}#page=${page}`;
    try {
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        setNote(hi ? 'लिंक कॉपी हो गया' : 'Link copied');
        setTimeout(() => setNote(''), 2500);
      }
    } catch {
      /* user cancelled */
    }
  };

  const cur = issue.pages[page - 1]!;
  const z = ZOOMS[zoom]!;
  const btn = 'inline-flex h-10 min-w-10 items-center justify-center border border-white/25 px-3 text-[14px] font-semibold hover:bg-white/10 disabled:opacity-40';

  return (
    <div ref={root} className={full ? 'flex h-screen flex-col bg-[#1d1f24] text-white' : 'flex flex-col bg-[#1d1f24] text-white'} data-testid="epaper-reader">
      <div role="toolbar" aria-label={hi ? 'ई-पेपर नियंत्रण' : 'E-paper controls'} className="flex flex-wrap items-center gap-2 border-b border-white/15 px-3 py-2">
        <div className="flex shrink-0 items-center gap-2">
        <button className={btn} onClick={() => go(page - 1)} disabled={page <= 1} aria-label={hi ? 'पिछला पृष्ठ' : 'Previous page'}>‹</button>
        <label className="flex items-center gap-2 text-[14px]">
          <span className="sr-only">{hi ? 'पृष्ठ' : 'Page'}</span>
          <select value={page} onChange={(e) => go(Number(e.target.value))} className="h-10 border border-white/25 bg-[#1d1f24] px-2" data-testid="epaper-page-select">
            {issue.pages.map((p) => <option key={p.pageNumber} value={p.pageNumber}>{hi ? `पृष्ठ ${p.pageNumber}` : `Page ${p.pageNumber}`}</option>)}
          </select>
          <span className="text-white/70">/ {n}</span>
        </label>
        <button className={btn} onClick={() => go(page + 1)} disabled={page >= n} aria-label={hi ? 'अगला पृष्ठ' : 'Next page'}>›</button>
        </div>
        <span className="mx-1 hidden h-6 w-px bg-white/20 sm:block" />
        <div className="flex shrink-0 items-center gap-1">
        <button className={btn} onClick={() => setZoom((v) => Math.max(0, v - 1))} disabled={zoom === 0} aria-label={hi ? 'छोटा करें' : 'Zoom out'}>−</button>
        <span className="w-12 text-center text-[13px] tabular-nums" aria-live="polite" data-testid="epaper-zoom">{Math.round(z * 100)}%</span>
        <button className={btn} onClick={() => setZoom((v) => Math.min(ZOOMS.length - 1, v + 1))} disabled={zoom === ZOOMS.length - 1} aria-label={hi ? 'बड़ा करें' : 'Zoom in'}>+</button>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
          <button className={btn} onClick={toggleFull} aria-pressed={full}>{full ? (hi ? 'पूर्ण स्क्रीन बंद' : 'Exit full screen') : (hi ? 'पूर्ण स्क्रीन' : 'Full screen')}</button>
          <button className={btn} onClick={() => setTextMode((v) => !v)} aria-pressed={textMode} data-testid="epaper-text-toggle">{textMode ? (hi ? 'पृष्ठ देखें' : 'Page view') : hi ? 'टेक्स्ट संस्करण' : 'Text version'}</button>
          <button className={btn} onClick={share}>{hi ? 'शेयर' : 'Share'}</button>
          {issue.pdf && <a className={btn} href={issue.pdf} download data-testid="epaper-pdf">{hi ? 'PDF डाउनलोड' : 'Download PDF'}</a>}
          {/* Reading theme for the controls and text version only; page images and the PDF never change. */}
          <ThemeToggle tone="onDark" lang={hi ? 'hi' : 'en'} className="self-center" />
        </div>
        {note && <span role="status" className="w-full text-[13px] text-white/80">{note}</span>}
      </div>

      <div className={full ? 'flex min-h-0 flex-1 flex-col lg:flex-row' : 'flex flex-col lg:flex-row'}>
        <nav aria-label={hi ? 'पृष्ठ सूची' : 'Pages'} className="order-2 flex gap-2 overflow-x-auto border-t border-white/15 p-2 lg:order-1 lg:max-h-[86vh] lg:w-[132px] lg:flex-col lg:overflow-y-auto lg:border-r lg:border-t-0">
          {issue.pages.map((p) => (
            <button key={p.pageNumber} onClick={() => go(p.pageNumber)} aria-current={p.pageNumber === page ? 'page' : undefined} aria-label={hi ? `पृष्ठ ${p.pageNumber}` : `Page ${p.pageNumber}`} className={`shrink-0 border-2 p-0.5 ${p.pageNumber === page ? 'border-warning' : 'border-transparent hover:border-white/40'}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.thumb} alt="" loading="lazy" className="w-[72px] bg-white lg:w-[108px]" />
              <span className="block text-center text-[11px] text-white/80">{p.pageNumber}</span>
            </button>
          ))}
        </nav>
        <div
          ref={stage}
          className={`order-1 overflow-auto bg-[#2a2d33] lg:order-2 lg:flex-1 ${full ? 'min-h-0 flex-1' : 'max-h-[86vh]'}`}
          onTouchStart={(e) => { touch.current = zoom === 0 ? e.touches[0]!.clientX : null; }}
          onTouchEnd={(e) => {
            if (touch.current == null) return;
            const dx = e.changedTouches[0]!.clientX - touch.current;
            if (Math.abs(dx) > 60) go(dx < 0 ? page + 1 : page - 1);
            touch.current = null;
          }}
        >
          {textMode ? (
            <article lang={lang} className="mx-auto max-w-[720px] bg-paper p-6 text-ink" data-testid="epaper-text">
              <p className="mb-4 text-[13px] text-ink-2">{hi ? 'यह पृष्ठ का पाठ-संस्करण है (स्क्रीन रीडर और छोटे स्क्रीन के लिए)। मूल पृष्ठ छवि अपरिवर्तित है।' : 'Text version of this page, for screen readers and small screens. The original page image is unchanged.'}</p>
              {texts === null ? (
                <p>{hi ? 'लोड हो रहा है…' : 'Loading…'}</p>
              ) : (
                (texts.find((t) => t.pageNumber === page)?.text ?? '').split(/\n\n+/).filter(Boolean).map((para, i) =>
                  para.startsWith('## ') ? (
                    <h2 key={i} className="mb-2 mt-5 font-serif text-[22px] font-bold leading-tight">{para.slice(3)}</h2>
                  ) : (
                    <p key={i} className="mb-3 font-serif text-[17px] leading-relaxed">{para}</p>
                  ),
                )
              )}
            </article>
          ) : (
          <div className="mx-auto p-3" style={{ width: zoom === 0 ? 'min(100%, 980px)' : `${z * 980}px` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={cur.pageNumber}
              src={cur.image}
              width={cur.width ?? undefined}
              height={cur.height ?? undefined}
              alt={hi ? `${title} — पृष्ठ ${cur.pageNumber}` : `${title} — page ${cur.pageNumber}`}
              onDoubleClick={() => setZoom((v) => (v === 0 ? 1 : 0))}
              className="block h-auto w-full bg-white shadow-lg"
              data-testid="epaper-page-image"
            />
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
