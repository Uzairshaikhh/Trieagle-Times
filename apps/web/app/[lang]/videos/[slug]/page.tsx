import type { Metadata } from 'next';
import { extraLang } from '@/lib/translated';
import { TArticle, THome, TPage, TSearch, TSection, TVideo } from '@/components/translated/Translated';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { AdSlot, SectionHeader, VideoTile } from '@/components/news/Blocks';
import { VideoPlayer } from '@/components/news/VideoPlayer';
import { CopyLink } from '@/components/news/client';
import { getAds, getPublic, type VideoCard } from '@/lib/site';
import { duration, longDateTime } from '@/lib/format';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
type P = Promise<{ lang: string; slug: string }>;
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const load = async (params: P) => {
  const { lang: l, slug } = await params;
  const lang = parseLang(l);
  return lang ? { lang, v: await getPublic<VideoCard & { more: VideoCard[]; transcript?: string | null; subtitles?: { id: string; language: string; label: string; src: string }[] }>(`/video/${lang}/${encodeURIComponent(decodeURIComponent(slug).normalize('NFC'))}`) } : null;
};
export async function generateMetadata({ params }: { params: P }): Promise<Metadata> {
  const r = await load(params);
  if (!r?.v) return {};
  const v = r.v;
  return {
    title: v.seoTitle ?? v.title,
    description: v.seoDescription ?? v.description ?? undefined,
    alternates: { canonical: v.path },
    openGraph: { type: 'video.other', title: v.title, images: v.thumbnail ? [v.thumbnail] : undefined, videos: v.sources[0] ? [{ url: `${SITE}${v.sources[0].url}`, width: v.sources[0].width, height: v.sources[0].height, type: 'video/mp4' }] : undefined },
  };
}

export default async function VideoPage({ params }: { params: P }) {
  const ext = await extraLang((await params).lang);
  if (ext) {
    const out = await TVideo({ lang: ext, slug: decodeURIComponent((await params).slug).normalize('NFC') });
    if (!out) notFound();
    return out;
  }
  const r = await load(params);
  if (!r?.v) notFound();
  const { lang, v } = r;
  const ui = t(lang).ui;
  const portrait = (v.height ?? 0) > (v.width ?? 0);
  const hi = lang === 'hi';
  // Structured data for search engines (only real values).
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: v.title,
    description: v.description ?? v.title,
    thumbnailUrl: v.thumbnail ? [v.thumbnail.startsWith('http') ? v.thumbnail : `${SITE}${v.thumbnail}`] : undefined,
    uploadDate: v.publishedAt ?? undefined,
    duration: v.durationSec ? `PT${Math.floor(v.durationSec / 60)}M${v.durationSec % 60}S` : undefined,
    contentUrl: v.sources[0] ? `${SITE}${v.sources[0].url}` : undefined,
    embedUrl: v.embedUrl ?? undefined,
    publisher: { '@type': 'NewsMediaOrganization', name: 'Trieagle Times' },
  };
  return (
    <Shell lang={lang} active="videos">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <div className="py-8" lang={lang}>
        <nav aria-label="Breadcrumb" className="mb-4 text-[13px] text-ink-2">
          <Link href={`/${lang}/videos`} className="hover:text-brand-red-fg">{ui.videos}</Link>
          {v.category && <> › <Link href={`/${lang}/videos?category=${v.category.slug}`} className="hover:text-brand-red-fg">{v.category.name}</Link></>}
        </nav>
        <div className={portrait ? 'grid gap-8 lg:grid-cols-[400px_minmax(0,1fr)]' : ''}>
          <div className={portrait ? 'mx-auto w-full max-w-[400px]' : '-mx-4 sm:mx-0'}>
            <VideoPlayer id={v.id} title={v.title} sources={v.sources} embedUrl={v.embedUrl} poster={v.thumbnail} width={v.width} height={v.height} lang={lang} subtitles={v.subtitles} defaultSubtitle={lang} className="shadow-[0_10px_40px_rgb(1_28_52/0.25)]" />
          </div>
          <div className={portrait ? '' : 'mx-auto mt-6 max-w-[860px]'}>
            <p className="flex flex-wrap items-center gap-2 text-[12.5px]">
              {v.isBreaking && <span className="kicker bg-brand-red px-2 py-0.5 text-white">{ui.breaking}</span>}
              {v.isShort && <Link href={`/${lang}/shorts?start=${encodeURIComponent(v.slug)}`} className="kicker bg-brand-navy px-2 py-0.5 text-white hover:bg-brand-red">TRIEAGLE SHORTS</Link>}
              {v.category && <span className="kicker text-brand-red-fg">{v.category.name}</span>}
            </p>
            <h1 className="mt-2 font-serif text-[28px] font-bold leading-[1.15] md:text-[36px]">{v.title}</h1>
            <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-ink-2">
              {v.reporter && <Link href={`/${lang}/author/${v.reporter.slug}`} className="font-semibold text-ink hover:text-brand-red-fg">{v.reporter.name}</Link>}
              {v.location && <span>{v.location}</span>}
              {v.publishedAt && <time dateTime={v.publishedAt}>{longDateTime(v.publishedAt, lang)}</time>}
              {v.durationSec ? <span>{duration(v.durationSec)}</span> : null}
              {v.views > 0 && <span>{v.views.toLocaleString(hi ? 'hi-IN' : 'en-IN')} {hi ? 'बार देखा गया' : v.views === 1 ? 'view' : 'views'}</span>}
            </p>
            {v.description && <p className="mt-4 whitespace-pre-line text-[16.5px] leading-relaxed">{v.description}</p>}
            {v.tags.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">{v.tags.map((tg) => <li key={tg} className="rounded-full border border-border px-3 py-0.5 text-[12.5px]">#{tg}</li>)}</ul>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4 text-[13px] font-semibold">
              <span className="text-ink-2">{ui.share}</span>
              <a href={`https://wa.me/?text=${encodeURIComponent(`${v.title} ${SITE}${v.path}`)}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[#1f8f4e] px-3.5 py-1.5 text-white hover:bg-[#177a41]">WhatsApp</a>
              <a href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(v.title)}&url=${encodeURIComponent(SITE + v.path)}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[#111] px-3.5 py-1.5 text-white">X</a>
              <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(SITE + v.path)}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[#1b5fc7] px-3.5 py-1.5 text-white">Facebook</a>
              <CopyLink url={`${SITE}${v.path}`} lang={lang} />
            </div>
            {v.copyright && <p className="mt-3 text-[12px] text-ink-2">{v.copyright}</p>}
            {v.transcript && (
              <details className="mt-5 rounded-md border border-border bg-paper p-4" data-testid="transcript">
                <summary className="cursor-pointer text-[14px] font-semibold">{hi ? 'वीडियो का लिखित पाठ (ट्रांसक्रिप्ट)' : 'Transcript'}</summary>
                <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed" lang={lang}>{v.transcript}</p>
              </details>
            )}
            <AdSlot ad={(await getAds(lang, ['video-page']))[0]} lang={lang} className="mt-6" />
          </div>
        </div>
        {v.more.length > 0 && (
          <section className="mt-12">
            <SectionHeader title={hi ? 'और वीडियो' : 'More videos'} href={`/${lang}/videos`} lang={lang} />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{v.more.map((x) => <VideoTile key={x.slug} v={x} />)}</div>
          </section>
        )}
      </div>
    </Shell>
  );
}
