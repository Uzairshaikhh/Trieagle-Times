import Link from 'next/link';
import { cx } from '@trieagle/ui';
import { EPAPER_LANGUAGES } from '@trieagle/shared';

const LABEL: Record<(typeof EPAPER_LANGUAGES)[number], string> = { en: 'English E-Paper', hi: 'हिंदी ई-पेपर' };

/** The e-paper exists only in English and Hindi; this selector can never show another language. */
export function EpaperLanguageTabs({ lang }: { lang: string }) {
  return (
    <nav aria-label="E-Paper language" className="mb-4 inline-flex overflow-hidden rounded-full border border-border bg-paper text-[14px] font-semibold" data-testid="epaper-languages">
      {EPAPER_LANGUAGES.map((l) => (
        <Link key={l} href={`/${l}/epaper`} lang={l} aria-current={l === lang ? 'page' : undefined} className={cx('px-4 py-1.5', l === lang ? 'bg-brand-navy text-white' : 'hover:bg-warm', l === 'hi' && lang !== 'hi' && 'tt-sysfont')}>
          {LABEL[l]}
        </Link>
      ))}
    </nav>
  );
}
