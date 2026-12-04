import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { EpaperReader } from '@/components/news/EpaperReader';
import { getPublic, type EpaperIssue } from '@/lib/site';
import { parseLang, t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const load = (id: string) => (UUID.test(id) ? getPublic<EpaperIssue>(`/epaper-issue/${id}`) : Promise.resolve(null));
const dateLabel = (d: string, lang: 'en' | 'hi') => new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

export async function generateMetadata({ params }: { params: Promise<{ lang: string; id: string }> }): Promise<Metadata> {
  const { lang: l, id } = await params;
  const lang = parseLang(l);
  const e = lang ? await load(id) : null;
  if (!lang || !e) return {};
  const title = `${t(lang).ui.epaper}: ${e.edition.name}, ${dateLabel(e.issueDate, lang)}`;
  return { title, openGraph: { title, images: [e.cover] }, alternates: { canonical: `/${lang}/epaper/${e.id}` } };
}

export default async function EpaperIssuePage({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang: l, id } = await params;
  const lang = parseLang(l);
  if (!lang) notFound();
  const e = await load(id);
  if (!e || e.language !== lang) notFound();
  const hi = lang === 'hi';
  const title = `${e.publication} — ${e.edition.name}, ${dateLabel(e.issueDate, lang)}`;
  return (
    <Shell lang={lang}>
      <div className="py-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2">
          <nav aria-label={hi ? 'ब्रेडक्रम्ब' : 'Breadcrumb'}><Link href={`/${lang}/epaper`} className="hover:text-brand-red-fg">{t(lang).ui.epaper}</Link> › {e.edition.name}</nav>
          <div className="flex gap-3">
            <Link href={`/${lang}/epaper`} className="font-semibold hover:text-brand-red-fg">{hi ? 'अन्य संस्करण' : 'Other editions'}</Link>
            <Link href={`/${hi ? 'en' : 'hi'}/epaper`} lang={hi ? 'en' : 'hi'} className="font-semibold hover:text-brand-red-fg">{hi ? 'English E-Paper' : 'हिंदी ई-पेपर'}</Link>
          </div>
        </div>
        <h1 className="font-serif text-[26px] font-bold leading-tight sm:text-[30px]">{e.edition.name} · {dateLabel(e.issueDate, lang)}</h1>
        <p className="mb-4 text-[14px] text-ink-2">{hi ? `अंक ${e.issueNumber}${e.volumeNumber ? ` · खंड ${e.volumeNumber}` : ''} · ${e.pageCount} पृष्ठ · निःशुल्क` : `Issue ${e.issueNumber}${e.volumeNumber ? ` · Volume ${e.volumeNumber}` : ''} · ${e.pageCount} pages · free to read`}</p>
        <EpaperReader issue={e} lang={lang} title={title} />
        {e.previous.length > 0 && (
          <section className="mt-8" aria-labelledby="ep-prev">
            <h2 id="ep-prev" className="mb-3 font-serif text-[20px] font-bold">{hi ? 'इस संस्करण के पिछले अंक' : 'Earlier issues of this edition'}</h2>
            <ul className="flex flex-wrap gap-2">{e.previous.map((p) => <li key={p.id}><Link href={`/${lang}/epaper/${p.id}`} className="inline-block border border-border px-3 py-1.5 text-[14px] hover:border-brand-red hover:text-brand-red-fg">{dateLabel(p.issueDate, lang)}</Link></li>)}</ul>
          </section>
        )}
      </div>
    </Shell>
  );
}
