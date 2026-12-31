import 'server-only';
import type { LanguageCode } from '@trieagle/shared';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
/**
 * Server-side calls from this website to the API carry a private token (never sent to browsers),
 * so the API does not count every visitor's page render against one shared address.
 */
export const ssrHeaders = (): Record<string, string> => (process.env.INTERNAL_SSR_TOKEN ? { 'x-tt-ssr': process.env.INTERNAL_SSR_TOKEN } : {});

/**
 * Server-side GET against the public API. 404 → null; other failures throw (error page).
 * Content is fetched fresh by default so that withdrawals, legal takedowns and corrections
 * take effect immediately (the API caches the expensive homepage itself; put a CDN with a
 * short TTL in front for scale). Only slow-changing data (the edition list, feeds) opts
 * into `revalidate`.
 */
export async function getPublic<T>(path: string, opts: { revalidate?: number; noStore?: boolean } = {}): Promise<T | null> {
  const res = await fetch(`${API}/api/v1/public${path}`, { headers: ssrHeaders(), ...(opts.revalidate && !opts.noStore ? { next: { revalidate: opts.revalidate } } : { cache: 'no-store' as const }) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Public API ${path} → ${res.status}`);
  return (await res.json()) as T;
}

export interface Img {
  url: string;
  thumb: string | null;
  alt: string;
  width: number | null;
  height: number | null;
  /** Responsive candidates ("url 640w, …"); the browser picks the smallest that is sharp enough. */
  srcset?: string | null;
  focal?: { x: number; y: number } | null;
}
export interface Card {
  id: string;
  slug: string;
  path: string;
  language: LanguageCode;
  headline: string;
  summary: string | null;
  section: { slug: string; name: string };
  byline: string | null;
  image: Img | null;
  publishedAt: string | null;
  updatedAt: string;
  isBreaking: boolean;
  sponsored: string | null;
}
export interface VideoSource {
  name: string;
  width: number;
  height: number;
  url: string;
}
export interface VideoCard {
  id: string;
  slug: string;
  path: string;
  title: string;
  description: string | null;
  kind: 'STANDARD' | 'SHORT';
  isShort: boolean;
  provider: 'UPLOAD' | 'YOUTUBE' | 'VIMEO';
  embedUrl: string | null;
  sources: VideoSource[];
  width: number | null;
  height: number | null;
  thumbnail: string | null;
  thumbnailSrcset?: string | null;
  durationSec: number | null;
  publishedAt: string | null;
  views: number;
  isBreaking: boolean;
  location: string | null;
  tags: string[];
  copyright: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  reporter: { name: string; slug: string } | null;
  category: { slug: string; name: string } | null;
}
export interface GalleryCard {
  slug: string;
  path: string;
  title: string;
  summary: string | null;
  kind: 'GALLERY' | 'STORY';
  count: number;
  cover: Img | null;
  publishedAt: string | null;
}
export interface Ad {
  slot: string;
  bookingId: string;
  image: string;
  /** Resized copies (same as story photos), so phones never download the full-size ad. */
  srcset?: string | null;
  width: number | null;
  height: number | null;
  clickUrl: string | null;
  advertiser: string;
}
export interface EditionRef {
  id: string;
  slug: string;
  name: string;
  type: string;
}
export type Section =
  | { id: string; type: 'CATEGORY' | 'STATE' | 'TAG' | 'LATEST' | 'BIG_NEWS' | 'OPINION'; layout: string; title: string; viewAll: string; items: Card[]; slug?: string }
  | { id: string; type: 'REGIONAL'; layout: string; title: string; viewAll: string; items: Card[]; edition: EditionRef; editions: EditionRef[] }
  | { id: string; type: 'VIDEOS' | 'SHORT_VIDEOS'; layout: string; title: string; viewAll: string; items: VideoCard[] }
  | { id: string; type: 'PHOTOS'; layout: string; title: string; viewAll: string; items: GalleryCard[] };
export interface LiveItem {
  slug: string;
  path: string;
  title: string;
  isBreaking: boolean;
  updatedAt: string;
}
export interface Home {
  language: LanguageCode;
  live?: LiveItem[];
  generatedAt: string;
  edition: EditionRef | null;
  editions: EditionRef[];
  breaking: Card[];
  trending: { label: string; href: string }[];
  lead: Card | null;
  supporting: Card[];
  latest: Card[];
  popular: Card[];
  specialCoverage: Card[];
  sections: Section[];
  ads: Ad[];
}
export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pages: number;
}

export interface EpaperCard {
  id: string;
  issueDate: string;
  /** Last date the issue covers (e.g. 1–15 December); null for single-day issues. */
  periodEnd?: string | null;
  issueNumber: number;
  volumeNumber: number | null;
  pageCount: number;
  language: string;
  edition: { slug: string; name: string };
  publishedAt: string | null;
  cover: string;
  path: string;
}
export interface EpaperList {
  items: EpaperCard[];
  total: number;
  page: number;
  pages: number;
  editions: { slug: string; name: string }[];
  latest: EpaperCard[];
}
export interface EpaperIssue extends EpaperCard {
  publication: string;
  pages: { pageNumber: number; image: string; thumb: string; width: number | null; height: number | null }[];
  pdf: string | null;
  previous: { id: string; issueDate: string; periodEnd?: string | null; issueNumber: number }[];
}

/** Running website ads for some slots; never breaks the page if ads cannot be loaded. */
export async function getAds(lang: LanguageCode, slots: string[]): Promise<Ad[]> {
  return (await getPublic<Ad[]>(`/ads/${lang}?slots=${slots.join(',')}`).catch(() => null)) ?? [];
}

export { phoneSizes } from './image-sizes';
