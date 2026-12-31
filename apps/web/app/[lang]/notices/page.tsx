import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pager, Shell } from '@/components/news/Shell';
import { SectionHeader } from '@/components/news/Blocks';
import { getPublic } from '@/lib/site';
import { parseLang } from '@/lib/i18n';
import { longDateTime } from '@/lib/format';
import { NOTICE_KINDS, type PublicNotice } from '@/lib/notices';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const hi = (await params).lang === 'hi';
  return { title: hi ? 'सार्वजनिक सूचनाएँ' : 'Public notices', description: hi ? 'कानूनी सूचनाएँ, नाम परिवर्तन, खोए दस्तावेज़ और निविदाएँ।' : 'Legal notices, change of name, lost documents and tenders published in Trieagle Times.' };
}

/** Public notices, exactly as given by the client; filter by kind. */
export default async function NoticesPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ kind?: string; page?: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const sp = await searchParams;
  const kind = sp.kind && NOTICE_KINDS[sp.kind] ? sp.kind : '';
  const page = Math.max(1, Number(sp.page) || 1);
  const data = await getPublic<{ items: PublicNotice[]; page: number; pages: number }>(`/notices/${lang}?${new URLSearchParams({ ...(kind ? { kind } : {}), page: String(page) })}`, { revalidate: 60 });
  const hi = lang === 'hi';
  const chip = (k: string, label: string) => (
    <Link key={k || 'all'} href={`/${lang}/notices${k ? `?kind=${k}` : ''}`} aria-current={kind === k ? 'page' : undefined} className={`rounded-full border px-3 py-1 text-[13px] font-semibold ${kind === k ? 'border-brand-navy bg-brand-navy text-white' : 'border-border text-ink hover:border-brand-red'}`}>
      {label}
    </Link>
  );
  return (
    <Shell lang={lang}>
      <div className="mx-auto max-w-[920px] py-8" data-testid="notices-page">
        <SectionHeader title={hi ? 'सार्वजनिक सूचनाएँ' : 'Public notices'} lang={lang} as="h1" />
        <p className="mb-4 text-[14.5px] text-ink-2">
          {hi ? 'सूचनाएँ ग्राहक द्वारा दिए गए शब्दों में ही प्रकाशित की जाती हैं। सूचना देने के लिए ' : 'Notices are published exactly as given by the client. To place a notice, '}
          <Link href={`/${lang}/advertise`} className="font-semibold text-brand-navy-fg underline">{hi ? 'हमसे संपर्क करें' : 'contact our advertising desk'}</Link>.
        </p>
        <nav className="mb-6 flex flex-wrap gap-2">{[chip('', hi ? 'सभी' : 'All'), ...Object.entries(NOTICE_KINDS).map(([k, v]) => chip(k, hi ? v.hi : v.en))]}</nav>
        {!data?.items.length ? (
          <p className="py-10 text-[15px] text-ink-2">{hi ? 'अभी कोई सूचना नहीं है।' : 'No notices at the moment.'}</p>
        ) : (
          <ul className="space-y-4">
            {data.items.map((n) => (
              <li key={n.id} className="border border-border bg-paper p-4">
                <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-brand-red-fg">{NOTICE_KINDS[n.kind]?.[hi ? 'hi' : 'en'] ?? n.kind}</p>
                <h2 className="mt-1 font-serif text-[19px] font-semibold leading-snug"><Link href={`/${lang}/notices/${n.id}`} className="hover:underline">{n.title}</Link></h2>
                <p className="mt-1.5 line-clamp-3 whitespace-pre-line text-[14.5px] leading-relaxed text-ink-2">{n.body}</p>
                <p className="mt-2 text-[12.5px] text-ink-2">{longDateTime(n.publishedAt, lang)}{n.placedBy ? ` · ${n.placedBy}` : ''}</p>
              </li>
            ))}
          </ul>
        )}
        {data && <Pager page={data.page} pages={data.pages} base={`/${lang}/notices${kind ? `?kind=${kind}` : ''}`} lang={lang} />}
      </div>
    </Shell>
  );
}
