import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { SectionHeader } from '@/components/news/Blocks';
import { getPublic } from '@/lib/site';
import { parseLang } from '@/lib/i18n';
import { duration, type Episode } from './shared';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await params).lang === 'hi' ? 'पॉडकास्ट' : 'Podcasts' };
}

/** Published audio episodes, grouped by show. */
export default async function PodcastList({ params }: { params: Promise<{ lang: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const hi = lang === 'hi';
  const items = (await getPublic<Episode[]>(`/podcasts/${lang}`, { noStore: true })) ?? [];
  const shows = [...new Set(items.map((e) => e.show))];
  return (
    <Shell lang={lang}>
      <div className="mx-auto max-w-[1000px] py-8">
        <SectionHeader title={hi ? 'पॉडकास्ट' : 'Podcasts'} lang={lang} as="h1" />
        {shows.map((show) => (
          <section key={show} aria-labelledby={`show-${show}`} className="tt-panel mb-6 p-5">
            <h2 id={`show-${show}`} className="kicker text-brand-red-fg">{show}</h2>
            <ul className="mt-2 divide-y divide-border" data-testid="episodes">
              {items.filter((e) => e.show === show).map((e) => (
                <li key={e.id} className="py-4">
                  <Link href={e.path} className="group grid grid-cols-[64px_minmax(0,1fr)] items-center gap-4 sm:grid-cols-[88px_minmax(0,1fr)]">
                    <span className="flex aspect-square items-center justify-center overflow-hidden rounded-md bg-brand-navy text-[26px] text-white">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {e.cover ? <img src={e.cover} alt="" className="h-full w-full object-cover" /> : <span aria-hidden>🎙</span>}
                    </span>
                    <span>
                      <span className="block font-serif text-[19px] font-bold leading-snug group-hover:underline">{e.title}</span>
                      {e.description && <span className="mt-1 line-clamp-2 block text-[14.5px] text-ink-2">{e.description}</span>}
                      <span className="mt-1 block text-[12.5px] text-ink-2">▶ {duration(e.durationSec, lang)}{e.publishedAt ? ` · ${new Date(e.publishedAt).toLocaleDateString(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}` : ''}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {items.length === 0 && <p className="py-10 text-ink-2">{hi ? 'अभी कोई पॉडकास्ट नहीं है।' : 'No podcast episodes yet.'}</p>}
      </div>
    </Shell>
  );
}
