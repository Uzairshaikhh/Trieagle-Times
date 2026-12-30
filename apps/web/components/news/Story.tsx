import Link from 'next/link';
import type { LanguageCode } from '@trieagle/shared';
import { cx } from '@trieagle/ui';
import { phoneSizes, type Card, type Img } from '@/lib/site';
import { cardDate } from '@/lib/format';
import { t } from '@/lib/i18n';
import { Watermark } from '@/components/news/Watermark';

/** Fixed-ratio image box: never stretches, crops with object-cover, lazy unless `priority`. */
export function Picture({ img, ratio = '16/9', priority, sizes, className, useThumb, markTop }: { img: Img | null; ratio?: string; priority?: boolean; sizes?: string; className?: string; useThumb?: boolean; markTop?: boolean }) {
  return (
    <span className={cx('tt-wm-box relative block overflow-hidden bg-neutral-50', className)} style={{ aspectRatio: ratio }}>
      {img && (
        <img
          src={useThumb && img.thumb ? img.thumb : img.url}
          srcSet={!useThumb && img.srcset ? img.srcset : undefined}
          alt={img.alt}
          width={img.width ?? undefined}
          height={img.height ?? undefined}
          sizes={img.srcset ? phoneSizes(sizes ?? '(min-width:1024px) 60vw, 100vw') : sizes}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          className="tt-zoom absolute inset-0 h-full w-full object-cover"
          style={img.focal ? { objectPosition: `${Math.round(img.focal.x * 100)}% ${Math.round(img.focal.y * 100)}%` } : undefined}
        />
      )}
      {img && <Watermark top={markTop} />}
    </span>
  );
}

/** Category label printed on a photograph (lead and featured cards). */
export function Chip({ card, lang, className }: { card: Card; lang: LanguageCode; className?: string }) {
  const label = card.sponsored ?? (card.isBreaking ? t(lang).ui.breaking : card.section.name);
  return (
    <span className={cx('kicker inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-white shadow-sm', card.sponsored ? 'bg-[#7a5c2e]' : card.isBreaking ? 'bg-brand-red' : '', className)} style={!card.sponsored && !card.isBreaking ? { background: accentFor(card.section.slug) } : undefined}>
      {card.isBreaking && !card.sponsored && <span aria-hidden className="tt-pulse h-1.5 w-1.5 rounded-full bg-white" />}
      {label}
    </span>
  );
}

export function Kicker({ card, lang }: { card: Card; lang: LanguageCode }) {
  if (card.sponsored) return <span className="kicker text-gold-ink">{card.sponsored}</span>;
  return <span className="kicker tt-accent" style={{ '--tt-accent': card.isBreaking ? '#c60202' : accentFor(card.section.slug) } as React.CSSProperties}>{card.isBreaking ? t(lang).ui.breaking : card.section.name}</span>;
}

/** Paid content is always labelled where it appears, including compact lists (ASCI). */
function SponsorTag({ card }: { card: Card }) {
  return card.sponsored ? <span className="mb-0.5 block text-[10.5px] font-semibold uppercase tracking-[0.12em] text-gold-ink">{card.sponsored}</span> : null;
}

export function Meta({ card, lang, className }: { card: Card; lang: LanguageCode; className?: string }) {
  return (
    <p className={cx('text-[12px] text-ink-2', className)}>
      {card.byline && <span>{card.byline} · </span>}
      <time dateTime={card.publishedAt ?? undefined}>{cardDate(card.publishedAt, lang)}</time>
    </p>
  );
}

/** The day's lead: big photograph, strong headline, standfirst. */
export function LeadStory({ card, lang }: { card: Card; lang: LanguageCode }) {
  return (
    <article className="group">
      <Link href={card.path} className="block">
        {card.image && (
          <span className="relative block">
            <Picture img={card.image} ratio="3/2" priority sizes="(min-width:1024px) 640px, 100vw" />
            <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/35 to-transparent" />
            <Chip card={card} lang={lang} className="absolute left-3 top-3" />
          </span>
        )}
        <div className={cx('border-l-[3px] border-brand-red pl-4', card.image && 'mt-3.5')}>
          {!card.image && <Kicker card={card} lang={lang} />}
          <h2 className={cx('mt-1 font-serif font-bold text-ink group-hover:underline decoration-1 underline-offset-4', lang === 'hi' ? 'text-[30px] leading-[1.32] md:text-[36px]' : 'text-[30px] leading-[1.1] md:text-[40px]')}>{card.headline}</h2>
          {card.summary && <p className={cx('mt-2 font-serif text-ink-2', lang === 'hi' ? 'text-[18px] leading-[1.6]' : 'text-[18px] leading-[1.5]')}>{card.summary}</p>}
        </div>
      </Link>
      <Meta card={card} lang={lang} className="mt-2 pl-[19px]" />
    </article>
  );
}

/** Image on top, medium headline. */
export function FeatureStory({ card, lang, ratio = '16/9', showSummary }: { card: Card; lang: LanguageCode; ratio?: string; showSummary?: boolean }) {
  return (
    <article className="group">
      <Link href={card.path} className="block">
        {card.image && <Picture img={card.image} ratio={ratio} sizes="(min-width:1024px) 400px, 100vw" />}
        <div className={card.image ? 'mt-2.5' : ''}>
          <Kicker card={card} lang={lang} />
          <h3 className={cx('mt-0.5 font-serif font-bold text-ink group-hover:underline decoration-1 underline-offset-2', lang === 'hi' ? 'text-[20px] leading-[1.4]' : 'text-[20px] leading-[1.2]')}>{card.headline}</h3>
          {showSummary && card.summary && <p className="mt-1.5 line-clamp-3 text-[14.5px] leading-relaxed text-ink-2">{card.summary}</p>}
        </div>
      </Link>
      <Meta card={card} lang={lang} className="mt-1.5" />
    </article>
  );
}

/** Compact row: headline left, small photo right. */
export function ThumbStory({ card, lang }: { card: Card; lang: LanguageCode }) {
  return (
    <article className="group">
      <Link href={card.path} className="flex gap-3">
        <div className="min-w-0 flex-1">
          <SponsorTag card={card} />
          <h3 className={cx('font-serif font-semibold text-ink group-hover:underline decoration-1 underline-offset-2', lang === 'hi' ? 'text-[16.5px] leading-[1.45]' : 'text-[16px] leading-[1.3]')}>{card.headline}</h3>
          <Meta card={card} lang={lang} className="mt-1" />
        </div>
        {card.image && <Picture img={card.image} ratio="4/3" useThumb className="w-[104px] shrink-0 sm:w-[120px]" />}
      </Link>
    </article>
  );
}

/** Headline only (lists, rails). */
export function TextStory({ card, lang, index, showTime = true }: { card: Card; lang: LanguageCode; index?: number; showTime?: boolean }) {
  return (
    <article className="group flex gap-3">
      {index !== undefined && <span className="w-6 shrink-0 font-serif text-[22px] font-bold leading-none text-brand-red-fg/80 tabular-nums">{index}</span>}
      <div className="min-w-0">
        <SponsorTag card={card} />
        <Link href={card.path} className={cx('font-serif font-semibold text-ink group-hover:underline decoration-1 underline-offset-2', lang === 'hi' ? 'text-[16px] leading-[1.5]' : 'text-[15.5px] leading-[1.35]')}>
          {card.headline}
        </Link>
        {showTime && (
          <p className="mt-0.5 text-[12px] text-ink-2">
            <time dateTime={card.publishedAt ?? undefined}>{cardDate(card.publishedAt, lang)}</time>
          </p>
        )}
      </div>
    </article>
  );
}

/** Wide listing row used on section, topic and search pages. */
export function ListStory({ card, lang, priority }: { card: Card; lang: LanguageCode; priority?: boolean }) {
  return (
    <article className="group border-b border-border py-5 first:pt-0">
      <Link href={card.path} className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_240px]">
        <div className="order-2 sm:order-1">
          <Kicker card={card} lang={lang} />
          <h2 className={cx('mt-1 font-serif font-bold text-ink group-hover:underline decoration-1 underline-offset-2', lang === 'hi' ? 'text-[22px] leading-[1.4]' : 'text-[22px] leading-[1.2]')}>{card.headline}</h2>
          {card.summary && <p className="mt-1.5 line-clamp-2 text-[15px] leading-relaxed text-ink-2">{card.summary}</p>}
          <Meta card={card} lang={lang} className="mt-2" />
        </div>
        {card.image && <Picture img={card.image} ratio="16/10" priority={priority} className="order-1 sm:order-2" sizes="(min-width:640px) 240px, 100vw" />}
      </Link>
    </article>
  );
}

/** Section accent colours (identity per desk; text stays in ink for contrast). */
export const SECTION_ACCENT: Record<string, string> = {
  national: '#c60202', politics: '#b3123b', maharashtra: '#d9480f', world: '#0b6e99', business: '#1d7a46', legal: '#5b3fa3',
  investigation: '#011c34', technology: '#0e7c86', sports: '#e8590c', entertainment: '#c2255c', lifestyle: '#ae3ec9', education: '#1971c2',
  state: '#2f9e44', city: '#f08c00', opinion: '#7a5c2e', health: '#0ca678',
};
export const accentFor = (slug?: string | null) => (slug && SECTION_ACCENT[slug]) || '#c60202';

/** Headline over the photograph (hero cards). */
export function OverlayStory({ card, lang, size = 'lg', priority }: { card: Card; lang: LanguageCode; size?: 'xl' | 'lg' | 'md'; priority?: boolean }) {
  const Heading = size === 'xl' ? 'h2' : 'h3';
  return (
    <article className="group relative overflow-hidden rounded-md bg-shade">
      <Link href={card.path} className="block">
        <Picture img={card.image} ratio={size === 'xl' ? '16/10' : '16/10'} priority={priority} sizes={size === 'xl' ? '(min-width:1024px) 760px, 100vw' : '(min-width:1024px) 380px, 100vw'} />
        <span aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent" />
        <span className={cx('absolute inset-x-0 bottom-0 block', size === 'xl' ? 'p-5 md:p-7' : 'p-4')}>
          <Chip card={card} lang={lang} />
          <Heading className={cx('mt-2 block font-serif font-bold text-white drop-shadow group-hover:underline decoration-2 underline-offset-4', size === 'xl' ? (lang === 'hi' ? 'text-[26px] leading-[1.35] md:text-[36px]' : 'text-[28px] leading-[1.1] md:text-[42px]') : size === 'lg' ? (lang === 'hi' ? 'text-[19px] leading-[1.4]' : 'text-[20px] leading-[1.2]') : 'text-[16px] leading-snug')}>
            {card.headline}
          </Heading>
          {size === 'xl' && card.summary && <span className="mt-2 hidden max-w-2xl text-[15px] leading-snug text-white/85 md:block">{card.summary}</span>}
          {card.publishedAt && <time dateTime={card.publishedAt} className="mt-2 block text-[12px] text-white/80">{cardDate(card.publishedAt, lang)}</time>}
        </span>
      </Link>
    </article>
  );
}

/** Photo beside the headline: for sections with only one or two stories. */
export function HorizontalStory({ card, lang }: { card: Card; lang: LanguageCode }) {
  return (
    <article className="group">
      <Link href={card.path} className="grid gap-4 sm:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] sm:items-center">
        {card.image && <Picture img={card.image} ratio="16/10" className="rounded-md" sizes="(min-width:1024px) 420px, 100vw" />}
        <span className="block">
          <Kicker card={card} lang={lang} />
          <h3 className={cx('mt-1 block font-serif font-bold text-ink group-hover:underline decoration-1 underline-offset-2', lang === 'hi' ? 'text-[22px] leading-[1.4]' : 'text-[24px] leading-[1.18]')}>{card.headline}</h3>
          {card.summary && <span className="mt-2 line-clamp-3 block text-[15px] leading-relaxed text-ink-2">{card.summary}</span>}
          <Meta card={card} lang={lang} className="mt-2" />
        </span>
      </Link>
    </article>
  );
}
