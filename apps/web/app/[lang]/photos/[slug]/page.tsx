import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { Picture } from '@/components/news/Story';
import { getPublic, type Img } from '@/lib/site';
import { longDateTime } from '@/lib/format';
import { parseLang } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
interface G { slug: string; title: string; summary: string | null; kind: 'GALLERY' | 'STORY'; publishedAt: string | null; items: { image: Img; caption: string | null; credit: string | null }[] }
type P = Promise<{ lang: string; slug: string }>;
const load = async (params: P) => {
  const { lang: l, slug } = await params;
  const lang = parseLang(l);
  return lang ? { lang, g: await getPublic<G>(`/photo/${lang}/${encodeURIComponent(decodeURIComponent(slug).normalize('NFC'))}`) } : null;
};
export async function generateMetadata({ params }: { params: P }): Promise<Metadata> {
  const r = await load(params);
  return r?.g ? { title: r.g.title, description: r.g.summary ?? undefined, openGraph: { images: r.g.items[0] ? [r.g.items[0].image.url] : undefined } } : {};
}
export default async function GalleryPage({ params }: { params: P }) {
  const r = await load(params);
  if (!r?.g) notFound();
  const { lang, g } = r;
  return (
    <Shell lang={lang} active="photos">
      <article className="mx-auto max-w-[900px] py-8" lang={lang}>
        <p className="kicker text-brand-red-fg">{lang === 'hi' ? (g.kind === 'STORY' ? 'फ़ोटो स्टोरी' : 'फ़ोटो गैलरी') : g.kind === 'STORY' ? 'Photo story' : 'Photo gallery'}</p>
        <h1 className="mt-2 font-serif text-[34px] font-bold leading-tight">{g.title}</h1>
        {g.summary && <p className="mt-3 font-serif text-[19px] text-ink-2">{g.summary}</p>}
        {g.publishedAt && <p className="mt-2 text-[13px] text-ink-2">{longDateTime(g.publishedAt, lang)}</p>}
        <ol className="mt-8 space-y-10">
          {g.items.map((it, i) => (
            <li key={i}>
              <figure>
                <Picture img={it.image} ratio={it.image.width && it.image.height ? `${it.image.width}/${it.image.height}` : '3/2'} priority={i === 0} />
                <figcaption className="mt-2 flex gap-3 text-[15px]">
                  <span className="font-serif text-[18px] font-bold text-brand-red-fg tabular-nums">{i + 1}/{g.items.length}</span>
                  <span>{it.caption} {it.credit && <span className="text-[13px] text-ink-2">({it.credit})</span>}</span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ol>
      </article>
    </Shell>
  );
}
