import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { GRIEVANCE_CATEGORIES, type GrievanceCategory } from '@trieagle/shared';
import { Shell } from '@/components/news/Shell';
import { SectionHeader } from '@/components/news/Blocks';
import { ArticleBody } from '@/components/news/ArticleBody';
import { GrievanceForm } from '@/components/news/GrievanceForm';
import { getPublic } from '@/lib/site';
import { privacyHref, publishedPages, siteContact } from '@/lib/pages';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (never at build time). */
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const l = (await params).lang;
  return { title: l === 'hi' ? 'संपर्क करें' : 'Contact Us', alternates: { canonical: `/${l}/contact` } };
}

const GROUPS = (hi: boolean) =>
  [
    { title: hi ? 'सामान्य पूछताछ' : 'General enquiries', rows: [['org.legalName', ''], ['org.address', ''], ['org.email', hi ? 'ईमेल' : 'Email'], ['org.phone', hi ? 'फ़ोन' : 'Phone'], ['org.hours', hi ? 'कार्यालय समय' : 'Office hours']] },
    { title: hi ? 'न्यूज़रूम और ख़बरों की जानकारी' : 'Newsroom and news tips', rows: [['editor.email', hi ? 'ईमेल' : 'Email'], ['corrections.email', hi ? 'सुधार' : 'Corrections']] },
    { title: hi ? 'विज्ञापन' : 'Advertising', rows: [['ads.email', hi ? 'ईमेल' : 'Email'], ['ads.phone', hi ? 'फ़ोन' : 'Phone']] },
    { title: hi ? 'शिकायत अधिकारी' : 'Grievance Officer', rows: [['grievance.name', ''], ['grievance.designation', ''], ['grievance.email', hi ? 'ईमेल' : 'Email'], ['grievance.phone', hi ? 'फ़ोन' : 'Phone'], ['grievance.address', hi ? 'पता' : 'Address']] },
    { title: hi ? 'गोपनीयता संबंधी अनुरोध' : 'Privacy requests', rows: [['privacy.email', hi ? 'ईमेल' : 'Email']] },
  ] as const;

function Value({ k, v }: { k: string; v: string }) {
  if (k.endsWith('.email')) return <a href={`mailto:${v}`} className="text-navy underline underline-offset-2">{v}</a>;
  if (k.endsWith('.phone')) return <a href={`tel:${v.replace(/[^\d+]/g, '')}`} className="text-navy underline underline-offset-2">{v}</a>;
  return <span className="whitespace-pre-line">{v}</span>;
}

/**
 * Contact Us. The publisher's published page text when there is one; otherwise only the
 * contact details the publisher has filled in (nothing is invented). The form always works.
 */
export default async function ContactPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ subject?: string; url?: string; type?: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const hi = lang === 'hi';
  const sp = await searchParams;
  const subject = typeof sp.subject === 'string' ? sp.subject.slice(0, 200) : undefined;
  const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
  const relatedUrl = typeof sp.url === 'string' && sp.url.startsWith(SITE) ? sp.url.slice(0, 500) : undefined; // only our own story links
  const type = String(sp.type ?? '').toUpperCase();
  const category = (GRIEVANCE_CATEGORIES as readonly string[]).includes(type) ? (type as GrievanceCategory) : subject ? 'CORRECTION' : 'COMPLAINT';
  const [page, contact, pages, privacy] = await Promise.all([getPublic<{ title: string; body: unknown }>(`/page/${lang}/contact`), siteContact(), publishedPages(lang), privacyHref(lang)]);
  const groups = GROUPS(hi)
    .map((g) => ({ ...g, rows: g.rows.filter(([k]) => contact[k]) }))
    .filter((g) => g.rows.length);
  const linked = (key: string) => pages.find((p) => p.key === key);
  return (
    <Shell lang={lang}>
      <div className="mx-auto grid max-w-[1080px] gap-10 py-8 sm:py-10 lg:grid-cols-2 lg:gap-12">
        <section>
          <SectionHeader title={page?.title ?? t(lang).ui.contact} lang={lang} as="h1" />
          {page ? (
            <ArticleBody body={page.body} lang={lang} />
          ) : (
            <div className="space-y-6" data-testid="contact-details">
              {groups.map((g) => (
                <div key={g.title}>
                  <h2 className="mb-2 font-serif text-[19px] font-bold">{g.title}</h2>
                  <dl className="space-y-1 text-[15px]">
                    {g.rows.map(([k, label]) => (
                      <div key={k} className="flex flex-wrap gap-x-2">
                        {label && <dt className="text-ink-2">{label}:</dt>}
                        <dd><Value k={k} v={contact[k]!} /></dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
              {!groups.length && <p className="text-[15px] text-ink-2">{hi ? 'कृपया इस पृष्ठ के फ़ॉर्म से हमसे संपर्क करें।' : 'Please contact us using the form on this page.'}</p>}
            </div>
          )}
          <ul className="mt-8 space-y-1.5 border-t border-border pt-5 text-[14.5px]">
            <li><Link href={`/${lang}/advertise`} className="text-navy underline underline-offset-2">{hi ? 'हमारे साथ विज्ञापन दें' : 'Advertise with Us'}</Link></li>
            {['corrections', 'grievance', 'privacy'].map((k) => linked(k) && <li key={k}><Link href={`/${lang}/page/${k}`} className="text-navy underline underline-offset-2">{linked(k)!.title}</Link></li>)}
          </ul>
        </section>
        <section aria-labelledby="gf">
          <h2 id="gf" className="mb-2 font-serif text-[22px] font-bold">{hi ? 'हमें लिखें' : 'Write to us'}</h2>
          <p className="mb-5 text-[14px] text-ink-2">{hi ? 'शिकायत, सुधार का अनुरोध, गोपनीयता अनुरोध या कोई अन्य संदेश। हर अनुरोध एक टिकट नंबर के साथ दर्ज होता है, जो भेजने के बाद आपको दिखाया जाता है।' : 'A complaint, correction request, privacy request or any other message. Every request is recorded with a ticket number, shown to you after you submit.'}</p>
          <GrievanceForm lang={lang} subject={subject} relatedUrl={relatedUrl} category={category} privacyHref={privacy} />
        </section>
      </div>
    </Shell>
  );
}
