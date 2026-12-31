import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { getPublic } from '@/lib/site';
import { parseLang } from '@/lib/i18n';
import { longDateTime } from '@/lib/format';
import { NOTICE_KINDS, type PublicNotice } from '@/lib/notices';

export const dynamic = 'force-dynamic';
const ID = /^[0-9a-f-]{36}$/;

async function load(lang: string, id: string) {
  return ID.test(id) ? getPublic<PublicNotice>(`/notices/${lang}/${id}`, { revalidate: 60 }) : null;
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string; id: string }> }): Promise<Metadata> {
  const { lang, id } = await params;
  const n = parseLang(lang) ? await load(lang, id) : null;
  return n ? { title: n.title, description: n.body.slice(0, 160) } : {};
}

/** One public notice, exactly as given. */
export default async function NoticePage({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang: l, id } = await params;
  const lang = parseLang(l);
  if (!lang) notFound();
  const n = await load(lang, id);
  if (!n) notFound();
  const hi = lang === 'hi';
  return (
    <Shell lang={lang}>
      <article className="mx-auto max-w-[760px] py-8" data-testid="notice">
        <Link href={`/${lang}/notices?kind=${n.kind}`} className="text-[12.5px] font-bold uppercase tracking-[0.12em] text-brand-red-fg">{NOTICE_KINDS[n.kind]?.[hi ? 'hi' : 'en'] ?? n.kind}</Link>
        <h1 className="mt-2 font-serif text-[30px] font-bold leading-tight">{n.title}</h1>
        <p className="mt-2 text-[13px] text-ink-2">
          {hi ? 'प्रकाशित' : 'Published'}: {longDateTime(n.publishedAt, lang)}
          {n.reference ? ` · ${hi ? 'संदर्भ' : 'Ref.'} ${n.reference}` : ''}
        </p>
        <div className="mt-6 whitespace-pre-line border border-border bg-paper p-5 font-serif text-[17px] leading-relaxed">{n.body}</div>
        {n.placedBy && <p className="mt-3 text-[14px] text-ink-2">{hi ? 'सूचना दाता' : 'Placed by'}: {n.placedBy}</p>}
        <p className="mt-6 text-[12.5px] text-ink-2">{hi ? 'यह सूचना ग्राहक द्वारा दिए गए शब्दों में प्रकाशित है; Trieagle Times इसकी सामग्री के लिए उत्तरदायी नहीं है।' : 'This notice is published as given by the client; Trieagle Times is not responsible for its contents.'}</p>
        <p className="mt-4"><Link href={`/${lang}/notices`} className="text-[14px] font-semibold text-brand-navy-fg hover:underline">← {hi ? 'सभी सूचनाएँ' : 'All public notices'}</Link></p>
      </article>
    </Shell>
  );
}
