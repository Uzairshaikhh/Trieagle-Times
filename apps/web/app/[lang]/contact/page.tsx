import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { SectionHeader } from '@/components/news/Blocks';
import { ArticleBody } from '@/components/news/ArticleBody';
import { GrievanceForm } from '@/components/news/GrievanceForm';
import { getPublic } from '@/lib/site';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
/** Contact details and the Grievance Officer's text come from publisher-published pages; the form always works. */
export default async function ContactPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ subject?: string; url?: string }> }) {
  const lang = parseLang((await params).lang);
  const sp = await searchParams;
  const subject = typeof sp.subject === 'string' ? sp.subject.slice(0, 200) : undefined;
  const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
  const relatedUrl = typeof sp.url === 'string' && sp.url.startsWith(SITE) ? sp.url.slice(0, 500) : undefined; // only our own story links
  if (!lang) notFound();
  const [contact, grievance] = await Promise.all([getPublic<{ title: string; body: unknown }>(`/page/${lang}/contact`), getPublic<{ title: string; body: unknown }>(`/page/${lang}/grievance`)]);
  return (
    <Shell lang={lang}>
      <div className={`mx-auto grid gap-12 py-10 ${contact || grievance ? 'max-w-[1080px] lg:grid-cols-2' : 'max-w-[720px]'}`}>
        <section>
          <SectionHeader title={contact?.title ?? t(lang).ui.contact} lang={lang} as="h1" />
          {contact && <ArticleBody body={contact.body} lang={lang} />}
          {grievance && (
            <div className="mt-8">
              <h2 className="mb-3 font-serif text-[22px] font-bold">{grievance.title}</h2>
              <ArticleBody body={grievance.body} lang={lang} />
            </div>
          )}
        </section>
        <section aria-labelledby="gf">
          <h2 id="gf" className="mb-2 font-serif text-[22px] font-bold">{lang === 'hi' ? 'शिकायत या सुधार का अनुरोध' : 'Submit a grievance or correction request'}</h2>
          <p className="mb-5 text-[14px] text-ink-2">{lang === 'hi' ? 'हर अनुरोध एक टिकट नंबर के साथ दर्ज होता है, जो भेजने के बाद आपको दिखाया जाता है।' : 'Every request is recorded with a ticket number, shown to you after you submit.'}</p>
          <GrievanceForm lang={lang} subject={subject} relatedUrl={relatedUrl} />
        </section>
      </div>
    </Shell>
  );
}
