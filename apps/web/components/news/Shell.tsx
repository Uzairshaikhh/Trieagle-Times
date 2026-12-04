import type { ReactNode } from 'react';
import type { LanguageCode } from '@trieagle/shared';
import { getPublic, type EditionRef } from '@/lib/site';
import { Header } from './Header';
import { siteLanguages } from '@/lib/translated';
import { Footer } from './Footer';
import { PageView } from './client';

/** Header + footer + analytics beacon around every public page. */
export async function Shell({ lang, children, active, edition, editions, track }: { lang: LanguageCode; children: ReactNode; active?: string; edition?: string | null; editions?: EditionRef[]; track?: { articleId?: string; section?: string } }) {
  const eds = editions ?? (await getPublic<EditionRef[]>(`/editions/${lang}`, { revalidate: 300 }).catch(() => null)) ?? [];
  const langs = await siteLanguages();
  return (
    <>
      <Header lang={lang} editions={eds} edition={edition} active={active} languages={langs} />
      <main id="main" className="mx-auto max-w-[1280px] px-4 lg:px-6">{children}</main>
      <Footer lang={lang} />
      <PageView lang={lang} articleId={track?.articleId} section={track?.section} edition={edition ?? undefined} />
    </>
  );
}

export function Pager({ page, pages, base, lang }: { page: number; pages: number; base: string; lang: LanguageCode }) {
  if (pages <= 1) return null;
  const href = (p: number) => `${base}${base.includes('?') ? '&' : '?'}page=${p}`;
  const labels = lang === 'hi' ? { prev: '← नई', next: 'पुरानी →', of: 'में से' } : { prev: '← Newer', next: 'Older →', of: 'of' };
  return (
    <nav aria-label="Pagination" className="mt-8 flex items-center justify-between border-t border-border pt-4 text-[14px] font-semibold">
      {page > 1 ? <a href={href(page - 1)} className="hover:text-brand-red-fg">{labels.prev}</a> : <span />}
      <span className="text-ink-2">{page} {labels.of} {pages}</span>
      {page < pages ? <a href={href(page + 1)} className="hover:text-brand-red-fg">{labels.next}</a> : <span />}
    </nav>
  );
}
