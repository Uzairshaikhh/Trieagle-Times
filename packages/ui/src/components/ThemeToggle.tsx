'use client';

import { useSyncExternalStore } from 'react';
import { cx } from '../cx';
import { currentTheme, setTheme, subscribeTheme, type Theme } from '../theme';

export interface ThemeToggleProps {
  /** `compact`: two icon buttons (headers, toolbars). `labelled`: icon + words (menus, settings). */
  variant?: 'compact' | 'labelled';
  /** `onDark`: placed on a navy/dark bar in both themes (website header, e-paper reader bar). */
  tone?: 'default' | 'onDark';
  lang?: 'en' | 'hi';
  className?: string;
}

const LABEL = {
  en: { group: 'Colour theme', light: 'Light mode', dark: 'Dark mode', lightShort: 'Light', darkShort: 'Dark' },
  hi: { group: 'रंग थीम', light: 'लाइट मोड', dark: 'डार्क मोड', lightShort: 'लाइट', darkShort: 'डार्क' },
};

function Sun() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}
function Moon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  );
}

/**
 * ☀️ Light / 🌙 Dark switch. Switches instantly and remembers the choice. Renders the same
 * markup on the server and on first client render (no hydration mismatch); the active
 * state appears right after hydration, while the page colours are already correct from the
 * head script.
 */
export function ThemeToggle({ variant = 'compact', tone = 'default', lang = 'en', className }: ThemeToggleProps) {
  const theme = useSyncExternalStore<Theme | null>(subscribeTheme, currentTheme, () => null);
  const l = LABEL[lang];
  const onDark = tone === 'onDark';
  const btn = (t: Theme) =>
    cx(
      'inline-flex items-center justify-center gap-1.5 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1',
      variant === 'compact' ? 'h-7 w-7' : 'h-8 px-3 text-[13px] font-semibold',
      onDark ? 'focus-visible:outline-white' : 'focus-visible:outline-navy',
      theme === t
        ? onDark
          ? 'bg-white text-[#011c34]'
          : 'bg-navy-solid text-white'
        : onDark
          ? 'text-white/80 hover:bg-white/15 hover:text-white'
          : 'text-ink-2 hover:bg-neutral-50 hover:text-ink',
    );
  return (
    <div
      role="group"
      aria-label={l.group}
      data-testid="theme-toggle"
      className={cx('inline-flex shrink-0 items-center gap-0.5 rounded-full border p-0.5', onDark ? 'border-white/30' : 'border-border bg-paper', className)}
    >
      <button type="button" aria-pressed={theme === 'light'} aria-label={l.light} title={l.light} className={btn('light')} onClick={() => setTheme('light')} data-theme-option="light">
        <Sun />
        {variant === 'labelled' && <span>{l.lightShort}</span>}
      </button>
      <button type="button" aria-pressed={theme === 'dark'} aria-label={l.dark} title={l.dark} className={btn('dark')} onClick={() => setTheme('dark')} data-theme-option="dark">
        <Moon />
        {variant === 'labelled' && <span>{l.darkShort}</span>}
      </button>
    </div>
  );
}
