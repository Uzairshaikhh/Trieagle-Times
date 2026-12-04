/**
 * Central theme manager for the digital interface (website, e-paper reader controls,
 * newsroom and designer chrome). It never affects newspaper pages or print PDFs: the
 * print route is always light, and newspaper canvases sit inside `.tt-print-scope`.
 *
 * Preference order: this person's saved choice (newsroom: per user) → the last choice
 * made in this browser → the device's system setting.
 */
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'tt-theme';
const userKey = (userId: string) => `${THEME_KEY}:u:${userId}`;
const EVENT = 'tt-theme-change';

/** Paths that render print artwork and must never be themed. */
export const UNTHEMED_PATH = /^\/print(\/|$)/;

/**
 * Inline script for <head>: applies the theme before the first paint (no flash of the
 * wrong theme). Kept dependency-free and tiny; mirrors `resolve()` below.
 */
export const themeInitScript = `(function(){try{var d=document.documentElement;if(${UNTHEMED_PATH}.test(location.pathname)){d.setAttribute('data-theme','light');return}var t=localStorage.getItem('${THEME_KEY}');if(t!=='light'&&t!=='dark'){t=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}d.setAttribute('data-theme',t)}catch(e){document.documentElement.setAttribute('data-theme','light')}})();`;

function read(key: string): Theme | null {
  try {
    const v = localStorage.getItem(key);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}
function write(key: string, v: Theme) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* private mode: the choice still applies for this page */
  }
}
function systemTheme(): Theme {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

let scopedUser: string | null = null;

/** The theme currently applied to the page. */
export function currentTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function apply(t: Theme) {
  if (typeof document === 'undefined' || UNTHEMED_PATH.test(location.pathname)) return;
  document.documentElement.setAttribute('data-theme', t);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: t }));
}

function resolve(): Theme {
  return (scopedUser && read(userKey(scopedUser))) || read(THEME_KEY) || systemTheme();
}

/** Switch theme instantly (no reload) and remember it (also for the signed-in person). */
export function setTheme(t: Theme) {
  write(THEME_KEY, t);
  if (scopedUser) write(userKey(scopedUser), t);
  apply(t);
}

/**
 * Newsroom: remember the choice per signed-in person on this browser. A person's own
 * saved choice wins over whoever last used the browser; on sign-out, the browser's
 * last choice applies again.
 */
export function setThemeUser(userId: string | null) {
  if (scopedUser === userId) return;
  scopedUser = userId;
  const own = userId ? read(userKey(userId)) : null;
  if (own) write(THEME_KEY, own);
  apply(resolve());
}

let wired = false;
/** Subscribe to theme changes (this tab, other tabs, and system changes while no choice is saved). */
export function subscribeTheme(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  if (!wired) {
    wired = true;
    window.addEventListener('storage', (e) => {
      if (e.key === THEME_KEY || (scopedUser && e.key === userKey(scopedUser))) apply(resolve());
    });
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (!read(THEME_KEY) && !(scopedUser && read(userKey(scopedUser)))) apply(systemTheme());
    });
  }
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}
