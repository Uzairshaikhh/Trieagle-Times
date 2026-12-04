import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { PodcastPlayer } from '@/components/news/Engage';
import { getPublic } from '@/lib/site';
import { parseLang } from '@/lib/i18n';
import { duration, type Episode } from '../shared';

export const dynamic = 'force-dynamic';
type P = Promise<{ lang: string; slug: string }>;
async function load(params: P) {
  const { lang: l, slug } = await params;
  const lang = parseLang(l);
  if (!lang) return null;
  const e = await getPublic<Episode & { more: Episode[]; transcript: string | null }>(`/podcast/${lang}/${encodeURIComponent(decodeURIComponent(slug).normalize('NFC'))}`, { noStore: true });
  return e ? { lang, e } : null;
}
export async function generateMetadata({ params }: { params: P }): Promise<Metadata> {
  const r = await load(params);
  return r ? { title: `${r.e.title} — ${r.e.show}`, description: r.e.description ?? undefined, alternates: { canonical: r.e.path } } : {};
}

export default async function EpisodePage({ params }: { params: P }) {
  const r = await load(params);
  if (!r) notFound();
  const { lang, e } = r;
  const hi = lang === 'hi';
  return (
    <Shell lang={lang}>
      <div className="mx-auto max-w-[860px] py-8">
        <nav aria-label="Breadcrumb" className="text-[13px] font-semibold"><Link href={`/${lang}/podcasts`} className="text-brand-red-fg hover:underline">{hi ? 'पॉडकास्ट' : 'Podcasts'}</Link> <span className="text-ink-2">/ {e.show}</span></nav>
        <article className="tt-hero mt-4 grid gap-6 rounded-xl p-6 text-white sm:grid-cols-[180px_minmax(0,1fr)]">
          <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-white/10 text-[56px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {e.cover ? <img src={e.cover} alt="" className="h-full w-full object-cover" /> : <span aria-hidden>🎙</span>}
          </div>
          <div className="min-w-0">
            <p className="kicker text-[#ffb3b3]">{e.show}</p>
            <h1 className="mt-1 font-serif text-[28px] font-bold leading-tight md:text-[34px]" lang={lang}>{e.title}</h1>
            <p className="mt-2 text-[13px] text-white/75">{duration(e.durationSec, lang)}{e.publishedAt ? ` · ${new Date(e.publishedAt).toLocaleDateString(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}` : ''}</p>
            <div className="mt-4 rounded-lg bg-paper p-2"><PodcastPlayer id={e.id} src={e.audio} title={e.title} /></div>
          </div>
        </article>
        {e.description && <p className="mt-6 whitespace-pre-line text-[17px] leading-relaxed">{e.description}</p>}
        {e.transcript && (
          <details className="mt-6 rounded-md border border-border bg-paper p-4" data-testid="transcript">
            <summary className="cursor-pointer text-[14px] font-semibold">{hi ? 'एपिसोड का लिखित पाठ (ट्रांसक्रिप्ट)' : 'Transcript'}</summary>
            <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed" lang={lang}>{e.transcript}</p>
          </details>
        )}
        {e.more.length > 0 && (
          <section aria-labelledby="more" className="mt-10">
            <h2 id="more" className="mb-3 flex items-center gap-2 border-b-2 border-brand-navy-fg pb-2 font-serif text-[19px] font-bold"><span aria-hidden className="h-4 w-1.5 bg-brand-red" />{hi ? `${e.show} के और एपिसोड` : `More from ${e.show}`}</h2>
            <ul className="divide-y divide-border">
              {e.more.map((m) => (
                <li key={m.id} className="py-3"><Link href={m.path} className="font-serif text-[17px] font-semibold hover:underline">{m.title}</Link> <span className="text-[12.5px] text-ink-2">· {duration(m.durationSec, lang)}</span></li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Shell>
  );
}
