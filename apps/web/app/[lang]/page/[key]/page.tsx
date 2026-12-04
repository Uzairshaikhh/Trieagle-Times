import type { Metadata } from 'next';
import { extraLang } from '@/lib/translated';
import { TArticle, THome, TPage, TSearch, TSection, TVideo } from '@/components/translated/Translated';
import { notFound, permanentRedirect } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { ArticleBody } from '@/components/news/ArticleBody';
import { getPublic } from '@/lib/site';
import { longDateTime } from '@/lib/format';
import { parseLang } from '@/lib/i18n';
import { GrievanceForm } from '@/components/news/GrievanceForm';
import { privacyHref } from '@/lib/pages';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
interface Pg { key: string; title: string; body: unknown; updatedAt: string }
type P = Promise<{ lang: string; key: string }>;
const load = async (params: P) => {
  const { lang: l, key } = await params;
  const lang = parseLang(l);
  return lang && /^[a-z]+$/.test(key) ? { lang, p: await getPublic<Pg>(`/page/${lang}/${key}`) } : null;
};
export async function generateMetadata({ params }: { params: P }): Promise<Metadata> {
  const r = await load(params);
  return r?.p ? { title: r.p.title } : {};
}
/** Publisher-authored pages (policies, About, Code of Ethics…). Unpublished pages are 404. */
export default async function StaticPage({ params }: { params: P }) {
  const ext = await extraLang((await params).lang);
  if (ext) {
    const key = (await params).key;
    const out = /^[a-z]+$/.test(key) ? await TPage({ lang: ext, pageKey: key }) : null;
    if (!out) notFound();
    return out;
  }
  const { lang: l0, key: k0 } = await params;
  // Contact and Advertise have their own pages (with their forms).
  if ((k0 === 'contact' || k0 === 'advertise') && parseLang(l0)) permanentRedirect(`/${l0}/${k0}`);
  const r = await load(params);
  if (!r?.p) notFound();
  const withForm = r.p.key === 'grievance' || r.p.key === 'corrections';
  const hi = r.lang === 'hi';
  return (
    <Shell lang={r.lang}>
      <article className="mx-auto max-w-[760px] py-8 sm:py-10" lang={r.lang}>
        <h1 className="font-serif text-[30px] font-bold leading-tight sm:text-[36px]">{r.p.title}</h1>
        <p className="mt-2 text-[13px] text-ink-2">{r.lang === 'hi' ? 'अंतिम अपडेट' : 'Last updated'}: {longDateTime(r.p.updatedAt, r.lang)}</p>
        <div className="mt-8"><ArticleBody body={r.p.body} lang={r.lang} /></div>
        {withForm && (
          <section aria-labelledby="page-form" className="mt-12 border-t-2 border-ink pt-6">
            <h2 id="page-form" className="mb-2 font-serif text-[24px] font-bold">
              {r.p.key === 'corrections' ? (hi ? 'सुधार का अनुरोध या शिकायत भेजें' : 'Request a correction or make a complaint') : hi ? 'शिकायत दर्ज करें' : 'Submit a grievance'}
            </h2>
            <p className="mb-5 text-[14px] text-ink-2">{hi ? 'हर अनुरोध एक टिकट नंबर के साथ दर्ज होता है, जो भेजने के बाद आपको दिखाया जाता है।' : 'Every request is recorded with a ticket number, shown to you after you submit.'}</p>
            <GrievanceForm lang={r.lang} category={r.p.key === 'corrections' ? 'CORRECTION' : 'COMPLAINT'} privacyHref={await privacyHref(r.lang)} />
          </section>
        )}
      </article>
    </Shell>
  );
}
