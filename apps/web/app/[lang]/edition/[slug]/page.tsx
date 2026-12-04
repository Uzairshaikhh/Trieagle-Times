import { notFound } from 'next/navigation';
import { Listing } from '@/components/news/Listing';
import { getPublic, type Card, type Paged } from '@/lib/site';
import { parseLang } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
export default async function EditionPage({ params, searchParams }: { params: Promise<{ lang: string; slug: string }>; searchParams: Promise<{ page?: string }> }) {
  const { lang: l, slug } = await params;
  const lang = parseLang(l);
  if (!lang || !/^[a-z0-9-]+$/.test(slug)) notFound();
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const data = await getPublic<Paged<Card> & { edition: { slug: string; name: string; state: string | null } }>(`/edition/${lang}/${slug}?page=${page}`);
  if (!data) notFound();
  return <Listing lang={lang} edition={slug} title={lang === 'hi' ? `${data.edition.name} संस्करण` : `${data.edition.name} edition`} items={data.items} page={data.page} pages={data.pages} base={`/${lang}/edition/${slug}`} />;
}
