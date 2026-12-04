import { SITE, sitemapData, xml } from '@/lib/feeds';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
export async function GET() {
  const urls: string[] = [];
  for (const lang of ['en', 'hi'] as const) {
    const d = await sitemapData(lang);
    urls.push(`<url><loc>${SITE}/${lang}</loc><changefreq>always</changefreq></url>`);
    if (!d) continue;
    for (const c of d.categories) urls.push(`<url><loc>${xml(SITE + c)}</loc><changefreq>hourly</changefreq></url>`);
    for (const a of d.articles) urls.push(`<url><loc>${xml(SITE + a.path)}</loc><lastmod>${a.updatedAt}</lastmod></url>`);
    for (const x of [...d.videos, ...d.galleries, ...d.pages]) urls.push(`<url><loc>${xml(SITE + x.path)}</loc><lastmod>${x.updatedAt}</lastmod></url>`);
  }
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
