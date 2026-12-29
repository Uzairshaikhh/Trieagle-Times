'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@trieagle/ui';
import type { VideoSource } from '@/lib/site';

/** Counts one real play per page view (never on load, never invented). */
export function countView(id: string | undefined) {
  if (!id) return;
  const k = `tt-viewed:${id}`;
  if (sessionStorage.getItem(k)) return;
  sessionStorage.setItem(k, '1');
  if (/(?:^|;\s*)tt_staff=1/.test(document.cookie)) return; // newsroom staff are not readers
  void fetch(`/api/v1/public/video-view/${id}`, { method: 'POST', headers: { 'X-TT-CSRF': '1' }, keepalive: true }).catch(() => undefined);
}

/** Best rendition for the screen: the smallest one at least as wide as the player (on a phone, 720p is plenty). */
function pick(sources: VideoSource[], width: number) {
  const sorted = [...sources].sort((a, b) => Math.min(a.width, a.height) - Math.min(b.width, b.height));
  const target = Math.min(width * (typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1), 1920);
  return sorted.find((s) => Math.max(s.width, s.height) >= target) ?? sorted[sorted.length - 1]!;
}

/**
 * Responsive news video player: uploaded videos stream from our server (HTTP range requests,
 * so playback starts at once and seeking does not download the whole file) with a quality menu;
 * YouTube (privacy-enhanced) and Vimeo (do-not-track) play in their own players.
 * The video keeps its own shape — a vertical clip is never stretched into a landscape box.
 */
export function VideoPlayer({ id, title, sources, embedUrl, poster, width, height, lang, className, autoPlay, subtitles, defaultSubtitle }: { id?: string; title: string; sources: VideoSource[]; embedUrl: string | null; poster: string | null; width?: number | null; height?: number | null; lang: 'en' | 'hi'; className?: string; autoPlay?: boolean; subtitles?: { id: string; language: string; label: string; src: string }[]; defaultSubtitle?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<VideoSource | null>(sources[0] ?? null);
  const [menu, setMenu] = useState(false);
  const portrait = (height ?? 0) > (width ?? 0) && (width ?? 0) > 0;

  useEffect(() => {
    if (sources.length && box.current) setSrc(pick(sources, box.current.clientWidth));
  }, [sources]);

  function choose(s: VideoSource) {
    const v = ref.current;
    const t = v?.currentTime ?? 0;
    const playing = v && !v.paused;
    setSrc(s);
    setMenu(false);
    requestAnimationFrame(() => {
      if (!ref.current) return;
      ref.current.currentTime = t;
      if (playing) void ref.current.play();
    });
  }

  if (!sources.length && embedUrl)
    return (
      <div className={cx('relative overflow-hidden bg-shade', className)} style={{ aspectRatio: portrait ? '9/16' : '16/9' }}>
        <iframe src={embedUrl} title={title} className="absolute inset-0 h-full w-full" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen />
      </div>
    );
  if (!src) return null;
  return (
    <div ref={box} className={cx('group/player relative overflow-hidden bg-shade', className)} style={{ aspectRatio: width && height ? `${width}/${height}` : '16/9' }}>
      <video
        ref={ref}
        key={src.url}
        className="absolute inset-0 h-full w-full"
        src={src.url}
        poster={poster ?? undefined}
        controls
        controlsList="nodownload"
        playsInline
        preload="metadata"
        autoPlay={autoPlay}
        muted={autoPlay}
        aria-label={title}
        onPlay={() => countView(id)}
      >
        {/* Approved subtitle tracks (WebVTT); the reader picks one in the player's captions menu. */}
        {subtitles?.map((t) => <track key={t.id} kind="subtitles" src={t.src} srcLang={t.language} label={t.label} default={t.language === defaultSubtitle} />)}
      </video>
      {sources.length > 1 && (
        <div className="absolute right-2 top-2 z-10">
          <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label={lang === 'hi' ? 'वीडियो गुणवत्ता' : 'Video quality'} className="rounded bg-shade/70 px-2 py-1 text-[11.5px] font-semibold text-white opacity-80 hover:opacity-100">
            {src.name} ⚙
          </button>
          {menu && (
            <ul className="mt-1 overflow-hidden rounded bg-shade/90 text-[12.5px] text-white shadow-lg">
              {sources.map((s) => (
                <li key={s.name}>
                  <button type="button" onClick={() => choose(s)} className={cx('block w-full px-3 py-1.5 text-left hover:bg-white/15', s.name === src.name && 'font-bold text-[#ffb4b4]')}>{s.name}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
