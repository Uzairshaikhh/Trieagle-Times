import Link from 'next/link';
import { SITE_LANGUAGE_CATALOGUE } from '@trieagle/shared';
import { cx } from '@trieagle/ui';

interface Lang { code: string; nativeName: string; dir: 'ltr' | 'rtl' }

/**
 * Website language drop-down (scrolls). Every language in the catalogue is listed in its own
 * script. Languages the Super Admin has switched on (English and Hindi always) open that version
 * of the website; the others are shown as "coming soon" until their translations are ready and
 * the language is switched on. The e-paper is not affected: it stays English and Hindi.
 */
export function LanguageMenu({ langs, current, label, soon = 'coming soon' }: { langs: Lang[]; current: string; label: string; soon?: string }) {
  const live = new Set(['en', 'hi', ...langs.map((l) => l.code)]);
  const all = [
    ...SITE_LANGUAGE_CATALOGUE.filter((l) => live.has(l.code)),
    ...SITE_LANGUAGE_CATALOGUE.filter((l) => !live.has(l.code)),
  ];
  return (
    <details data-dd className="relative" data-testid="language-menu">
      <summary className="flex cursor-pointer list-none items-center gap-1 font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span aria-hidden>🌐</span> {label}
        <svg aria-hidden width="10" height="10" viewBox="0 0 10 10"><path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      </summary>
      <ul className="absolute end-0 z-50 mt-2 max-h-[min(70vh,420px)] w-60 overflow-y-auto overscroll-contain border border-border bg-paper py-1 text-[14px] shadow-lg" aria-label={label}>
        {all.map((l) =>
          live.has(l.code) ? (
            <li key={l.code}>
              <Link
                href={`/${l.code}`}
                hrefLang={l.code}
                lang={l.code}
                dir={l.dir}
                aria-current={l.code === current ? 'true' : undefined}
                className={cx('flex items-center justify-between gap-2 px-3 py-2 hover:bg-warm', l.code === current && 'font-bold text-brand-red-fg')}
              >
                <span>{l.nativeName}</span>
                <span lang="en" dir="ltr" className="text-[11.5px] font-normal text-ink-2">{l.name}</span>
              </Link>
            </li>
          ) : (
            <li key={l.code} aria-disabled="true" className="flex cursor-default items-center justify-between gap-2 px-3 py-2 text-ink-2/80" data-soon={l.code}>
              <span lang={l.code} dir={l.dir}>{l.nativeName}</span>
              <span className="text-[11px] italic">{soon}</span>
            </li>
          ),
        )}
      </ul>
    </details>
  );
}
