import { SITE } from '@/lib/feeds';

export function GET() {
  return new Response(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /*/search\n\nSitemap: ${SITE}/sitemap.xml\nSitemap: ${SITE}/news-sitemap.xml\n`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
