import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { LiveFeed, type LiveUpdate } from '@/components/news/LiveFeed';
import { CopyLink } from '@/components/news/client';
import { getPublic } from '@/lib/site';
import { longDateTime } from '@/lib/format';
import { parseLang } from '@/lib/i18n';
import { Watermark } from '@/components/news/Watermark';

export const dynamic = 'force-dynamic';
type P = Promise<{ lang: string; slug: string }>;
interface Live { slug: string; title: string; summary: string | null; isLive: boolean; isBreaking: boolean; cover: string | null; startedAt: string | null; endedAt: string | null; serverTime: string; updates: LiveUpdate[] }
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const load = async (params: P) => {
  const { lang: l, slug } = await params;
  const lang = parseLang(l);
  return lang ? { lang, b: await getPublic<Live>(`/live/${lang}/${encodeURIComponent(decodeURIComponent(slug).normalize('NFC'))}`, { noStore: true }) } : null;
};
export async function generateMetadata({ params }: { params: P }): Promise<Metadata> {
  const r = await load(params);
  return r?.b ? { title: `${r.b.isLive ? 'LIVE: ' : ''}${r.b.title}`, description: r.b.summary ?? undefined, openGraph: { images: r.b.cover ? [r.b.cover] : undefined } } : {};
}
export default async function LivePage({ params }: { params: P }) {
  const r = await load(params);
  if (!r?.b) notFound();
  const { lang, b } = r;
  const hi = lang === 'hi';
  const ld = { '@context': 'https://schema.org', '@type': 'LiveBlogPosting', headline: b.title, description: b.summary ?? undefined, coverageStartTime: b.startedAt ?? undefined, coverageEndTime: b.endedAt ?? undefined, liveBlogUpdate: b.updates.slice(0, 20).map((u) => ({ '@type': 'BlogPosting', headline: u.headline ?? u.body.slice(0, 110), datePublished: u.at })) };
  return (
    <Shell lang={lang}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <div className="mx-auto max-w-[1100px] py-8" lang={lang}>
        <nav className="mb-3 text-[13px] text-ink-2"><Link href={`/${lang}/live`} className="hover:text-brand-red-fg">{hi ? 'लाइव' : 'Live'}</Link></nav>
        <p className="flex items-center gap-2">
          {b.isLive ? (
            <span className="inline-flex items-center gap-2 rounded-sm bg-brand-red px-2.5 py-1 text-[12px] font-bold uppercase tracking-wider text-white" data-testid="live-badge">
              <span aria-hidden className="tt-pulse h-2 w-2 rounded-full bg-white" /> {hi ? 'लाइव' : 'Live'}
            </span>
          ) : (
            <span className="rounded-sm bg-shade/80 px-2.5 py-1 text-[12px] font-bold uppercase tracking-wider text-white">{hi ? 'समाप्त' : 'Ended'}</span>
          )}
          {b.startedAt && <span className="text-[13px] text-ink-2">{hi ? 'शुरू' : 'Started'} {longDateTime(b.startedAt, lang)}</span>}
        </p>
        <h1 className="mt-3 font-serif text-[30px] font-bold leading-[1.15] md:text-[40px]">{b.title}</h1>
        {b.summary && <p className="mt-3 max-w-3xl font-serif text-[19px] leading-snug text-ink-2">{b.summary}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-y border-border py-3 text-[13px] font-semibold">
          <a href={`https://wa.me/?text=${encodeURIComponent(`${b.title} ${SITE}/${lang}/live/${b.slug}`)}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[#1f8f4e] px-3.5 py-1.5 text-white">WhatsApp</a>
          <CopyLink url={`${SITE}/${lang}/live/${b.slug}`} lang={lang} />
        </div>
        {b.cover && (
          // eslint-disable-next-line @next/next/no-img-element
          <span className="tt-wm-box mt-6 block max-w-3xl"><img src={b.cover} alt="" className="block w-full" /><Watermark /></span>
        )}
        <div className="mt-8">
          <LiveFeed lang={lang} slug={b.slug} initial={b.updates} live={b.isLive} serverTime={b.serverTime} />
        </div>
      </div>
    </Shell>
  );
}
