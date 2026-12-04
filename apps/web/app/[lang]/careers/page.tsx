import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SectionLabel } from '@trieagle/ui';
import { Shell } from '@/components/news/Shell';
import { EMPLOYMENT_LABEL, experienceLabel, fmtDate, getJobs } from '@/lib/careers';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request: a vacancy must appear the moment HR publishes it, and an
 * API outage must never be cached into the page (it was, under build-time ISR). */
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const lang = parseLang((await params).lang) ?? 'en';
  return { title: t(lang).careers.title, alternates: { canonical: `/${lang}/careers`, languages: { en: '/en/careers', hi: '/hi/careers' } } };
}

export default async function CareersPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const jobs = await getJobs();
  const c = t(lang).careers;

  return (
    <Shell lang={lang}>
      <div className="mx-auto max-w-[1080px] py-12">
        <SectionLabel as="p">{c.kicker}</SectionLabel>
        <h1 className="mt-3 font-serif text-[36px] font-bold leading-tight md:text-[44px]">{c.title}</h1>
        <p className="mt-3 max-w-2xl font-serif text-[18px] leading-relaxed text-ink-2">{c.intro}</p>

        <section className="mt-10 border-t-2 border-ink">
          {jobs === null ? (
            <p className="py-10 text-[15px] text-ink-2">{c.unavailable}</p>
          ) : jobs.length === 0 ? (
            <p className="py-10 text-[15px] text-ink-2">{c.none}</p>
          ) : (
            <ul className="divide-y divide-border">
              {jobs.map((j) => {
                const exp = experienceLabel(lang, j.experienceMinYears, j.experienceMaxYears);
                return (
                  <li key={j.slug}>
                    <Link href={`/${lang}/careers/${encodeURIComponent(j.slug)}`} className="group grid gap-2 py-6 md:grid-cols-[1fr_auto] md:items-baseline">
                      <div>
                        {j.department && <p className="kicker text-brand-red-fg">{j.department}</p>}
                        <h2 lang={j.language} className="mt-1 font-serif text-[22px] font-semibold leading-snug group-hover:underline">
                          {j.title}
                        </h2>
                        <p className="mt-1.5 text-[14px] text-ink-2">
                          {[j.location, EMPLOYMENT_LABEL[lang][j.employmentType], exp].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <p className="text-[13px] text-ink-2 md:text-right">
                        {j.applicationDeadline ? `${c.deadline} ${fmtDate(lang, j.applicationDeadline)}` : c.noDeadline}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Shell>
  );
}
