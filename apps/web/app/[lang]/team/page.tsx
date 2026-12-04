import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { SectionHeader } from '@/components/news/Blocks';
import { getPublic } from '@/lib/site';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
export default async function TeamPage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const team = (await getPublic<{ slug: string; name: string; designation: string | null; beat: string | null; photo: string | null }[]>(`/team/${lang}`)) ?? [];
  return (
    <Shell lang={lang}>
      <div className="py-8">
        <SectionHeader title={t(lang).ui.team} lang={lang} as="h1" />
        {team.length === 0 ? (
          <p className="py-8 text-ink-2">{t(lang).ui.noStories}</p>
        ) : (
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {team.map((r) => (
              <li key={r.slug}>
                <Link href={`/${lang}/author/${r.slug}`} className="group flex items-center gap-3">
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-50 font-serif text-[22px] font-bold text-brand-navy-fg">
                    {r.photo ? <img src={r.photo} alt="" className="h-full w-full object-cover" /> : r.name.slice(0, 1)}
                  </span>
                  <span>
                    <span className="block font-serif text-[17px] font-semibold group-hover:underline">{r.name}</span>
                    <span className="block text-[13px] text-ink-2">{[r.designation, r.beat].filter(Boolean).join(' · ')}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Shell>
  );
}
