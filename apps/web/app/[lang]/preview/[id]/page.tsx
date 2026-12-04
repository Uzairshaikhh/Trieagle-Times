import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cx } from '@trieagle/ui';
import { Shell } from '@/components/news/Shell';
import { ArticleBody } from '@/components/news/ArticleBody';
import { Picture } from '@/components/news/Story';
import { getPublic, type Img } from '@/lib/site';
import { longDateTime } from '@/lib/format';
import { parseLang } from '@/lib/i18n';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false }, title: 'Preview' };

interface PreviewArticle {
  language: 'en' | 'hi';
  headline: string;
  subheadline: string | null;
  body: unknown;
  readingMinutes: number;
  section: { name: string };
  byline: { name: string; designation: string | null } | null;
  image: Img | null;
  caption: string | null;
  credit: string | null;
  updatedAt: string;
  preview?: { status: string };
}

/** Staff preview: the story exactly as readers will see it, before it is published. */
export default async function Preview({ params, searchParams }: { params: Promise<{ lang: string; id: string }>; searchParams: Promise<{ exp?: string; sig?: string }> }) {
  const { lang: l, id } = await params;
  const lang = parseLang(l);
  if (!lang || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { exp = '', sig = '' } = await searchParams;
  const a = await getPublic<PreviewArticle>(`/preview/${id}?exp=${encodeURIComponent(exp)}&sig=${encodeURIComponent(sig)}`, { noStore: true }).catch(() => null);
  if (!a) {
    return (
      <Shell lang={lang}>
        <p className="mx-auto max-w-xl py-24 text-center font-serif text-[20px]">This preview link has expired. Open a new preview from the newsroom.</p>
      </Shell>
    );
  }
  return (
    <Shell lang={a.language}>
      <div className="sticky top-12 z-20 -mx-4 bg-brand-red px-4 py-2 text-center text-[13px] font-bold uppercase tracking-wider text-white lg:-mx-6" data-testid="preview-banner">
        Preview — not published{a.preview ? ` (${a.preview.status.toLowerCase().replace(/_/g, ' ')})` : ''} · only people with this link can see it
      </div>
      <article className="mx-auto max-w-[780px] py-8" lang={a.language}>
        <p className="kicker text-brand-red-fg">{a.section.name}</p>
        <h1 className={cx('mt-3 font-serif font-bold', a.language === 'hi' ? 'text-[32px] leading-[1.35] md:text-[40px]' : 'text-[32px] leading-[1.12] md:text-[44px]')}>{a.headline}</h1>
        {a.subheadline && <p className="mt-3 font-serif text-[20px] leading-snug text-ink-2">{a.subheadline}</p>}
        <p className="mt-5 border-y border-border py-3 text-[13px] text-ink-2">
          {a.byline ? `${a.byline.name}${a.byline.designation ? `, ${a.byline.designation}` : ''} · ` : ''}last saved {longDateTime(a.updatedAt, a.language)} · {a.readingMinutes} min read
        </p>
        {a.image && (
          <figure className="mt-6">
            <Picture img={a.image} ratio={a.image.width && a.image.height ? `${a.image.width}/${a.image.height}` : '3/2'} priority />
            {(a.caption || a.credit) && <figcaption className="mt-2 text-[13px] text-ink-2">{a.caption} {a.credit && `(${a.credit})`}</figcaption>}
          </figure>
        )}
        <div className="mt-7"><ArticleBody body={a.body} lang={a.language} dropCap /></div>
      </article>
    </Shell>
  );
}
