import type { Metadata } from 'next';
import { extraLang } from '@/lib/translated';
import { TArticle, THome, TPage, TSearch, TSection, TVideo } from '@/components/translated/Translated';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cx } from '@trieagle/ui';
import { Pager, Shell } from '@/components/news/Shell';
import { SectionHeader, ShortTile, VideoTile } from '@/components/news/Blocks';
import { ListStory } from '@/components/news/Story';
import { getPublic, type Card, type VideoCard } from '@/lib/site';
import { NAV_LABELS, NAV_SLUGS, parseLang, t } from '@/lib/i18n';
import { timeAgo } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: true } };

interface Gallery { slug: string; path: string; title: string; summary: string | null; count: number; cover: string | null }
interface Live { slug: string; path: string; title: string; summary: string | null; isLive: boolean; updatedAt: string }
interface Epaper { path: string; edition: string; issueDate: string; pageNumber: number; snippet: string; thumb: string }
interface Result {
  q: string;
  type: string;
  items: unknown[];
  total: number;
  page: number;
  pages: number;
  others?: { videos: VideoCard[]; shorts: VideoCard[]; photos: Gallery[]; live: Live[]; epaper: Epaper[]; counts: Record<string, number> };
}

const TYPES = [
  { key: '', en: 'All', hi: 'सभी' },
  { key: 'articles', en: 'Stories', hi: 'ख़बरें' },
  { key: 'videos', en: 'Videos', hi: 'वीडियो' },
  { key: 'shorts', en: 'Shorts', hi: 'शॉर्ट्स' },
  { key: 'photos', en: 'Photos', hi: 'फ़ोटो' },
  { key: 'live', en: 'Live', hi: 'लाइव' },
  { key: 'epaper', en: 'E-paper', hi: 'ई-पेपर' },
] as const;

export default async function SearchPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ q?: string; page?: string; type?: string; section?: string; from?: string; to?: string }> }) {
  const ext = await extraLang((await params).lang);
  if (ext) return <TSearch lang={ext} q={((await searchParams).q ?? '').trim().slice(0, 100)} />;
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const sp = await searchParams;
  const q = (sp.q ?? '').trim().slice(0, 100);
  const type = TYPES.some((x) => x.key === sp.type) ? (sp.type ?? '') : '';
  const section = /^[a-z0-9-]{1,60}$/.test(sp.section ?? '') ? sp.section! : '';
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from! : '';
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? sp.to! : '';
  const page = Math.max(1, Number(sp.page) || 1);
  const ui = t(lang).ui;
  const hi = lang === 'hi';
  const qs = (extra: Record<string, string>) => new URLSearchParams(Object.entries({ q, type, section, from, to, ...extra }).filter(([, v]) => v)).toString();
  const data = q.length >= 2 ? await getPublic<Result>(`/search/${lang}?${qs({ page: String(page) })}`, { noStore: true }) : null;
  const counts = data?.others?.counts;
  const o = data?.others;
  const H = ({ title, k }: { title: string; k: string }) => (
    <div className="mb-4 mt-10 flex items-end justify-between border-b-2 border-brand-navy-fg pb-2">
      <h2 className="font-serif text-[20px] font-bold">{title}</h2>
      {counts && counts[k]! > 0 && <Link href={`/${lang}/search?${qs({ type: k })}`} className="text-[13px] font-semibold text-brand-red-fg hover:underline">{hi ? 'सभी देखें' : `See all ${counts[k]}`} →</Link>}
    </div>
  );
  const items = (data?.items ?? []) as unknown[];

  return (
    <Shell lang={lang}>
      <div className="mx-auto max-w-[1080px] py-8">
        <SectionHeader title={ui.search} lang={lang} as="h1" />
        <form role="search" className="mb-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]" action={`/${lang}/search`}>
          <div className="flex border border-ink">
            <label htmlFor="sq" className="sr-only">{ui.search}</label>
            <input id="sq" name="q" type="search" defaultValue={q} autoFocus placeholder={ui.searchPlaceholder} className="h-12 min-w-0 flex-1 px-4 text-[16px] focus:outline-none" />
            <button className="bg-brand-navy px-5 text-[14px] font-semibold text-white">{ui.search}</button>
          </div>
          {type && <input type="hidden" name="type" value={type} />}
          <details className="group relative md:w-[280px]" open={Boolean(section || from || to)}>
            <summary className="flex h-12 cursor-pointer list-none items-center justify-center border border-border px-4 text-[14px] font-semibold [&::-webkit-details-marker]:hidden">{hi ? 'फ़िल्टर' : 'Filters'}{section || from || to ? ' •' : ''}</summary>
            <div className="mt-2 grid gap-2 border border-border bg-paper p-3 text-[13px] md:absolute md:right-0 md:z-10 md:w-[280px] md:shadow-lg">
              <label className="flex flex-col gap-1">{hi ? 'सेक्शन' : 'Section'}
                <select name="section" defaultValue={section} className="h-9 border border-border px-2">
                  <option value="">{hi ? 'सभी' : 'All sections'}</option>
                  {NAV_SLUGS.map((s) => <option key={s} value={s}>{NAV_LABELS[lang][s]}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1">{hi ? 'से' : 'From'}<input type="date" name="from" defaultValue={from} className="h-9 border border-border px-2" /></label>
              <label className="flex flex-col gap-1">{hi ? 'तक' : 'To'}<input type="date" name="to" defaultValue={to} className="h-9 border border-border px-2" /></label>
              <button className="h-9 bg-brand-navy font-semibold text-white">{hi ? 'लागू करें' : 'Apply'}</button>
            </div>
          </details>
        </form>

        {q.length >= 2 && (
          <nav aria-label={hi ? 'परिणाम का प्रकार' : 'Result type'} className="mb-6 flex flex-wrap gap-1.5" data-testid="search-tabs">
            {TYPES.map((x) => {
              const n = x.key === '' ? undefined : counts?.[x.key];
              return (
                <Link key={x.key || 'all'} href={`/${lang}/search?${qs({ type: x.key })}`} aria-current={type === x.key ? 'page' : undefined} className={cx('rounded-full border px-3.5 py-1.5 text-[13px] font-medium', type === x.key ? 'border-brand-navy-fg bg-brand-navy text-white' : 'border-border hover:border-ink-2')}>
                  {hi ? x.hi : x.en}{n !== undefined ? <span className="ml-1.5 text-[11.5px] opacity-75">{n}</span> : null}
                </Link>
              );
            })}
          </nav>
        )}
        {data && <p className="sr-only" role="status">{data.total} {ui.results} {q}</p>}

        {q.length >= 2 && data && (type === '' || type === 'articles') && (
          <section aria-label={hi ? 'ख़बरें' : 'Stories'}>
            {type === '' && <h2 className="mb-2 font-serif text-[20px] font-bold">{hi ? 'ख़बरें' : 'Stories'} <span className="text-[14px] font-normal text-ink-2">({data.total})</span></h2>}
            {items.length ? (items as Card[]).map((c, i) => <ListStory key={c.id} card={c} lang={lang} priority={i === 0} />) : <p className="py-6 text-[15px] text-ink-2">{ui.noResults}</p>}
            <Pager page={data.page} pages={data.pages} base={`/${lang}/search?${qs({})}`} lang={lang} />
          </section>
        )}

        {o && o.videos.length > 0 && (<><H title={hi ? 'वीडियो' : 'Videos'} k="videos" /><div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{o.videos.map((v) => <VideoTile key={v.slug} v={v} />)}</div></>)}
        {o && o.shorts.length > 0 && (<><H title="TRIEAGLE SHORTS" k="shorts" /><div className="flex gap-3 overflow-x-auto pb-2">{o.shorts.map((v) => <ShortTile key={v.slug} v={v} />)}</div></>)}
        {o && o.live.length > 0 && (<><H title={hi ? 'लाइव' : 'Live coverage'} k="live" /><LiveList items={o.live} lang={lang} /></>)}
        {o && o.photos.length > 0 && (<><H title={hi ? 'फ़ोटो' : 'Photo galleries'} k="photos" /><GalleryGrid items={o.photos} lang={lang} /></>)}
        {o && o.epaper.length > 0 && (<><H title={hi ? 'ई-पेपर' : 'In the e-paper'} k="epaper" /><EpaperList items={o.epaper} lang={lang} /></>)}

        {data && type && type !== 'articles' && (
          <section>
            {items.length === 0 && <p className="py-6 text-[15px] text-ink-2">{ui.noResults}</p>}
            {type === 'videos' && <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{(items as VideoCard[]).map((v) => <VideoTile key={v.slug} v={v} />)}</div>}
            {type === 'shorts' && <div className="flex flex-wrap gap-3">{(items as VideoCard[]).map((v) => <ShortTile key={v.slug} v={v} />)}</div>}
            {type === 'photos' && <GalleryGrid items={items as Gallery[]} lang={lang} />}
            {type === 'live' && <LiveList items={items as Live[]} lang={lang} />}
            {type === 'epaper' && <EpaperList items={items as Epaper[]} lang={lang} />}
            <Pager page={data.page} pages={data.pages} base={`/${lang}/search?${qs({})}`} lang={lang} />
          </section>
        )}
      </div>
    </Shell>
  );
}

function GalleryGrid({ items, lang }: { items: Gallery[]; lang: 'en' | 'hi' }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((g) => (
        <Link key={g.slug} href={g.path} className="group block">
          <span className="relative block aspect-[3/2] overflow-hidden bg-neutral-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {g.cover && <img src={g.cover} alt="" loading="lazy" className="tt-zoom h-full w-full object-cover" />}
            <span className="absolute bottom-2 right-2 bg-shade/85 px-2 py-0.5 text-[11px] font-semibold text-white">{g.count} {lang === 'hi' ? 'फ़ोटो' : 'photos'}</span>
          </span>
          <span className="mt-2 block font-serif text-[16px] font-semibold leading-snug group-hover:underline">{g.title}</span>
        </Link>
      ))}
    </div>
  );
}
function LiveList({ items, lang }: { items: Live[]; lang: 'en' | 'hi' }) {
  return (
    <ul className="divide-y divide-border border-y border-border">
      {items.map((b) => (
        <li key={b.slug} className="py-3">
          <Link href={b.path} className="group block">
            {b.isLive && <span className="kicker mr-2 bg-brand-red px-1.5 py-0.5 text-white">{lang === 'hi' ? 'लाइव' : 'Live'}</span>}
            <span className="font-serif text-[17px] font-semibold group-hover:underline">{b.title}</span>
            <span className="ml-2 text-[12px] text-ink-2">{timeAgo(b.updatedAt, lang)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
function EpaperList({ items, lang }: { items: Epaper[]; lang: 'en' | 'hi' }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2" data-testid="search-epaper">
      {items.map((p) => (
        <li key={p.path}>
          <Link href={p.path} className="group flex gap-3 border border-border p-3 hover:border-brand-navy-fg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.thumb} alt="" loading="lazy" className="h-28 w-20 shrink-0 border border-border object-cover object-top" />
            <span className="min-w-0">
              <span className="block text-[12.5px] font-semibold text-brand-red-fg">{p.edition} · {new Date(`${p.issueDate}T00:00:00Z`).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })} · {lang === 'hi' ? 'पृष्ठ' : 'page'} {p.pageNumber}</span>
              <span className="mt-1 line-clamp-3 block text-[14px] text-ink-2">{p.snippet}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
