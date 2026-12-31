import Link from 'next/link';
import { phoneSizes } from '@/lib/image-sizes';
import type { LanguageCode } from '@trieagle/shared';
import { cx } from '@trieagle/ui';
import type { Ad, Card, GalleryCard, Section, VideoCard } from '@/lib/site';
import { duration } from '@/lib/format';
import { t } from '@/lib/i18n';
import { AdTrack } from './client';
import { FeatureStory, HorizontalStory, Kicker, Meta, Picture, TextStory, ThumbStory, accentFor } from './Story';
import { Watermark } from '@/components/news/Watermark';

export function SectionHeader({ title, href, lang, tone = 'light', as: Tag = 'h2' }: { title: string; href?: string; lang: LanguageCode; tone?: 'light' | 'dark'; as?: 'h1' | 'h2' }) {
  const slug = href?.split('/')[2]?.split('?')[0];
  const accent = tone === 'dark' ? '#c60202' : slug && accentFor(slug) !== '#c60202' ? accentFor(slug) : null;
  return (
    <div className={cx('mb-5 flex items-end justify-between gap-3 border-b-2', tone === 'dark' ? 'border-white/30' : 'border-brand-navy-fg')}>
      <Tag
        style={accent && tone !== 'dark' ? { background: accent } : undefined}
        className={cx(
          'relative -mb-[2px] inline-flex items-center gap-2.5 py-1.5 pl-3.5 pr-5 font-serif font-bold text-white',
          '[clip-path:polygon(0_0,calc(100%-12px)_0,100%_100%,0_100%)]',
          tone === 'dark' ? 'bg-brand-red' : accent ? '' : 'bg-brand-navy',
          lang === 'hi' ? 'text-[21px] leading-[1.35]' : 'text-[20px] leading-tight',
        )}
      >
        <span aria-hidden className={cx('inline-block h-4 w-1', tone === 'dark' ? 'bg-white' : 'bg-brand-red')} />
        {title}
      </Tag>
      {href && (
        <Link href={href} className={cx('group/va mb-1.5 inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold', tone === 'dark' ? 'text-white/90 hover:text-white' : 'text-brand-red-fg hover:text-brand-navy-fg')}>
          {t(lang).ui.viewAll}
          <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="transition-transform group-hover/va:translate-x-0.5"><path d="M9 6l6 6-6 6" /></svg>
        </Link>
      )}
    </div>
  );
}

/**
 * A short section as one column: photo story on top, the rest as headlines.
 * Several of these sit side by side so young sections never leave a half-empty row.
 */
export function SectionColumn({ s, lang }: { s: { id: string; title: string; viewAll: string; items: Card[] }; lang: LanguageCode }) {
  const [first, ...rest] = s.items;
  if (!first) return null;
  return (
    <section aria-labelledby={`s-${s.id}`} className="tt-panel min-w-0">
      <div id={`s-${s.id}`}>
        <SectionHeader title={s.title} href={s.viewAll} lang={lang} />
      </div>
      <FeatureStory card={first} lang={lang} ratio="16/10" showSummary />
      {rest.length > 0 && (
        <ul className="mt-4 space-y-3 border-t border-border pt-3">
          {rest.map((c) => (
            <li key={c.id} className="flex gap-2">
              <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 bg-brand-red" />
              <TextStory card={c} lang={lang} showTime={false} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Advertisement slot: always labelled, never mistaken for news. Renders nothing when unsold. */
export function AdSlot({ ad, lang, className }: { ad?: Ad; lang: LanguageCode; className?: string }) {
  if (!ad) return null;
  // Banners stay modest (at most 130 px tall and 728 px wide on a computer, smaller on phones); only the side-column
  // places allow a tall ad (300 × 600). The ad is scaled evenly, never stretched or cropped.
  const side = ad.slot === 'sidebar' || ad.slot === 'article-sidebar';
  const beside = ad.slot === 'home-top-left' || ad.slot === 'home-top-right';
  const size = side ? 'max-h-[600px] max-w-[300px]' : beside ? 'max-h-[130px] max-w-[240px]' : 'max-h-[90px] max-w-full sm:max-h-[110px] sm:max-w-[600px] lg:max-h-[130px] lg:max-w-[728px]';
  const img = <img src={ad.image} srcSet={ad.srcset ?? undefined} sizes={side ? '300px' : beside ? '240px' : phoneSizes('(min-width:1024px) 728px, (min-width:640px) 600px, 100vw')} alt={`${t(lang).ui.advertisement}: ${ad.advertiser}`} width={ad.width ?? undefined} height={ad.height ?? undefined} loading="lazy" className={cx('block h-auto w-auto rounded-[6px] object-contain', size)} />;
  return (
    // No full-width band: the ad sits as a compact framed card exactly its own size, centred, with a
    // small label under its corner, so the page around it stays open and clean.
    <aside aria-label={t(lang).ui.advertisement} className={cx('flex justify-center', className)} data-ad-slot={ad.slot}>
      <figure className="inline-block max-w-full">
        <AdTrack bookingId={ad.bookingId} lang={lang}>
          <span className="block overflow-hidden rounded-[8px] bg-white p-1 shadow-[0_1px_3px_rgba(1,28,52,0.08),0_6px_18px_-8px_rgba(1,28,52,0.18)] ring-1 ring-border transition-shadow hover:shadow-[0_2px_6px_rgba(1,28,52,0.1),0_10px_24px_-8px_rgba(1,28,52,0.25)]">
            {ad.clickUrl ? (
              <a href={ad.clickUrl} target="_blank" rel="sponsored noopener noreferrer">
                {img}
              </a>
            ) : (
              img
            )}
          </span>
        </AdTrack>
        <figcaption className="mt-1 text-right text-[9.5px] font-semibold uppercase tracking-[0.16em] text-ink-2/80">
          {t(lang).ui.advertisement}
        </figcaption>
      </figure>
    </aside>
  );
}

function PlayBadge({ d }: { d: string | null }) {
  return (
    <span className="absolute bottom-2 left-2 flex items-center gap-1.5 bg-shade/85 px-2 py-1 text-[11px] font-semibold text-white">
      <svg aria-hidden width="10" height="10" viewBox="0 0 10 10"><path d="M2 1l7 4-7 4z" fill="currentColor" /></svg>
      {d}
    </span>
  );
}

export function VideoTile({ v, large, tone = 'light' }: { v: VideoCard; large?: boolean; tone?: 'light' | 'dark' }) {
  return (
    <Link href={v.path} className="group block">
      <span className="tt-wm-box relative block overflow-hidden bg-shade" style={{ aspectRatio: '16/9' }}>
        {v.thumbnail && <Watermark />}
        {v.thumbnail && <img src={v.thumbnail} srcSet={v.thumbnailSrcset ?? undefined} sizes={large ? '(min-width:1024px) 760px, 100vw' : '(min-width:1024px) 400px, (min-width:640px) 50vw, 100vw'} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover transition-opacity group-hover:opacity-90" />}
        <PlayBadge d={duration(v.durationSec)} />
      </span>
      <h3 className={cx('mt-2 font-serif font-semibold group-hover:underline', large ? 'text-[22px] leading-snug' : 'text-[15.5px] leading-snug', tone === 'dark' ? 'text-white' : 'text-ink')}>{v.title}</h3>
    </Link>
  );
}

export function ShortTile({ v }: { v: VideoCard }) {
  return (
    <Link href={`/${v.path.split('/')[1]}/shorts?start=${encodeURIComponent(v.slug)}`} className="group block w-[150px] shrink-0 snap-start sm:w-[168px]">
      <span className="tt-wm-box relative block overflow-hidden bg-shade" style={{ aspectRatio: '9/16' }}>
        {v.thumbnail && <Watermark top />}
        {v.thumbnail && <img src={v.thumbnail} srcSet={v.thumbnailSrcset ?? undefined} sizes="168px" alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />}
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/90 to-transparent p-2.5 pt-10">
          <span className="line-clamp-3 font-serif text-[14px] font-semibold leading-snug text-white">{v.title}</span>
        </span>
      </span>
    </Link>
  );
}

export function PhotoTile({ g, lang, large }: { g: GalleryCard; lang: LanguageCode; large?: boolean }) {
  return (
    <Link href={g.path} className="group block">
      <span className="relative block">
        <Picture img={g.cover} ratio={large ? '4/3' : '3/2'} markTop />
        <span className="absolute bottom-2 right-2 bg-shade/85 px-2 py-0.5 text-[11px] font-semibold text-white">
          {g.count} {t(lang).ui.photosCount}
        </span>
      </span>
      <h3 className={cx('mt-2 font-serif font-semibold text-ink group-hover:underline', large ? 'text-[21px] leading-snug' : 'text-[15.5px] leading-snug')}>{g.title}</h3>
    </Link>
  );
}

/**
 * Lead story + photo rows + a text column — the standard section block.
 * Adapts to how much is published so a young section never leaves an empty column.
 */
function LeadList({ items, lang }: { items: Card[]; lang: LanguageCode }) {
  const [lead, ...rest] = items;
  if (!lead) return null;
  if (rest.length === 0) return <WideStory card={lead} lang={lang} />;
  if (rest.length <= 2)
    return (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
        <HorizontalStory card={lead} lang={lang} />
        <div className="space-y-4 divide-y divide-border border-border lg:border-l lg:pl-5 [&>*+*]:pt-4">{rest.map((c) => <ThumbStory key={c.id} card={c} lang={lang} />)}</div>
      </div>
    );
  const withText = rest.length > 3;
  return (
    <div className={cx('grid gap-6 md:grid-cols-2', withText ? 'lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_minmax(0,3fr)]' : 'lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]')}>
      <FeatureStory card={lead} lang={lang} ratio="3/2" showSummary />
      <div className="space-y-4 divide-y divide-border [&>*+*]:pt-4">
        {rest.slice(0, 3).map((c) => (
          <ThumbStory key={c.id} card={c} lang={lang} />
        ))}
      </div>
      {withText && (
        <div className="space-y-3.5 border-border md:col-span-2 lg:col-span-1 lg:border-l lg:pl-5">
          {rest.slice(3).map((c) => (
            <TextStory key={c.id} card={c} lang={lang} />
          ))}
        </div>
      )}
    </div>
  );
}

/** A single story across the full width: a compact photo-beside-headline card (never a giant empty photo). */
function WideStory({ card, lang }: { card: Card; lang: LanguageCode }) {
  return <HorizontalStory card={card} lang={lang} />;
}

function Grid({ items, lang }: { items: Card[]; lang: LanguageCode }) {
  const withImg = items.filter((c) => c.image);
  const text = items.filter((c) => !c.image);
  return (
    <div className="space-y-5">
      <div className={cx('grid gap-6 sm:grid-cols-2', ['lg:grid-cols-2', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4'][Math.min(withImg.length, 4) - 1])}>
        {withImg.slice(0, 4).map((c) => (
          <FeatureStory key={c.id} card={c} lang={lang} ratio={withImg.length <= 2 ? '16/9' : '16/10'} showSummary={withImg.length <= 2} />
        ))}
      </div>
      {text.length + withImg.slice(4).length > 0 && (
        <ul className="grid gap-x-8 gap-y-3 border-t border-border pt-4 md:grid-cols-2">
          {[...withImg.slice(4), ...text].map((c) => (
            <li key={c.id} className="flex gap-2">
              <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 bg-brand-red" />
              <TextStory card={c} lang={lang} showTime={false} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Topic buttons for the IPR desk: site search within the section. */
const DESK_TOPICS: Record<string, { en: string; hi: string; q: { en: string; hi: string } }[]> = {
  ipr: [
    { en: 'Trademark', hi: 'ट्रेडमार्क', q: { en: 'trademark', hi: 'ट्रेडमार्क' } },
    { en: 'Patent', hi: 'पेटेंट', q: { en: 'patent', hi: 'पेटेंट' } },
    { en: 'Copyright & piracy', hi: 'कॉपीराइट और पायरेसी', q: { en: 'copyright', hi: 'कॉपीराइट' } },
    { en: 'Counterfeit', hi: 'नकली सामान', q: { en: 'counterfeit', hi: 'नकली' } },
    { en: 'GI tags', hi: 'जीआई टैग', q: { en: 'geographical indication', hi: 'भौगोलिक संकेत' } },
  ],
};

/**
 * The big section ("desk" layout, used for IPR): lead + four photo stories, a row of four more,
 * then a two-column headline list — about 16 stories — with topic buttons under the title.
 */
function Desk({ items, lang, slug }: { items: Card[]; lang: LanguageCode; slug?: string }) {
  const topics = slug ? DESK_TOPICS[slug] : undefined;
  const [lead, ...rest] = items;
  if (!lead) return null;
  const side = rest.slice(0, 4);
  const row = rest.slice(4, 8).filter((c) => c.image);
  const list = [...rest.slice(4, 8).filter((c) => !c.image), ...rest.slice(8)];
  return (
    <div className="space-y-6" data-testid="section-desk">
      {topics && (
        <nav aria-label={lang === 'hi' ? 'विषय' : 'Topics'} className="-mt-2 flex flex-wrap gap-2">
          {topics.map((tp) => (
            <Link key={tp.en} href={`/${lang}/search?${new URLSearchParams({ q: tp.q[lang === 'hi' ? 'hi' : 'en'], section: slug! }).toString()}`} className="rounded-full border border-border bg-paper px-3 py-1 text-[13px] font-semibold text-ink hover:border-brand-red hover:text-brand-red-fg">
              {lang === 'hi' ? tp.hi : tp.en}
            </Link>
          ))}
        </nav>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <FeatureStory card={lead} lang={lang} ratio="16/10" showSummary />
        <div className="space-y-4 divide-y divide-border [&>*+*]:pt-4">{side.map((c) => <ThumbStory key={c.id} card={c} lang={lang} />)}</div>
      </div>
      {row.length > 0 && (
        <div className="grid gap-6 border-t border-border pt-5 sm:grid-cols-2 lg:grid-cols-4">
          {row.map((c) => <FeatureStory key={c.id} card={c} lang={lang} ratio="16/10" />)}
        </div>
      )}
      {list.length > 0 && (
        <ul className="grid gap-x-8 gap-y-3 border-t border-border pt-4 md:grid-cols-2">
          {list.map((c) => (
            <li key={c.id} className="flex gap-2">
              <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 bg-brand-red" />
              <TextStory card={c} lang={lang} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SectionBlock({ s, lang, currentEdition, tone = 'light' }: { s: Section; lang: LanguageCode; currentEdition?: string; tone?: 'light' | 'dark' }) {
  const d = t(lang).ui;
  switch (s.type) {
    case 'VIDEOS': {
      const [first, ...rest] = s.items;
      if (!first) return null;
      return (
        <section aria-labelledby={`s-${s.id}`} className="-mx-4 bg-brand-navy px-4 py-8 lg:-mx-6 lg:px-6">
          <div id={`s-${s.id}`}>
            <SectionHeader title={s.title} href={s.viewAll} lang={lang} tone="dark" />
          </div>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <VideoTile v={first} large tone="dark" />
            <div className="grid grid-cols-2 gap-4">
              {rest.slice(0, 4).map((v) => (
                <VideoTile key={v.slug} v={v} tone="dark" />
              ))}
            </div>
          </div>
        </section>
      );
    }
    case 'SHORT_VIDEOS':
      return (
        <section aria-labelledby={`s-${s.id}`}>
          <div id={`s-${s.id}`}>
            <SectionHeader title={s.title} href={`/${lang}/shorts`} lang={lang} />
          </div>
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 lg:mx-0 lg:px-0" tabIndex={0} aria-label={s.title}>
            {s.items.map((v) => (
              <ShortTile key={v.slug} v={v} />
            ))}
          </div>
        </section>
      );
    case 'PHOTOS': {
      const [first, ...rest] = s.items;
      if (!first) return null;
      return (
        <section aria-labelledby={`s-${s.id}`}>
          <div id={`s-${s.id}`}>
            <SectionHeader title={s.title} href={s.viewAll} lang={lang} />
          </div>
          <div className={cx('grid gap-6', rest.length ? 'lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)]' : 'md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-center')}>
            <PhotoTile g={first} lang={lang} large />
            {!rest.length && first.summary && <p className="self-center font-serif text-[17px] leading-relaxed text-ink-2">{first.summary}</p>}
            <div className={cx('grid grid-cols-2 gap-4', !rest.length && 'hidden')}>
              {rest.slice(0, 4).map((g) => (
                <PhotoTile key={g.slug} g={g} lang={lang} />
              ))}
            </div>
          </div>
        </section>
      );
    }
    case 'REGIONAL':
      return (
        <section aria-labelledby={`s-${s.id}`}>
          <div id={`s-${s.id}`}>
            <SectionHeader title={s.title} href={s.viewAll} lang={lang} />
          </div>
          <nav aria-label={d.chooseEdition} className="-mt-1 mb-4 flex flex-wrap gap-2">
            {s.editions.map((e) => (
              <Link
                key={e.slug}
                href={`/${lang}?edition=${e.slug}#s-${s.id}`}
                aria-current={e.slug === (currentEdition ?? s.edition.slug) ? 'true' : undefined}
                className={cx('border px-3 py-1 text-[13px] font-medium', e.slug === s.edition.slug ? 'border-brand-navy-fg bg-brand-navy text-white' : 'border-border hover:border-ink-2')}
              >
                {e.name}
              </Link>
            ))}
          </nav>
          {s.items.length ? <LeadList items={s.items} lang={lang} /> : <p className="text-[14px] text-ink-2">{d.noStories}</p>}
        </section>
      );
    case 'OPINION':
      return (
        <section aria-labelledby={`s-${s.id}`} className="border-y-4 border-double border-brand-navy-fg/70 bg-warm px-4 py-7 shadow-[0_0_0_100vmax_#fbf8f1] [clip-path:inset(0_-100vmax)] lg:px-0">
          <div id={`s-${s.id}`}>
            <SectionHeader title={s.title} href={s.viewAll} lang={lang} />
          </div>
          <ul className="grid gap-8 md:grid-cols-2 lg:grid-cols-4">
            {s.items.map((c) => (
              <li key={c.id} className="relative border-t-2 border-brand-red pt-4">
                <span aria-hidden className="absolute -top-1 right-0 font-serif text-[64px] leading-none text-brand-red-fg/15">“</span>
                <Link href={c.path} className="group block">
                  <p className="text-[12.5px] font-bold uppercase tracking-[0.12em] text-brand-navy-fg">{c.byline ?? (lang === 'hi' ? 'संपादकीय' : 'Editorial')}</p>
                  <h3 className={cx('mt-2 font-serif font-semibold italic text-ink group-hover:underline', lang === 'hi' ? 'text-[19px] not-italic leading-[1.45]' : 'text-[19px] leading-snug')}>{c.headline}</h3>
                  {c.summary && <p className="mt-2 line-clamp-3 text-[14px] leading-relaxed text-ink-2">{c.summary}</p>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      );
    case 'LATEST':
      return (
        <section aria-labelledby={`s-${s.id}`}>
          <div id={`s-${s.id}`}>
            <SectionHeader title={s.title} href={s.viewAll} lang={lang} />
          </div>
          <ol className="grid gap-x-8 gap-y-4 md:grid-cols-2 lg:grid-cols-3">
            {s.items.slice(0, 9).map((c, i) => (
              <li key={c.id}>
                <TextStory card={c} lang={lang} index={i + 1} />
              </li>
            ))}
          </ol>
        </section>
      );
    default:
      return (
        <section aria-labelledby={`s-${s.id}`}>
          <div id={`s-${s.id}`}>
            <SectionHeader title={s.title} href={s.viewAll} lang={lang} tone={tone} />
          </div>
          {s.layout === 'desk' ? <Desk items={s.items} lang={lang} slug={'slug' in s ? s.slug : undefined} /> : s.layout === 'grid' || s.type === 'BIG_NEWS' ? <Grid items={s.items} lang={lang} /> : <LeadList items={s.items} lang={lang} />}
        </section>
      );
  }
}
