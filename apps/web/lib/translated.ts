import 'server-only';
import { getPublic } from './site';

/** A website language (English and Hindi are "native"; others are translated and switched on by the Super Admin). */
export interface SiteLang {
  code: string;
  name: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
  native: boolean;
}
const FALLBACK: SiteLang[] = [
  { code: 'en', name: 'English', nativeName: 'English', dir: 'ltr', native: true },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', dir: 'ltr', native: true },
];

export async function siteLanguages(): Promise<SiteLang[]> {
  // Always current (the API keeps it in memory), so a language switched on appears at once.
  return (await getPublic<SiteLang[]>('/site-languages', { noStore: true }).catch(() => null)) ?? FALLBACK;
}
/** A switched-on translated language, or null (English/Hindi and unknown codes return null). */
export async function extraLang(code: string): Promise<SiteLang | null> {
  if (!/^[a-z]{2,3}$/.test(code) || code === 'en' || code === 'hi') return null;
  return (await siteLanguages()).find((l) => l.code === code && !l.native) ?? null;
}

export type Ui = Record<string, string>;
export async function uiStrings(code: string): Promise<Ui> {
  return (await getPublic<{ strings: Ui }>(`/t/${code}/ui`, { noStore: true }).catch(() => null))?.strings ?? {};
}

export interface TCard {
  id: string;
  slug: string;
  path: string;
  headline: string;
  summary: string | null;
  section: { slug: string; name: string };
  image: { url: string; thumb: string | null; alt: string; width: number | null; height: number | null } | null;
  publishedAt: string | null;
  /** Not translated yet: shown in its original language. */
  pending?: boolean;
  language?: string;
}
export interface TPara {
  kind: 'p' | 'h' | 'quote' | 'li';
  text: string;
}
