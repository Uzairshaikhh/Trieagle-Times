import type { LanguageCode } from '@trieagle/shared';

const TZ = 'Asia/Kolkata';
const loc = (l: LanguageCode) => (l === 'hi' ? 'hi-IN' : 'en-IN');

/** "12 min ago" / "3 hrs ago" for recent items, otherwise a short date (IST). */
export function timeAgo(iso: string | null, lang: LanguageCode, now = Date.now()) {
  if (!iso) return '';
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(diff / 60000);
  const rtf = new Intl.RelativeTimeFormat(loc(lang), { numeric: 'auto', style: 'short' });
  if (m < 1) return lang === 'hi' ? 'अभी' : 'just now';
  if (m < 60) return rtf.format(-m, 'minute');
  if (m < 24 * 60) return rtf.format(-Math.floor(m / 60), 'hour');
  return shortDate(iso, lang);
}
/** Date and time of a story on cards: "5 Dec 2026, 10:42 am" (India time). */
export function cardDate(iso: string | null, lang: LanguageCode) {
  if (!iso) return '';
  return new Intl.DateTimeFormat(loc(lang), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ }).format(new Date(iso));
}
export const shortDate = (iso: string, lang: LanguageCode) => new Intl.DateTimeFormat(loc(lang), { day: 'numeric', month: 'short', timeZone: TZ }).format(new Date(iso));
export const longDateTime = (iso: string, lang: LanguageCode) =>
  new Intl.DateTimeFormat(loc(lang), { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ, timeZoneName: 'short' }).format(new Date(iso));
export const duration = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : null);
