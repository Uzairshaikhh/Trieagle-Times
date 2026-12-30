'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageCode } from '@trieagle/shared';
import type { Img } from '@/lib/site';
import { phoneSizes } from '@/lib/image-sizes';
import { Watermark } from '@/components/news/Watermark';

/**
 * "More photos" after a story: a row that scrolls sideways (swipe on phones, arrows on computers);
 * a photo opens full size with its caption, and the reader can move between photos. Photos keep
 * their proportions (never stretched).
 */
export function PhotoStrip({ photos, lang }: { photos: { image: Img; caption: string | null }[]; lang: LanguageCode }) {
  const row = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const hi = lang === 'hi';
  const scroll = (dir: 1 | -1) => row.current?.scrollBy({ left: dir * Math.max(240, (row.current?.clientWidth ?? 600) * 0.8), behavior: 'smooth' });
  const close = useCallback(() => setOpen(null), []);
  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') setOpen((i) => (i === null ? i : (i + 1) % photos.length));
      if (e.key === 'ArrowLeft') setOpen((i) => (i === null ? i : (i - 1 + photos.length) % photos.length));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, photos.length, close]);
  if (!photos.length) return null;
  const cur = open === null ? null : photos[open]!;
  return (
    <section aria-label={hi ? 'और तस्वीरें' : 'More photos'} className="mt-10" data-testid="photo-strip">
      <div className="mb-3 flex items-center justify-between border-b-2 border-brand-navy-fg pb-2">
        <h2 className="flex items-center gap-2 font-serif text-[19px] font-bold">
          <span aria-hidden className="h-4 w-1.5 bg-brand-red" />
          {hi ? 'और तस्वीरें' : 'More photos'} <span className="text-[14px] font-normal text-ink-2">({photos.length})</span>
        </h2>
        {photos.length > 2 && (
          <div className="hidden gap-1 sm:flex">
            <button type="button" aria-label={hi ? 'पिछली तस्वीरें' : 'Previous photos'} onClick={() => scroll(-1)} className="h-8 w-8 border border-border hover:border-ink-2">‹</button>
            <button type="button" aria-label={hi ? 'अगली तस्वीरें' : 'Next photos'} onClick={() => scroll(1)} className="h-8 w-8 border border-border hover:border-ink-2">›</button>
          </div>
        )}
      </div>
      <div ref={row} className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scrollbar-width:thin]">
        {photos.map((p, i) => (
          <figure key={i} className="w-[78%] shrink-0 snap-start sm:w-[46%] lg:w-[38%]">
            <button type="button" onClick={() => setOpen(i)} className="tt-wm-box block w-full overflow-hidden bg-neutral-50" style={{ aspectRatio: '4/3' }} aria-label={`${hi ? 'बड़ा देखें' : 'View larger'}: ${p.image.alt || p.caption || ''}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.image.thumb ?? p.image.url} srcSet={p.image.srcset ?? undefined} sizes={phoneSizes('(min-width:1024px) 300px, 78vw')} alt={p.image.alt} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform hover:scale-[1.02]" />
              <Watermark />
            </button>
            {p.caption && <figcaption className="mt-1.5 text-[13px] leading-snug text-ink-2">{p.caption}</figcaption>}
          </figure>
        ))}
      </div>
      {cur && (
        <div role="dialog" aria-modal="true" aria-label={cur.caption ?? cur.image.alt} className="fixed inset-0 z-[100] flex flex-col bg-black/90 p-4" onClick={close}>
          <div className="flex justify-between text-white">
            <span className="text-[13px]">{(open ?? 0) + 1} / {photos.length}</span>
            <button type="button" onClick={close} aria-label={hi ? 'बंद करें' : 'Close'} className="text-[28px] leading-none">×</button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center gap-3" onClick={(e) => e.stopPropagation()}>
            {photos.length > 1 && <button type="button" aria-label={hi ? 'पिछली' : 'Previous'} onClick={() => setOpen((i) => ((i ?? 0) - 1 + photos.length) % photos.length)} className="text-[36px] text-white">‹</button>}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cur.image.url} alt={cur.image.alt} className="max-h-full max-w-full object-contain" />
            <Watermark className="tt-wm-lg" />
            {photos.length > 1 && <button type="button" aria-label={hi ? 'अगली' : 'Next'} onClick={() => setOpen((i) => ((i ?? 0) + 1) % photos.length)} className="text-[36px] text-white">›</button>}
          </div>
          {cur.caption && <p className="mx-auto mt-3 max-w-3xl text-center text-[14px] text-white/90" onClick={(e) => e.stopPropagation()}>{cur.caption}</p>}
        </div>
      )}
    </section>
  );
}
