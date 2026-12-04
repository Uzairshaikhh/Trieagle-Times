import type { Metadata } from 'next';
import { extraLang } from '@/lib/translated';
import { TArticle, THome, TPage, TSearch, TSection, TVideo } from '@/components/translated/Translated';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { ArticleBody } from '@/components/news/ArticleBody';
import { getPublic } from '@/lib/site';
import { longDateTime } from '@/lib/format';
import { parseLang } from '@/lib/i18n';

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
  const r = await load(params);
  if (!r?.p) notFound();
  return (
    <Shell lang={r.lang}>
      <article className="mx-auto max-w-[760px] py-10" lang={r.lang}>
        <h1 className="font-serif text-[36px] font-bold leading-tight">{r.p.title}</h1>
        <p className="mt-2 text-[13px] text-ink-2">{r.lang === 'hi' ? 'अंतिम अपडेट' : 'Last updated'}: {longDateTime(r.p.updatedAt, r.lang)}</p>
        <div className="mt-8"><ArticleBody body={r.p.body} lang={r.lang} /></div>
      </article>
    </Shell>
  );
}
