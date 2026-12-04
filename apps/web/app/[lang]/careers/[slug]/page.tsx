import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { ApplyForm } from '@/components/ApplyForm';
import { CAREERS_NOTICE, EMPLOYMENT_LABEL, experienceLabel, fmtDate, getJob } from '@/lib/careers';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request: a vacancy must appear the moment HR publishes it, and an
 * API outage must never be cached into the page (it was, under build-time ISR). */
export const dynamic = 'force-dynamic';

type Params = Promise<{ lang: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { lang: l, slug } = await params;
  const lang = parseLang(l) ?? 'en';
  const job = await getJob(decodeURIComponent(slug));
  if (!job || job === 'error') return { title: t(lang).careers.title };
  return { title: `${job.title} — ${t(lang).careers.kicker}`, description: job.description.slice(0, 160), alternates: { canonical: `/${lang}/careers/${slug}` } };
}

/** Plain-text job copy: blank lines separate paragraphs; requirement lines become a list. */
const paragraphs = (s: string) => s.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
const lines = (s: string) => s.split('\n').map((l) => l.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);

export default async function JobPage({ params }: { params: Params }) {
  const { lang: l, slug } = await params;
  const lang = parseLang(l);
  if (!lang) notFound();
  const job = await getJob(decodeURIComponent(slug));
  if (job === null) notFound();
  const c = t(lang).careers;

  const jobPostingLd =
    job !== 'error'
      ? {
          '@context': 'https://schema.org',
          '@type': 'JobPosting',
          title: job.title,
          description: job.description,
          datePosted: job.publishedAt,
          validThrough: job.applicationDeadline ?? undefined,
          employmentType: job.employmentType,
          hiringOrganization: { '@type': 'Organization', name: 'Trieagle Times' },
          jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: job.location, addressCountry: 'IN' } },
        }
      : null;

  return (
    <Shell lang={lang}>
      <div className="mx-auto max-w-[1080px] py-10">
        <Link href={`/${lang}/careers`} className="text-[13px] text-ink-2 hover:text-ink">
          ← {c.back}
        </Link>
        {job === 'error' ? (
          <p className="py-10 text-ink-2">{c.unavailable}</p>
        ) : (
          <>
            {jobPostingLd && job.acceptingApplications && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jobPostingLd).replace(/</g, '\\u003c') }} />}
            <article lang={job.language} className="mt-4 grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
              <div>
                {job.department && <p className="kicker text-brand-red-fg">{job.department}</p>}
                <h1 className="mt-2 font-serif text-[34px] font-bold leading-tight md:text-[42px]">{job.title}</h1>
                <h2 className="mt-8 border-t border-ink pt-3 text-[13px] font-semibold uppercase tracking-wider" lang={lang}>
                  {c.about}
                </h2>
                <div className="mt-3 space-y-4 font-serif text-[17px] leading-[1.7]">
                  {paragraphs(job.description).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
                {job.requirements && (
                  <>
                    <h2 className="mt-8 border-t border-ink pt-3 text-[13px] font-semibold uppercase tracking-wider" lang={lang}>
                      {c.requirements}
                    </h2>
                    <ul className="mt-3 list-disc space-y-1.5 pl-5 font-serif text-[17px] leading-[1.6]">
                      {lines(job.requirements).map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              <aside lang={lang} className="self-start border-t-2 border-ink pt-3">
                <dl className="space-y-3 text-[14px]">
                  {(
                    [
                      [c.location, job.location],
                      [c.type, EMPLOYMENT_LABEL[lang][job.employmentType]],
                      [c.experience, experienceLabel(lang, job.experienceMinYears, job.experienceMaxYears)],
                      [c.positions, job.positions ? String(job.positions) : null],
                      [c.salary, job.salaryRange],
                      [c.deadline, job.applicationDeadline ? fmtDate(lang, job.applicationDeadline) : c.noDeadline],
                    ] as const
                  )
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt className="text-[12px] font-semibold uppercase tracking-wider text-ink-2">{k}</dt>
                        <dd className="mt-0.5">{v}</dd>
                      </div>
                    ))}
                </dl>
              </aside>
            </article>

            <section id="apply" lang={lang} className="mt-14 max-w-2xl border-t-2 border-ink pt-4">
              <h2 className="font-serif text-[26px] font-bold">{c.apply}</h2>
              {job.acceptingApplications ? (
                <ApplyForm lang={lang} slug={job.slug} noticeVersion={job.noticeVersion!} notice={CAREERS_NOTICE[lang]} />
              ) : (
                <p className="mt-4 border-l-[3px] border-rule bg-warm px-4 py-3 text-[15px]">{c.closed}</p>
              )}
            </section>
          </>
        )}
      </div>
    </Shell>
  );
}
