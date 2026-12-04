import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { ShortsFeed } from '@/components/news/ShortsFeed';
import { getPublic, type Paged, type VideoCard } from '@/lib/site';
import { parseLang } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const lang = parseLang((await params).lang) ?? 'en';
  return { title: lang === 'hi' ? 'TRIEAGLE SHORTS — शॉर्ट वीडियो' : 'TRIEAGLE SHORTS — short news videos', alternates: { canonical: `/${lang}/shorts`, languages: { en: '/en/shorts', hi: '/hi/shorts' } } };
}

/** TRIEAGLE SHORTS: vertical short news videos, swipe or scroll from one to the next. */
export default async function ShortsPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ start?: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const start = (await searchParams).start?.slice(0, 120);
  const data = await getPublic<Paged<VideoCard>>(`/shorts/${lang}${start ? `?start=${encodeURIComponent(start)}` : ''}`, { noStore: true });
  const hi = lang === 'hi';
  return (
    <Shell lang={lang} active="shorts">
      <div className="-mx-4 lg:-mx-6">
        <div className="flex items-end justify-between gap-4 px-4 pb-3 pt-5 lg:px-6">
          <h1 className="flex items-center gap-2 font-serif text-[26px] font-bold">
            <span aria-hidden className="inline-block h-6 w-1.5 bg-brand-red" />
            TRIEAGLE SHORTS
          </h1>
          <p className="hidden text-[13px] text-ink-2 sm:block">{hi ? 'स्वाइप करें या ↑ ↓ दबाएँ · M से आवाज़' : 'Swipe or press ↑ ↓ · M to unmute'}</p>
        </div>
        {data?.items.length ? (
          <ShortsFeed initial={data.items} lang={lang} pages={data.pages} />
        ) : (
          <div className="mx-4 border border-border bg-warm p-10 text-center lg:mx-6">
            <p className="font-serif text-[19px]">{hi ? 'अभी कोई शॉर्ट प्रकाशित नहीं हुआ है।' : 'No shorts have been published yet.'}</p>
            <Link href={`/${lang}/videos`} className="mt-3 inline-block font-semibold text-brand-red-fg hover:underline">{hi ? 'सभी वीडियो देखें →' : 'Watch all videos →'}</Link>
          </div>
        )}
      </div>
    </Shell>
  );
}
