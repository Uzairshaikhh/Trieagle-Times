import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cx } from '@trieagle/ui';
import { Shell, Pager } from '@/components/news/Shell';
import { AdSlot, SectionHeader, ShortTile, VideoTile } from '@/components/news/Blocks';
import { FeatureStory, ListStory } from '@/components/news/Story';
import { SideRail } from '@/components/news/SideRail';
import { getAds, getPublic, type Card, type Paged, type VideoCard } from '@/lib/site';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
type Cat = Paged<Card> & { videos?: VideoCard[]; category: { slug: string; name: string; description: string | null; subcategories: { slug: string; name: string }[]; active: string | null; activeName?: string | null } };
type P = Promise<{ lang: string; section: string }>;
type S = Promise<{ page?: string; sub?: string }>;

async function load(params: P, searchParams: S) {
  const { lang: l, section } = await params;
  const { page, sub } = await searchParams;
  const lang = parseLang(l);
  if (!lang || !/^[a-z0-9-]+$/.test(section)) return null;
  const p = Math.max(1, Number(page) || 1);
  const data = await getPublic<Cat>(`/category/${lang}/${section}?page=${p}${sub ? `&sub=${encodeURIComponent(sub)}` : ''}`);
  return data ? { lang, data } : null;
}

export async function generateMetadata({ params, searchParams }: { params: P; searchParams: S }): Promise<Metadata> {
  const r = await load(params, searchParams);
  if (!r) return {};
  return { title: r.data.category.name, description: r.data.category.description ?? undefined, alternates: { canonical: `/${r.lang}/${r.data.category.slug}` } };
}

export default async function SectionPage({ params, searchParams }: { params: P; searchParams: S }) {
  const r = await load(params, searchParams);
  if (!r) notFound();
  const { lang, data } = r;
  const c = data.category;
  const [lead, ...rest] = data.items;
  return (
    <Shell lang={lang} active={c.slug} track={{ section: c.slug }}>
      <div className="py-8">
        <SectionHeader title={c.activeName ? `${c.name} · ${c.activeName}` : c.name} lang={lang} as="h1" />
        {c.description && <p className="-mt-1 mb-5 max-w-3xl text-[15px] text-ink-2">{c.description}</p>}
        <AdSlot ad={(await getAds(lang, ['category-top']))[0]} lang={lang} className="mb-6" />
        {c.subcategories.length > 0 && (
          <nav aria-label={c.name} className="mb-6 flex flex-wrap gap-2">
            <Link href={`/${lang}/${c.slug}`} className={cx('border px-3 py-1 text-[13px] font-medium', !c.active ? 'border-brand-navy-fg bg-brand-navy text-white' : 'border-border')}>{lang === 'hi' ? 'सभी' : 'All'}</Link>
            {c.subcategories.map((s) => <Link key={s.slug} href={`/${lang}/${c.slug}?sub=${s.slug}`} className={cx('border px-3 py-1 text-[13px] font-medium', c.active === s.slug ? 'border-brand-navy-fg bg-brand-navy text-white' : 'border-border')}>{s.name}</Link>)}
          </nav>
        )}
        {data.page === 1 && (data.videos?.length ?? 0) > 0 && (
          <section aria-label={lang === 'hi' ? 'वीडियो' : 'Videos'} className="mb-8">
            <h2 className="kicker mb-3 text-ink-2">{lang === 'hi' ? 'वीडियो' : 'Videos'}</h2>
            {data.videos!.every((v) => v.isShort) ? (
              <div className="flex snap-x gap-3 overflow-x-auto pb-2">{data.videos!.map((v) => <ShortTile key={v.id} v={v} />)}</div>
            ) : (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{data.videos!.map((v) => <VideoTile key={v.id} v={v} />)}</div>
            )}
          </section>
        )}
        {!lead && !(data.videos?.length) ? (
          <p className="py-10 text-[15px] text-ink-2">{t(lang).ui.noStories}</p>
        ) : !lead ? null : (
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div>
              {data.page === 1 ? (
                <div className="mb-6 border-b border-border pb-6">
                  <FeatureStory card={lead} lang={lang} ratio="2/1" showSummary />
                </div>
              ) : (
                <ListStory card={lead} lang={lang} priority />
              )}
              {rest.map((card) => <ListStory key={card.id} card={card} lang={lang} />)}
              <Pager page={data.page} pages={data.pages} base={`/${lang}/${c.slug}${c.active ? `?sub=${c.active}` : ''}`} lang={lang} />
            </div>
            <aside className="hidden lg:block">
              <SideRail lang={lang} exclude={data.items.map((x) => x.id)} />
            </aside>
          </div>
        )}
      </div>
    </Shell>
  );
}
