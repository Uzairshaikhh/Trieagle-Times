import 'server-only';
import { getPublic } from './site';

export const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
export interface SitemapData {
  articles: { path: string; headline: string; publishedAt: string; updatedAt: string }[];
  categories: string[];
  videos: { path: string; updatedAt: string }[];
  galleries: { path: string; updatedAt: string }[];
  pages: { path: string; updatedAt: string }[];
}
export const sitemapData = (lang: 'en' | 'hi') => getPublic<SitemapData>(`/sitemap/${lang}`, { revalidate: 300 }).catch(() => null);
