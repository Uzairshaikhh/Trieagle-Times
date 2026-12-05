import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { SectionHeader } from '@/components/news/Blocks';
import { getPublic, type Card } from '@/lib/site';
import { parseLang } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

interface ByDate { date: string; today: string; items: Card[]; previous: string | null; next: string | null }

const L = {
  en: { title: 'News by date', pick: 'Choose a date', go: 'Show', prev: 'Earlier', next: 'Later', today: 'Today', none: 'No stories were published on this date.', count: (n: number) => `${n} ${n === 1 ? 'story' : 'stories'}` },
  hi: { title: 'तारीख़ के अनुसार ख़बरें', pick: 'तारीख़ चुनें', go: 'दिखाएँ', prev: 'पहले', next: 'बाद में', today: 'आज', none: 'इस तारीख़ को कोई ख़बर प्रकाशित नहीं हुई।', count: (n: number) => `${n} ख़बरें` },
};
const longDay = (d: string, lang: 'en' | 'hi') => new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const time = (iso: string | null, lang: 'en' | 'hi') => (iso ? new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '');

export async function generateMetadata({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ d?: string }> }): Promise<Metadata> {
  const lang = (await params).lang === 'hi' ? 'hi' : 'en';
  const d = (await searchParams).d;
  return { title: d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${L[lang].title}: ${longDay(d, lang)}` : L[lang].title };
}

/**
 * News by date: every story published on a chosen day (India time), grouped by section.
 * Earlier / Later jump to the nearest day that has stories; the calendar picks any date.
 */
export default async function ByDatePage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ d?: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const s = L[lang];
  const want = (await searchParams).d;
  const q = want && /^\d{4}-\d{2}-\d{2}$/.test(want) ? `?date=${want}` : '';
  const data = await getPublic<ByDate>(`/by-date/${lang}${q}`);
  if (!data) notFound();
  // Group by section, in the order sections first appear (newest story first).
  const groups: { slug: string; name: string; items: Card[] }[] = [];
  for (const c of data.items) {
    let g = groups.find((x) => x.slug === c.section.slug);
    if (!g) groups.push((g = { slug: c.section.slug, name: c.section.name, items: [] }));
    g.items.push(c);
  }
  const nav = 'inline-flex h-10 items-center gap-1 border border-border bg-paper px-3 text-[14px] font-semibold hover:border-ink-2';
  return (
    <Shell lang={lang}>
      <div className="mx-auto max-w-[900px] py-8" data-testid="by-date">
        <SectionHeader title={s.title} lang={lang} as="h1" />
        <div className="mb-6 flex flex-wrap items-end gap-3">
          {data.previous ? <Link href={`/${lang}/date?d=${data.previous}`} className={nav} rel="prev">‹ {s.prev}</Link> : <span className={`${nav} opacity-40`} aria-disabled="true">‹ {s.prev}</span>}
          <form action={`/${lang}/date`} className="flex items-end gap-2">
            <label className="flex flex-col gap-1 text-[13px] font-medium">
              {s.pick}
              <input type="date" name="d" defaultValue={data.date} max={data.today} required className="h-10 border border-border bg-paper px-2 text-[15px]" />
            </label>
            <button type="submit" className="h-10 bg-navy-solid px-4 text-[14px] font-semibold text-white">{s.go}</button>
          </form>
          {data.next ? <Link href={`/${lang}/date?d=${data.next}`} className={nav} rel="next">{s.next} ›</Link> : <span className={`${nav} opacity-40`} aria-disabled="true">{s.next} ›</span>}
          {data.date !== data.today && <Link href={`/${lang}/date`} className="ml-auto self-center text-[14px] font-semibold text-navy underline">{s.today}</Link>}
        </div>
        <h2 className="border-b-2 border-ink pb-2 font-serif text-[24px] font-bold">
          {longDay(data.date, lang)} <span className="text-[15px] font-normal text-ink-2">· {s.count(data.items.length)}</span>
        </h2>
        {!data.items.length && <p className="py-10 text-center text-[16px] text-ink-2" data-testid="by-date-empty">{s.none}</p>}
        {groups.map((g) => (
          <section key={g.slug} className="mt-6" aria-label={g.name}>
            <h3 className="kicker mb-2 text-brand-red-fg"><Link href={`/${lang}/${g.slug}`}>{g.name}</Link></h3>
            <ul className="divide-y divide-border border-y border-border">
              {g.items.map((c) => (
                <li key={c.id} className="flex items-start gap-4 py-3">
                  <time dateTime={c.publishedAt ?? undefined} className="w-[72px] shrink-0 pt-0.5 text-[13px] tabular-nums text-ink-2">{time(c.publishedAt, lang)}</time>
                  <div className="min-w-0 flex-1">
                    <Link href={c.path} className="font-serif text-[17px] font-semibold leading-snug hover:underline">{c.headline}</Link>
                    {c.summary && <p className="mt-1 line-clamp-2 text-[14px] text-ink-2">{c.summary}</p>}
                  </div>
                  {c.image?.thumb && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.image.thumb} alt="" loading="lazy" className="hidden h-[64px] w-[96px] shrink-0 object-cover sm:block" />
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Shell>
  );
}
