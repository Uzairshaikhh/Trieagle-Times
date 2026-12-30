import type { ReactNode } from 'react';
import { isExternalHref, isSafeHref } from '@trieagle/shared';
import { cx } from '@trieagle/ui';
import Link from 'next/link';
import { phoneSizes, type VideoSource } from '@/lib/site';
import { VideoPlayer } from './VideoPlayer';
import { Watermark } from '@/components/news/Watermark';

type Mark = { type: 'bold' | 'italic' | 'link'; attrs?: { href?: string } };
type EmbedAttrs = {
  level?: number;
  start?: number;
  // video
  videoId?: string;
  title?: string;
  sources?: VideoSource[];
  poster?: string | null;
  embedUrl?: string | null;
  width?: number | null;
  height?: number | null;
  path?: string;
  // image
  url?: string;
  srcset?: string | null;
  alt?: string;
  // gallery
  cover?: string | null;
  count?: number;
  caption?: string | null;
  credit?: string | null;
};
type Node = { type: string; text?: string; marks?: Mark[]; attrs?: EmbedAttrs; content?: Node[] };

function Caption({ a, lang }: { a: EmbedAttrs; lang: 'en' | 'hi' }) {
  if (!a.caption && !a.credit) return null;
  return (
    <figcaption className="mt-2 text-[14px] leading-snug text-ink-2" lang={lang}>
      {a.caption}
      {a.credit && <span className="text-ink-2/80">{a.caption ? ' ' : ''}({a.credit})</span>}
    </figcaption>
  );
}

const safeHref = (h?: string) => (h && isSafeHref(h) ? h : null);

function inline(n: Node, key: number): ReactNode {
  if (n.type === 'hardBreak') return <br key={key} />;
  if (n.type !== 'text') return null;
  let el: ReactNode = n.text ?? '';
  for (const m of n.marks ?? []) {
    if (m.type === 'bold') el = <strong>{el}</strong>;
    else if (m.type === 'italic') el = <em>{el}</em>;
    else if (m.type === 'link') {
      const href = safeHref(m.attrs?.href);
      el = href ? <a href={href} rel={isExternalHref(href) ? 'noopener' : undefined} className="text-brand-navy-fg underline underline-offset-2 hover:text-brand-red-fg">{el}</a> : el;
    }
  }
  return <span key={key}>{el}</span>;
}

function block(n: Node, key: number, lang: 'en' | 'hi' = 'en'): ReactNode {
  const kids = (n.content ?? []).map((c, i) => (['text', 'hardBreak'].includes(c.type) ? inline(c, i) : block(c, i, lang)));
  const a = n.attrs ?? {};
  switch (n.type) {
    case 'paragraph':
      return <p key={key}>{kids}</p>;
    case 'heading':
      return n.attrs?.level === 3 ? <h3 key={key}>{kids}</h3> : <h2 key={key}>{kids}</h2>;
    case 'bulletList':
      return <ul key={key}>{kids}</ul>;
    case 'orderedList':
      return <ol key={key} start={n.attrs?.start}>{kids}</ol>;
    case 'listItem':
      return <li key={key}>{kids}</li>;
    case 'blockquote':
      return <blockquote key={key}>{kids}</blockquote>;
    case 'horizontalRule':
      return <hr key={key} />;
    case 'video': // resolved by the API: only published, playable videos reach here
      return (
        <figure key={key} className="tt-embed-figure not-prose" data-embed="video">
          <VideoPlayer id={a.videoId} title={a.title ?? a.caption ?? 'Video'} sources={a.sources ?? []} embedUrl={a.embedUrl ?? null} poster={a.poster ?? null} width={a.width} height={a.height} lang={lang} className={(a.height ?? 0) > (a.width ?? 0) ? 'mx-auto max-w-[360px]' : ''} />
          <Caption a={a} lang={lang} />
        </figure>
      );
    case 'image':
      return a.url ? (
        <figure key={key} className="tt-embed-figure" data-embed="image">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className="tt-wm-box block"><img src={a.url} srcSet={a.srcset ?? undefined} sizes={phoneSizes('(min-width:1024px) 720px, 100vw')} alt={a.alt ?? ''} width={a.width ?? undefined} height={a.height ?? undefined} loading="lazy" className="block h-auto w-full" /><Watermark /></span>
          <Caption a={a} lang={lang} />
        </figure>
      ) : null;
    case 'gallery':
      return a.path ? (
        <figure key={key} className="tt-embed-figure" data-embed="gallery">
          <Link href={a.path} className="tt-wm-box group relative block overflow-hidden bg-shade">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {a.cover && <img src={a.cover} alt="" loading="lazy" className="tt-zoom aspect-[16/9] w-full object-cover opacity-90" />}
            {a.cover && <Watermark top />}
            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-4 pt-14 text-white">
              <span className="kicker text-[#ffb4b4]">{lang === 'hi' ? 'फ़ोटो गैलरी' : 'Photo gallery'} · {a.count}</span>
              <span className="mt-1 block font-serif text-[21px] font-bold leading-snug group-hover:underline">{a.title}</span>
            </span>
          </Link>
        </figure>
      ) : null;
    default:
      return null; // unknown nodes are never rendered (the API also rejects them)
  }
}

/** Renders the stored, allow-listed rich-text JSON as React elements — no raw HTML. */
export function ArticleBody({ body, lang, dropCap }: { body: unknown; lang: 'en' | 'hi'; dropCap?: boolean }) {
  const doc = body as Node;
  return <div className={cx('tt-article', lang === 'hi' && 'tt-article-hi', dropCap && lang === 'en' && 'tt-dropcap')}>{(doc?.content ?? []).map((n, i) => block(n, i, lang))}</div>;
}
