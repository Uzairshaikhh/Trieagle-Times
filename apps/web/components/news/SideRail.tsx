import Link from 'next/link';
import type { LanguageCode } from '@trieagle/shared';
import { getPublic, type Card, type Paged } from '@/lib/site';
import { t } from '@/lib/i18n';
import { TextStory } from './Story';

/** Right-hand rail for listing pages: latest headlines (timeline) and the free e-paper. */
export async function SideRail({ lang, exclude = [] }: { lang: LanguageCode; exclude?: string[] }) {
  const ui = t(lang).ui;
  const latest = ((await getPublic<Paged<Card>>(`/latest/${lang}?page=1`).catch(() => null))?.items ?? []).filter((c) => !exclude.includes(c.id)).slice(0, 6);
  const hi = lang === 'hi';
  return (
    <div className="sticky top-16 space-y-6">
      {latest.length > 0 && (
        <div className="rounded-sm bg-warm p-5 shadow-hairline">
          <h2 className="mb-4 flex items-center gap-2.5 border-b-2 border-brand-navy-fg pb-2 font-serif text-[19px] font-bold">
            <span aria-hidden className="tt-pulse h-2.5 w-2.5 rounded-full bg-brand-red" />
            {ui.latest}
          </h2>
          <ol className="tt-timeline space-y-3.5">
            {latest.map((c) => (
              <li key={c.id}>
                <TextStory card={c} lang={lang} />
              </li>
            ))}
          </ol>
          <Link href={`/${lang}/latest`} className="mt-3 inline-block text-[13px] font-semibold text-brand-red-fg hover:underline">{ui.viewAll} →</Link>
        </div>
      )}
      <Link href={`/${lang}/epaper`} className="tt-dark group block rounded-sm p-5">
        <p className="kicker text-brand-red-fg">{ui.epaper}</p>
        <p className="mt-1 font-serif text-[20px] font-bold leading-snug">{hi ? 'मुद्रित अख़बार, पृष्ठ-दर-पृष्ठ — निःशुल्क' : 'The printed newspaper, page by page — free'}</p>
        <span className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold group-hover:underline">{hi ? 'ई-पेपर पढ़ें' : 'Read the e-paper'} →</span>
      </Link>
    </div>
  );
}
