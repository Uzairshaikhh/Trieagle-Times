import type { Metadata } from 'next';
import Link from 'next/link';
import { CopyLink } from '@/components/news/client';
import { Comments, PollWidget } from '@/components/news/Engage';
import { AdSlot, VideoTile } from '@/components/news/Blocks';
import { notFound, permanentRedirect } from 'next/navigation';
import { cx } from '@trieagle/ui';
import { Shell } from '@/components/news/Shell';
import { ArticleBody } from '@/components/news/ArticleBody';
import { ListenButton } from '@/components/news/ListenButton';
import { PhotoStrip } from '@/components/news/PhotoStrip';
import { StoryFooter, type StoryFooterData } from '@/components/news/StoryFooter';
import { FeatureStory, Picture } from '@/components/news/Story';
import { getAds, getPublic, type VideoCard, type Card, type Img } from '@/lib/site';
import { longDateTime } from '@/lib/format';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';

interface Article {
  id: string;
  language: 'en' | 'hi';
  slug: string;
  path: string;
  headline: string;
  subheadline: string | null;
  summary: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  body: unknown;
  section: { slug: string; name: string };
  subsection: { slug: string; name: string } | null;
  byline: { slug: string; name: string; designation: string | null } | null;
  image: Img | null;
  caption: string | null;
  credit: string | null;
  publishedAt: string;
  firstPublishedAt: string;
  updatedAt: string;
  isBreaking: boolean;
  sponsored: string | null;
  tags: { slug: string; name: string }[];
  corrections: { kind: string; note: string; at: string }[];
  related: Card[];
  readingMinutes: number;
  editions: string[];
  relatedVideos: VideoCard[];
  counterpart: { language: string; headline: string; path: string } | null;
  machineTranslated?: boolean;
  /** The day the incident happened (YYYY-MM-DD): shown instead of the publishing date. */
  incidentDate?: string | null;
  photos?: { image: Img; caption: string | null }[];
  footer?: StoryFooterData | null;
}
const incidentLabel = (iso: string, lang: 'en' | 'hi') => new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
type P = Promise<{ lang: string; section: string; slug: string }>;
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

async function load(params: P) {
  const { lang: l, slug } = await params;
  const lang = parseLang(l);
  if (!lang) return null;
  return getPublic<Article>(`/article/${lang}/${encodeURIComponent(decodeURIComponent(slug).normalize('NFC'))}`);
}

export async function generateMetadata({ params }: { params: P }): Promise<Metadata> {
  const a = await load(params);
  if (!a) return {};
  const description = a.seoDescription ?? a.summary ?? undefined;
  return {
    title: a.seoTitle ?? a.headline,
    description,
    alternates: { canonical: a.path, languages: a.counterpart ? { [a.language]: a.path, [a.counterpart.language]: a.counterpart.path } : undefined },
    openGraph: { type: 'article', title: a.headline, description, url: a.path, publishedTime: a.firstPublishedAt, modifiedTime: a.updatedAt, section: a.section.name, images: a.image ? [{ url: a.image.url, width: a.image.width ?? undefined, height: a.image.height ?? undefined, alt: a.image.alt }] : undefined },
    twitter: { card: a.image ? 'summary_large_image' : 'summary', title: a.headline, description },
  };
}

export default async function ArticlePage({ params }: { params: P }) {
  const { section } = await params;
  const a = await load(params);
  if (!a) notFound();
  if (a.section.slug !== section) permanentRedirect(a.path); // one canonical URL per story
  const lang = a.language;
  const ui = t(lang).ui;
  const ads = await getAds(lang, ['article-inline', 'article-sidebar', 'article-bottom']);
  const adFor = (slot: string) => ads.find((x) => x.slot === slot);
  const comments = (await getPublic<{ id: string; name: string; body: string; createdAt: string }[]>(`/comments/${lang}/${encodeURIComponent(a.slug)}`)) ?? [];
  const reportHref = `/${lang}/contact?${new URLSearchParams({ subject: `${lang === 'hi' ? 'त्रुटि की सूचना' : 'Error report'}: ${a.headline}`.slice(0, 200), url: `${SITE}${a.path}` })}`;
  const updated = new Date(a.updatedAt).getTime() - new Date(a.firstPublishedAt).getTime() > 5 * 60_000;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: a.headline,
    description: a.summary ?? undefined,
    inLanguage: lang === 'hi' ? 'hi-IN' : 'en-IN',
    datePublished: a.firstPublishedAt,
    dateModified: a.updatedAt,
    articleSection: a.section.name,
    image: a.image ? [a.image.url.startsWith('http') ? a.image.url : `${SITE}${a.image.url}`] : undefined,
    author: a.byline ? [{ '@type': 'Person', name: a.byline.name, url: `${SITE}/${lang}/author/${a.byline.slug}` }] : [{ '@type': 'Organization', name: 'Trieagle Times' }],
    publisher: { '@type': 'Organization', name: 'Trieagle Times', logo: { '@type': 'ImageObject', url: `${SITE}/brand/trieagle-times-logo-white-bg.png` } },
    mainEntityOfPage: `${SITE}${a.path}`,
    isAccessibleForFree: true,
  };
  return (
    <Shell lang={lang} active={a.section.slug} track={{ articleId: a.id, section: a.section.slug }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <div className="mx-auto grid max-w-[1120px] gap-10 py-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <article lang={lang}>
          <nav aria-label="Breadcrumb" className="text-[13px] font-semibold">
            <Link href={`/${lang}/${a.section.slug}`} className="text-brand-red-fg hover:underline">{a.section.name}</Link>
            {a.subsection && <> <span className="text-ink-2">/</span> <Link href={`/${lang}/${a.section.slug}?sub=${a.subsection.slug}`} className="text-ink-2 hover:underline">{a.subsection.name}</Link></>}
          </nav>
          {a.sponsored && <p className="mt-3 inline-block border border-gold px-2 py-0.5 text-[12px] font-bold uppercase tracking-wider text-gold-ink">{ui.sponsored}: {a.sponsored}</p>}
          <h1 className={cx('mt-3 font-serif font-bold text-ink', lang === 'hi' ? 'text-[32px] leading-[1.35] md:text-[40px]' : 'text-[32px] leading-[1.12] md:text-[44px]')}>{a.headline}</h1>
          {a.subheadline && <p className="mt-3 font-serif text-[20px] leading-snug text-ink-2">{a.subheadline}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-border py-3 text-[13px] text-ink-2">
            {a.byline && (
              <span>
                {ui.by} <Link href={`/${lang}/author/${a.byline.slug}`} className="font-semibold text-ink hover:underline">{a.byline.name}</Link>
                {a.byline.designation ? `, ${a.byline.designation}` : ''}
              </span>
            )}
            {a.incidentDate ? (
              <span data-testid="incident-date">{lang === 'hi' ? 'घटना की तारीख' : 'Incident date'}: <time dateTime={a.incidentDate}>{incidentLabel(a.incidentDate, lang)}</time></span>
            ) : (
              <>
                <span>{ui.published}: <time dateTime={a.firstPublishedAt}>{longDateTime(a.firstPublishedAt, lang)}</time></span>
                {updated && <span>{ui.updated}: <time dateTime={a.updatedAt}>{longDateTime(a.updatedAt, lang)}</time></span>}
              </>
            )}
            <span className="inline-flex items-center gap-1">
              <svg aria-hidden width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
              {lang === 'hi' ? `${a.readingMinutes} मिनट में पढ़ें` : `${a.readingMinutes} min read`}
            </span>
            {a.editions.length > 0 && <span>{lang === 'hi' ? 'संस्करण' : 'Edition'}: {a.editions.join(', ')}</span>}
            {a.counterpart && <Link href={a.counterpart.path} hrefLang={a.counterpart.language} className="ml-auto font-semibold text-brand-navy-fg hover:underline">{ui.readIn} →</Link>}
          </div>
          {a.machineTranslated && (
            <p className="mt-4 border-s-[3px] border-warning bg-warning-tint px-4 py-2 text-[13.5px]" data-testid="machine-translated">
              {lang === 'hi' ? 'यह ख़बर अंग्रेज़ी से मशीन द्वारा स्वचालित रूप से अनुवादित की गई है और संपादकों द्वारा जाँची नहीं गई है। ' : 'This story was translated automatically by machine and has not been reviewed by our editors. '}
              {a.counterpart && <Link href={a.counterpart.path} hrefLang={a.counterpart.language} className="font-semibold underline">{lang === 'hi' ? 'मूल अंग्रेज़ी ख़बर पढ़ें' : 'Read the original'}</Link>}
            </p>
          )}
          {a.image && (
            <figure className="mt-6">
              <Picture img={a.image} ratio={a.image.width && a.image.height ? `${a.image.width}/${a.image.height}` : '3/2'} priority sizes="(min-width:1024px) 780px, 100vw" />
              {(a.caption || a.credit) && (
                <figcaption className="mt-2 text-[13px] text-ink-2">
                  {a.caption} {a.credit && <span className="text-ink-2/80">({a.credit})</span>}
                </figcaption>
              )}
            </figure>
          )}
          <div className="mt-7">
            <div className="mb-4"><ListenButton lang={lang} parts={[a.headline, ...(a.summary ? [a.summary] : []), ...speakable(a.body)]} /></div>
            <ArticleBody body={a.body} lang={lang} dropCap />
          </div>
          <AdSlot ad={adFor('article-inline')} lang={lang} className="mt-8" />
          {a.photos && a.photos.length > 0 && <PhotoStrip photos={a.photos} lang={lang} />}
          {a.footer && <StoryFooter data={a.footer} lang={lang} site={SITE} />}
          <AdSlot ad={adFor('article-bottom')} lang={lang} className="mt-8" />
          {a.corrections.length > 0 && (
            <section aria-labelledby="corrections" className="mt-10 border-l-[3px] border-brand-red bg-warm px-5 py-4">
              <h2 id="corrections" className="text-[13px] font-bold uppercase tracking-wider">{ui.corrections}</h2>
              <ul className="mt-2 space-y-2 text-[15px]">
                {a.corrections.map((c, i) => (
                  <li key={i}><time className="text-[12.5px] text-ink-2" dateTime={c.at}>{longDateTime(c.at, lang)}</time> — {c.note}</li>
                ))}
              </ul>
            </section>
          )}
          {a.tags.length > 0 && (
            <nav aria-label={ui.topics} className="mt-8 flex flex-wrap gap-2">
              {a.tags.map((tg) => <Link key={tg.slug} href={`/${lang}/topic/${encodeURIComponent(tg.slug)}`} className="border border-border px-2.5 py-1 text-[13px] hover:border-brand-red hover:text-brand-red-fg">#{tg.name}</Link>)}
            </nav>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border pt-4 text-[13px] font-semibold">
            <span className="mr-1 flex items-center gap-1.5 text-ink-2">
              <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></svg>
              {ui.share}
            </span>
            {[
              { name: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(`${a.headline} ${SITE}${a.path}`)}`, cls: 'bg-[#1f8f4e] hover:bg-[#177a41]' },
              { name: 'X', href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(a.headline)}&url=${encodeURIComponent(SITE + a.path)}`, cls: 'bg-[#111] hover:bg-black' },
              { name: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(SITE + a.path)}`, cls: 'bg-[#1b5fc7] hover:bg-[#164fa6]' },
              { name: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(SITE + a.path)}`, cls: 'bg-[#0a5c94] hover:bg-[#084b79]' },
            ].map((x) => (
              <a key={x.name} href={x.href} target="_blank" rel="noopener noreferrer" className={`rounded-full px-3.5 py-1.5 text-white transition-colors ${x.cls}`}>
                {x.name}
              </a>
            ))}
            <CopyLink url={`${SITE}${a.path}`} lang={lang} />
            <Link href={reportHref} className="ml-auto text-[13px] font-semibold text-ink-2 underline-offset-2 hover:text-brand-red-fg hover:underline" data-testid="report-error">
              {lang === 'hi' ? 'त्रुटि की सूचना दें' : 'Report an error'}
            </Link>
          </div>
          <div className="mt-8"><PollWidget lang={lang} articleId={a.id} /></div>
          <Comments lang={lang} slug={a.slug} initial={comments} />
        </article>
        <aside className="space-y-6">
          <AdSlot ad={adFor('article-sidebar')} lang={lang} />
          {a.relatedVideos.length > 0 && (
            <div>
              <h2 className="mb-4 flex items-center gap-2 border-b-2 border-brand-navy-fg pb-2 font-serif text-[19px] font-bold"><span aria-hidden className="h-4 w-1.5 bg-brand-red" />{lang === 'hi' ? 'संबंधित वीडियो' : 'Related videos'}</h2>
              <div className="space-y-5">{a.relatedVideos.slice(0, 3).map((v) => <VideoTile key={v.slug} v={v} />)}</div>
            </div>
          )}
          {a.related.length > 0 && (
            <div>
              <h2 className="mb-4 flex items-center gap-2 border-b-2 border-brand-navy-fg pb-2 font-serif text-[19px] font-bold"><span aria-hidden className="h-4 w-1.5 bg-brand-red" />{ui.related}</h2>
              <div className="space-y-6">
                {a.related.map((c) => <FeatureStory key={c.id} card={c} lang={lang} ratio="16/9" />)}
              </div>
            </div>
          )}
        </aside>
      </div>
    </Shell>
  );
}

/** Paragraph and heading text of the story, in order, for "Listen to this story". */
function speakable(body: unknown): string[] {
  const out: string[] = [];
  const text = (n: unknown): string => {
    const x = n as { text?: string; content?: unknown[] } | null;
    return x ? (x.text ?? '') + (x.content ?? []).map(text).join('') : '';
  };
  for (const n of ((body as { content?: unknown[] } | null)?.content ?? []) as { type?: string }[]) {
    if (n.type === 'paragraph' || n.type === 'heading' || n.type === 'blockquote' || n.type === 'bulletList' || n.type === 'orderedList') {
      const t = text(n).trim();
      if (t) out.push(t);
    }
  }
  return out;
}
