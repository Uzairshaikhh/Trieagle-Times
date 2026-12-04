import { notFound } from 'next/navigation';
import { Listing } from '@/components/news/Listing';
import { getPublic, type Card, type Paged } from '@/lib/site';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
export default async function LatestPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ page?: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const data = await getPublic<Paged<Card>>(`/latest/${lang}?page=${page}`);
  return <Listing lang={lang} title={t(lang).ui.latest} items={data?.items ?? []} page={page} pages={data?.pages ?? 1} base={`/${lang}/latest`} />;
}
