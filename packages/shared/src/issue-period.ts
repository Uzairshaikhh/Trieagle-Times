/**
 * The dates a newspaper issue covers. Trieagle Times is published twice a month: the 1st–15th and
 * the 16th–end of the month (any other from–to range can be chosen too). Dates are 'YYYY-MM-DD' or ISO
 * strings in UTC calendar terms (the database stores plain dates).
 */
const day = (iso: string | Date) => (typeof iso === 'string' ? iso : iso.toISOString()).slice(0, 10);
const asDate = (iso: string) => new Date(`${day(iso)}T00:00:00Z`);

/** Last day of the half-month the date falls in: 15th for days 1–15, otherwise the month's last day. */
export function defaultPeriodEnd(start: string | Date): string {
  const d = asDate(day(start));
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (d.getUTCDate() <= 15) return new Date(Date.UTC(y, m, 15)).toISOString().slice(0, 10);
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
}

/** The usual half-month periods around a date: [start, end] for 1–15 or 16–end. */
export function halfMonthOf(date: string | Date): { start: string; end: string } {
  const d = asDate(day(date));
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() <= 15 ? 1 : 16)).toISOString().slice(0, 10);
  return { start, end: defaultPeriodEnd(start) };
}

/** Checks a from–to range: returns an error message, or null when fine. */
export function periodProblem(start: string, end: string): string | null {
  const a = asDate(start), b = asDate(end);
  if (isNaN(+a) || isNaN(+b)) return 'Invalid date';
  if (b < a) return 'The end date is before the start date';
  if ((+b - +a) / 86_400_000 > 62) return 'An issue can cover at most two months';
  return null;
}

/**
 * "1–15 December 2026", "16–31 December 2026", "25 December 2026 – 8 January 2027"; Hindi month names
 * for 'hi'. A single date (no end, or end = start) prints as one date (with the weekday when asked).
 */
export function periodLabel(start: string | Date, end: string | Date | null | undefined, lang: 'en' | 'hi', opts: { weekday?: boolean } = {}): string {
  const loc = lang === 'hi' ? 'hi-IN' : 'en-IN';
  const a = asDate(day(start));
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(loc, { timeZone: 'UTC', numberingSystem: 'latn', ...o } as Intl.DateTimeFormatOptions);
  const e = end ? asDate(day(end)) : null;
  if (!e || +e === +a) return fmt(a, { ...(opts.weekday ? { weekday: 'long' } : {}), day: 'numeric', month: 'long', year: 'numeric' });
  const sameYear = a.getUTCFullYear() === e.getUTCFullYear();
  if (sameYear && a.getUTCMonth() === e.getUTCMonth()) return `${a.getUTCDate()}–${e.getUTCDate()} ${fmt(a, { month: 'long' })} ${a.getUTCFullYear()}`;
  const left = fmt(a, sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
  return `${left} – ${fmt(e, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}
