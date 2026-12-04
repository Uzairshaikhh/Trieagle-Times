import { notFound } from 'next/navigation';
import { Shell, Pager } from '@/components/news/Shell';
import { PhotoTile, SectionHeader } from '@/components/news/Blocks';
import { getPublic, type GalleryCard, type Paged } from '@/lib/site';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
export default async function PhotosPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ page?: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const data = await getPublic<Paged<GalleryCard>>(`/photos/${lang}?page=${page}`);
  return (
    <Shell lang={lang} active="photos">
      <div className="py-8">
        <SectionHeader title={t(lang).ui.photos} lang={lang} as="h1" />
        {!data?.items.length ? <p className="py-8 text-ink-2">{lang === 'hi' ? 'अभी कोई फ़ोटो स्टोरी प्रकाशित नहीं हुई है।' : 'No photo stories have been published yet.'}</p> : <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{data.items.map((g, i) => <PhotoTile key={g.slug} g={g} lang={lang} large={i === 0} />)}</div>}
        {data && <Pager page={data.page} pages={data.pages} base={`/${lang}/photos`} lang={lang} />}
      </div>
    </Shell>
  );
}
