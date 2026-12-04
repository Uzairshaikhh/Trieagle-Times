import 'server-only';
import type { LanguageCode } from '@trieagle/shared';
import { getPublic } from './site';

/** Published website pages (About, policies) in footer order. Unpublished pages are not linked. */
export async function publishedPages(lang: LanguageCode): Promise<{ key: string; title: string }[]> {
  return (await getPublic<{ key: string; title: string }[]>(`/pages/${lang}`).catch(() => null)) ?? [];
}

/** Link to the Privacy Policy, only once it has been published. */
export async function privacyHref(lang: LanguageCode): Promise<string | null> {
  return (await publishedPages(lang)).some((p) => p.key === 'privacy') ? `/${lang}/page/privacy` : null;
}

/** The publisher's contact details (only fields that have been filled in). */
export async function siteContact(): Promise<Record<string, string>> {
  return (await getPublic<Record<string, string>>('/site-contact').catch(() => null)) ?? {};
}
