import { SITE, sitemapData, xml } from '@/lib/feeds';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
/** Google News sitemap: stories published in the last 48 hours. */
export async function GET() {
  const cutoff = Date.now() - 48 * 3600_000;
  const items: string[] = [];
  for (const lang of ['en', 'hi'] as const) {
    const d = await sitemapData(lang);
    for (const a of d?.articles ?? []) {
      if (new Date(a.publishedAt).getTime() < cutoff) continue;
      items.push(`<url><loc>${xml(SITE + a.path)}</loc><news:news><news:publication><news:name>Trieagle Times</news:name><news:language>${lang}</news:language></news:publication><news:publication_date>${a.publishedAt}</news:publication_date><news:title>${xml(a.headline)}</news:title></news:news></url>`);
    }
  }
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">${items.join('')}</urlset>`, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
