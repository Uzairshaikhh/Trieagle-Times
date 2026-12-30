import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { SectionHeader } from '@/components/news/Blocks';
import { getPublic } from '@/lib/site';
import { timeAgo } from '@/lib/format';
import { parseLang } from '@/lib/i18n';
import { Watermark } from '@/components/news/Watermark';

export const dynamic = 'force-dynamic';
interface Item { slug: string; path: string; title: string; summary: string | null; isLive: boolean; cover: string | null; updatedAt: string }

/** Live coverage: running live blogs first, then the record of ended ones. */
export default async function LiveList({ params }: { params: Promise<{ lang: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const items = (await getPublic<Item[]>(`/live/${lang}`, { noStore: true }).catch(() => null)) ?? [];
  const hi = lang === 'hi';
  return (
    <Shell lang={lang}>
      <div className="mx-auto max-w-[920px] py-8">
        <SectionHeader title={hi ? 'लाइव कवरेज' : 'Live coverage'} lang={lang} as="h1" />
        <ul className="divide-y divide-border">
          {items.map((b) => (
            <li key={b.slug} className="py-5">
              <Link href={b.path} className="group grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
                <div>
                  {b.isLive ? <span className="kicker inline-flex items-center gap-1.5 bg-brand-red px-2 py-0.5 text-white"><span aria-hidden className="tt-pulse h-1.5 w-1.5 rounded-full bg-white" />{hi ? 'लाइव' : 'Live'}</span> : <span className="kicker text-ink-2">{hi ? 'समाप्त' : 'Ended'}</span>}
                  <h2 className="mt-1.5 font-serif text-[22px] font-bold leading-snug group-hover:underline">{b.title}</h2>
                  {b.summary && <p className="mt-1 text-[15px] text-ink-2">{b.summary}</p>}
                  <p className="mt-1 text-[12px] text-ink-2">{hi ? 'अपडेट' : 'Updated'} {timeAgo(b.updatedAt, lang)}</p>
                </div>
                {b.cover && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <span className="tt-wm-box block"><img src={b.cover} alt="" className="block aspect-video w-full object-cover" /><Watermark /></span>
                )}
              </Link>
            </li>
          ))}
        </ul>
        {items.length === 0 && <p className="py-10 text-ink-2">{hi ? 'अभी कोई लाइव कवरेज नहीं है।' : 'No live coverage at the moment.'}</p>}
      </div>
    </Shell>
  );
}
