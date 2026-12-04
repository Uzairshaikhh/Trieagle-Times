import { SITE, sitemapData, xml } from '@/lib/feeds';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (lang !== 'en' && lang !== 'hi') return new Response('Not found', { status: 404 });
  const d = await sitemapData(lang);
  const items = (d?.articles ?? []).slice(0, 50).map((a) => `<item><title>${xml(a.headline)}</title><link>${xml(SITE + a.path)}</link><guid isPermaLink="true">${xml(SITE + a.path)}</guid><pubDate>${new Date(a.publishedAt).toUTCString()}</pubDate></item>`);
  const title = lang === 'hi' ? 'Trieagle Times — ताज़ा ख़बरें' : 'Trieagle Times — Latest News';
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${xml(title)}</title><link>${SITE}/${lang}</link><description>${xml(title)}</description><language>${lang === 'hi' ? 'hi-IN' : 'en-IN'}</language>${items.join('')}</channel></rss>`, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
}
