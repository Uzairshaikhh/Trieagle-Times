import { notFound } from 'next/navigation';
import { Listing } from '@/components/news/Listing';
import { getPublic, type Card, type Paged } from '@/lib/site';
import { parseLang } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
export default async function TopicPage({ params, searchParams }: { params: Promise<{ lang: string; slug: string }>; searchParams: Promise<{ page?: string }> }) {
  const { lang: l, slug } = await params;
  const lang = parseLang(l);
  if (!lang) notFound();
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const s = decodeURIComponent(slug).normalize('NFC');
  const data = await getPublic<Paged<Card> & { tag: { slug: string; name: string } }>(`/topic/${lang}/${encodeURIComponent(s)}?page=${page}`);
  if (!data) notFound();
  return <Listing lang={lang} title={`#${data.tag.name}`} items={data.items} page={data.page} pages={data.pages} base={`/${lang}/topic/${encodeURIComponent(s)}`} />;
}
