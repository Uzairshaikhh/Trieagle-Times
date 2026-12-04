import Link from 'next/link';
import { cx } from '@trieagle/ui';

interface Lang { code: string; nativeName: string; dir: 'ltr' | 'rtl' }

/** Website languages switched on by the Super Admin (shown only when there are more than English and Hindi). */
export function LanguageMenu({ langs, current, label }: { langs: Lang[]; current: string; label: string }) {
  if (langs.length <= 2) return null;
  return (
    <details className="relative" data-testid="language-menu">
      <summary className="cursor-pointer font-semibold text-ink">🌐 {label}</summary>
      <ul className="absolute end-0 z-40 mt-1 max-h-80 w-48 overflow-y-auto border border-border bg-paper py-1 shadow-lg">
        {langs.map((l) => (
          <li key={l.code}>
            <Link href={`/${l.code}`} hrefLang={l.code} lang={l.code} dir={l.dir} aria-current={l.code === current ? 'true' : undefined} className={cx('block px-3 py-1.5 hover:bg-warm', l.code === current && 'font-bold')}>
              {l.nativeName}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

