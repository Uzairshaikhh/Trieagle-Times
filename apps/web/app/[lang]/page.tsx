import { PollWidget } from '@/components/news/Engage';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Fragment } from 'react';
import { SectionLabel } from '@trieagle/ui';
import { Shell } from '@/components/news/Shell';
import { Ticker } from '@/components/news/client';
import { AdSlot, SectionBlock, SectionColumn, SectionHeader } from '@/components/news/Blocks';
import { cx } from '@trieagle/ui';
import { FeatureStory, OverlayStory, TextStory, ThumbStory } from '@/components/news/Story';
import { getPublic, type Ad, type Card, type Home, type Section } from '@/lib/site';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (edition preference); the API caches the assembled homepage for 30 s. */
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const lang = parseLang((await params).lang) ?? 'en';
  return {
    title: { absolute: lang === 'hi' ? 'Trieagle Times — ताज़ा ख़बरें, अन्वेषण और विश्लेषण' : 'Trieagle Times — Latest News, Investigation & Analysis' },
    alternates: { canonical: `/${lang}`, languages: { en: '/en', hi: '/hi', 'x-default': '/en' }, types: { 'application/rss+xml': `/${lang}/rss.xml` } },
  };
}

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export default async function HomePage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ edition?: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const q = await searchParams;
  const cookieEdition = (await cookies()).get('tt_edition')?.value;
  const editionSlug = (q.edition ?? cookieEdition ?? '').replace(/[^a-z0-9-]/g, '').slice(0, 60) || undefined;
  const home = await getPublic<Home>(`/home/${lang}${editionSlug ? `?edition=${editionSlug}` : ''}`, { noStore: true }).catch(() => null);
  const ui = t(lang).ui;

  if (!home || (!home.lead && home.latest.length === 0)) {
    return (
      <Shell lang={lang} active="home" edition={editionSlug} editions={home?.editions}>
        {home && <LiveStrip home={home} lang={lang} />}
        <section className="grid gap-10 border-b border-border py-16 md:grid-cols-[1fr_2fr]">
          <SectionLabel>{lang === 'hi' ? 'आज' : 'Today'}</SectionLabel>
          <div>
            <h1 className="font-serif text-[34px] font-bold leading-[1.15] md:text-[44px]">{t(lang).emptyTitle}</h1>
            <p className="mt-4 max-w-xl font-serif text-[18px] leading-relaxed text-ink-2">{home ? t(lang).emptyBody : t(lang).careers.unavailable}</p>
          </div>
        </section>
      </Shell>
    );
  }

  const ads = (slot: string) => home.ads.filter((a) => a.slot === slot);
  const between = ads('home-between-sections');
  const adAt = (list: Ad[], i: number) => (list.length ? list[i % list.length] : undefined);

  return (
    <Shell lang={lang} active="home" edition={home.edition?.slug ?? editionSlug} editions={home.editions}>
      <h1 className="sr-only">{lang === 'hi' ? 'Trieagle Times — मुख पृष्ठ' : 'Trieagle Times — Home'}</h1>
      {/* Who publishes this site, with its logo (search engines show it next to results). */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'NewsMediaOrganization',
            name: 'Trieagle Times',
            url: SITE,
            logo: { '@type': 'ImageObject', url: `${SITE}/brand/trieagle-times-logo-white-bg.png`, width: 2101, height: 395 },
          }),
        }}
      />
      {/* Top banner with optional ads beside it (computers only). Places without an ad take no space. */}
      {(ads('home-top-banner').length > 0 || ads('home-top-left').length > 0 || ads('home-top-right').length > 0) && (
        <div className={cx('mt-4 items-center justify-center gap-6', ads('home-top-banner').length ? 'flex' : 'hidden lg:flex')}>
          <AdSlot ad={adAt(ads('home-top-left'), 0)} lang={lang} className="hidden lg:flex" />
          <AdSlot ad={adAt(ads('home-top-banner'), 0)} lang={lang} className="min-w-0" />
          <AdSlot ad={adAt(ads('home-top-right'), 0)} lang={lang} className="hidden lg:flex" />
        </div>
      )}

      <LiveStrip home={home} lang={lang} />
      {(home.breaking.length > 0 || home.latest.length > 0 || home.trending.length > 0) && (
        <div className="mt-4 space-y-2">
          <Ticker label={home.breaking.length ? ui.breaking : lang === 'hi' ? 'ताज़ा' : 'Latest'} items={(home.breaking.length ? home.breaking : home.latest.slice(0, 8)).map((c) => ({ href: c.path, text: c.headline }))} />
          {home.trending.length > 0 && (
            <nav aria-label={ui.trending} className="flex items-center gap-2 overflow-x-auto py-1 text-[13px] [scrollbar-width:none]">
              <span className="flex shrink-0 items-center gap-1.5 font-bold uppercase tracking-wider text-brand-red-fg">
                <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></svg>
                {ui.trending}
              </span>
              {home.trending.map((tp) => (
                <Link key={tp.href} href={tp.href} className="shrink-0 rounded-full border border-border bg-paper px-3.5 py-1 font-medium shadow-[0_1px_0_rgb(0_0_0/0.03)] transition-colors hover:border-brand-red hover:bg-brand-red hover:text-white">
                  #{tp.label}
                </Link>
              ))}
            </nav>
          )}
        </div>
      )}

      {/* Hero: the day's lead over its photograph, two more top stories, and the numbered top list — on a navy band. */}
      <section aria-label={lang === 'hi' ? 'मुख्य ख़बरें' : 'Top stories'} className="tt-hero relative mt-5 -mx-4 px-4 py-6 lg:-mx-6 lg:rounded-md lg:px-6">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div className="space-y-5">
            {home.lead && <OverlayStory card={home.lead} lang={lang} size="xl" priority />}
            {home.supporting.length > 0 && (
              <div className="grid gap-5 sm:grid-cols-2">
                {home.supporting.slice(0, 2).map((c) => <OverlayStory key={c.id} card={c} lang={lang} size="md" />)}
              </div>
            )}
          </div>
          <aside className="rounded-md bg-paper p-5 shadow-[0_10px_30px_rgb(0_0_0/0.25)]">
            <h2 className="mb-4 flex items-center gap-2.5 border-b-2 border-brand-red pb-2 font-serif text-[20px] font-bold">
              <span aria-hidden className="tt-pulse h-2.5 w-2.5 rounded-full bg-brand-red" />
              {lang === 'hi' ? 'शीर्ष ख़बरें' : 'Top stories'}
            </h2>
            <ol className="space-y-3.5">
              {[...home.supporting.slice(2), ...home.latest]
                .filter((c, i, all) => c.id !== home.lead?.id && !home.supporting.slice(0, 2).some((x) => x.id === c.id) && all.findIndex((x) => x.id === c.id) === i)
                .slice(0, 6)
                .map((c, i) => (
                <li key={c.id} className="border-b border-border pb-3 last:border-0 last:pb-0">
                  {i === 0 && c.image ? <ThumbStory card={c} lang={lang} /> : <TextStory card={c} lang={lang} index={i + 1} />}
                </li>
              ))}
            </ol>
            <Link href={`/${lang}/latest`} className="mt-4 inline-flex items-center gap-1 rounded-full bg-brand-navy px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-brand-red">{ui.latest} →</Link>
          </aside>
        </div>
      </section>

      {home.popular.length > 0 && (
        <section aria-label={ui.popular} className="tt-panel mt-6">
          <h2 className="mb-3 font-serif text-[18px] font-bold">{ui.popular}</h2>
          <ol className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-5">
            {home.popular.slice(0, 5).map((c, i) => <li key={c.id}><TextStory card={c} lang={lang} index={i + 1} showTime={false} /></li>)}
          </ol>
        </section>
      )}

      <div className="mt-6 max-w-[560px] empty:hidden"><PollWidget lang={lang} /></div>

      <AdSlot ad={adAt(ads('sidebar'), 0)} lang={lang} className="mt-6" />

      {home.specialCoverage.length > 0 && (
        <section aria-labelledby="special" className="mt-10 border-y-2 border-brand-red bg-warm px-4 py-6 lg:px-6">
          <div id="special">
            <SectionHeader title={ui.specialCoverage} lang={lang} />
          </div>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {home.specialCoverage.slice(0, 4).map((c) => (
              <FeatureStory key={c.id} card={c} lang={lang} ratio="16/10" />
            ))}
          </div>
        </section>
      )}

      <AdSlot ad={adAt(ads('in-feed'), 0)} lang={lang} className="mt-10" />

      <div className="mt-8 space-y-6">
        {sectionRows(home.sections).map((row, i) => {
          const ad = i % 3 === 2 ? <AdSlot ad={adAt(between, Math.floor(i / 3))} lang={lang} /> : null;
          if (row.kind === 'columns')
            return (
              <Fragment key={row.items.map((x) => x.id).join('-')}>
                <div className={cx('grid gap-6 md:grid-cols-2', row.items.length === 3 && 'lg:grid-cols-3', row.items.length === 2 && 'lg:grid-cols-2')}>
                  {row.items.map((x) => (
                    <SectionColumn key={x.id} s={x} lang={lang} />
                  ))}
                </div>
                {ad}
              </Fragment>
            );
          const s = row.section;
          const dark = /\/investigation$/.test(s.viewAll);
          return (
            <Fragment key={s.id}>
              <div className={cx(dark ? 'tt-dark -mx-4 px-4 py-9 lg:mx-0 lg:rounded-md lg:px-8' : s.type === 'VIDEOS' || s.type === 'OPINION' ? '' : 'tt-panel')}>
                <SectionBlock s={s} lang={lang} currentEdition={home.edition?.slug} tone={dark ? 'dark' : 'light'} />
              </div>
              {ad}
            </Fragment>
          );
        })}
      </div>

      <AdSlot ad={adAt(ads('footer'), 0)} lang={lang} className="mt-12" />
    </Shell>
  );
}

type ColumnSection = { id: string; title: string; viewAll: string; items: Card[] };
type Row = { kind: 'full'; section: Section } | { kind: 'columns'; items: ColumnSection[] };

/** Short sections (one or two stories) sit side by side in rows of up to three, in their original order. */
function sectionRows(sections: Section[]): Row[] {
  const compact = (s: Section): s is Section & ColumnSection =>
    (s.type === 'CATEGORY' || s.type === 'STATE' || s.type === 'TAG') && s.layout !== 'grid' && s.items.length > 0 && s.items.length <= 2 && !/\/investigation$/.test(s.viewAll); // Investigation keeps its own dark band
  const rows: Row[] = [];
  let run: ColumnSection[] = [];
  const flush = () => {
    if (run.length === 1) rows.push({ kind: 'full', section: run[0] as Section });
    else if (run.length) {
      // Rows of three; a remainder of one becomes two rows of two (never a lone column).
      const sizes: number[] = [];
      let left = run.length;
      while (left > 0) {
        const n = left === 4 ? 2 : Math.min(3, left);
        sizes.push(n);
        left -= n;
      }
      let at = 0;
      for (const n of sizes) rows.push({ kind: 'columns', items: run.slice(at, (at += n)) });
    }
    run = [];
  };
  for (const s of sections) {
    if (compact(s)) run.push(s);
    else {
      flush();
      rows.push({ kind: 'full', section: s });
    }
  }
  flush();
  return rows;
}

/** Running live blogs, shown above everything else (also on a homepage with no stories yet). */
function LiveStrip({ home, lang }: { home: Home; lang: 'en' | 'hi' }) {
  return (
    <>
      {home.live && home.live.length > 0 && (
        <div className="mt-4 space-y-2" data-testid="home-live">
          {home.live.map((b) => (
            <Link key={b.slug} href={b.path} className="group flex items-center gap-3 border-l-4 border-brand-red bg-danger-tint px-4 py-2.5">
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-sm bg-brand-red px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white"><span aria-hidden className="tt-pulse h-1.5 w-1.5 rounded-full bg-white" />{lang === 'hi' ? 'लाइव' : 'Live'}</span>
              <span className="min-w-0 truncate font-serif text-[17px] font-bold group-hover:underline">{b.title}</span>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
