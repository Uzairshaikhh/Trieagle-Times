import Link from 'next/link';
import { periodLabel } from '@trieagle/shared';
import { notFound } from 'next/navigation';
import { cx } from '@trieagle/ui';
import { Shell, Pager } from '@/components/news/Shell';
import { EpaperLanguageTabs } from '@/components/news/EpaperLanguageTabs';
import { SectionHeader } from '@/components/news/Blocks';
import { getPublic, type EpaperCard, type EpaperList } from '@/lib/site';
import { parseLang, t } from '@/lib/i18n';
import type { LanguageCode } from '@trieagle/shared';

export const dynamic = 'force-dynamic';

// "1–15 December 2026" for an issue covering a range; the full date (with weekday) for a single day.
const longDate = (e: { issueDate: string; periodEnd?: string | null }, lang: LanguageCode) => periodLabel(e.issueDate, e.periodEnd, lang === 'hi' ? 'hi' : 'en', { weekday: true });

/** Today's date in India (YYYY-MM-DD): an issue is “today's paper” only on its own date. */
const todayIst = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

function Cover({ e, lang, big }: { e: EpaperCard; lang: LanguageCode; big?: boolean }) {
  return (
    <Link href={e.path} className="group block">
      <div className="overflow-hidden border border-border bg-white shadow-sm transition group-hover:shadow-md">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={e.cover} alt={`${e.edition.name} — ${longDate(e, lang)}, ${lang === 'hi' ? 'पहला पृष्ठ' : 'front page'}`} loading="lazy" className="aspect-[1/1.42] w-full object-cover object-top" />
      </div>
      <div className={cx('mt-2', big ? 'text-[17px]' : 'text-[14px]')}>
        <div className="font-semibold group-hover:text-brand-red-fg">{e.edition.name}</div>
        <div className="text-ink-2">{longDate(e, lang)}</div>
        <div className="text-[12px] text-ink-3">{lang === 'hi' ? `अंक ${e.issueNumber} · ${e.pageCount} पृष्ठ` : `Issue ${e.issueNumber} · ${e.pageCount} pages`}</div>
      </div>
    </Link>
  );
}

/** Free e-paper archive: every issue the Super Admin approved and published, by edition and date. */
export default async function EpaperPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ edition?: string; date?: string; page?: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const sp = await searchParams;
  const edition = sp.edition?.slice(0, 60) ?? '';
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : '';
  const page = Math.max(1, Number(sp.page) || 1);
  const q = new URLSearchParams({ page: String(page), ...(edition ? { edition } : {}), ...(date ? { date } : {}) });
  const data = await getPublic<EpaperList>(`/epaper/${lang}?${q}`);
  const hi = lang === 'hi';
  const filtered = Boolean(edition || date);
  // The latest editions are shown above; on the first unfiltered page the archive lists only earlier issues.
  const archive = (data?.items ?? []).filter((e) => filtered || page > 1 || !data?.latest.some((l) => l.id === e.id));
  return (
    <Shell lang={lang}>
      <div className="py-8">
        <SectionHeader title={t(lang).ui.epaper} lang={lang} as="h1" />
        <EpaperLanguageTabs lang={lang} />
        <p className="mb-6 max-w-[720px] text-ink-2">{hi ? 'Trieagle Times का ई-पेपर सभी पाठकों के लिए निःशुल्क है — मुद्रित अख़बार जैसा ही, पृष्ठ-दर-पृष्ठ।' : 'The Trieagle Times e-paper is free for every reader — the printed newspaper, page by page.'}</p>

        {!data || (!data.total && !filtered) ? (
          <div className="border border-border bg-paper-2 p-8 text-center">
            <p className="font-serif text-[19px]">{hi ? 'अभी कोई ई-पेपर प्रकाशित नहीं हुआ है।' : 'No e-paper has been published yet.'}</p>
            <p className="mt-2 text-ink-2">{hi ? 'पहला मुद्रित संस्करण स्वीकृत और प्रकाशित होते ही यहाँ दिखाई देगा।' : 'The first print issue will appear here as soon as it is approved and published.'}</p>
            <Link href={`/${lang}/latest`} className="mt-4 inline-block font-semibold text-brand-red-fg hover:underline">{t(lang).ui.latest} →</Link>
          </div>
        ) : (
          <>
            {!filtered && page === 1 && data.latest.length > 0 && (
              <section aria-labelledby="ep-latest" className="mb-10">
                <h2 id="ep-latest" className="mb-4 font-serif text-[22px] font-bold">{data.latest.every((e) => e.issueDate.slice(0, 10) <= todayIst() && (e.periodEnd ?? e.issueDate).slice(0, 10) >= todayIst()) ? (hi ? 'मौजूदा अंक' : 'Current issue') : hi ? 'ताज़ा अंक' : 'Latest edition'}</h2>
                <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4">{data.latest.map((e) => <Cover key={e.id} e={e} lang={lang} big />)}</div>
              </section>
            )}
            <form className="mb-6 flex flex-wrap items-end gap-3 border-y border-border py-4" action={`/${lang}/epaper`}>
              <label className="flex flex-col text-[13px] font-medium">
                {hi ? 'संस्करण' : 'Edition'}
                <select name="edition" defaultValue={edition} className="mt-1 h-10 min-w-[200px] border border-border bg-paper px-2 text-[15px]">
                  <option value="">{hi ? 'सभी संस्करण' : 'All editions'}</option>
                  {data.editions.map((e) => <option key={e.slug} value={e.slug}>{e.name}</option>)}
                </select>
              </label>
              <label className="flex flex-col text-[13px] font-medium">
                {hi ? 'तारीख' : 'Date'}
                <input type="date" name="date" defaultValue={date} className="mt-1 h-10 border border-border bg-paper px-2 text-[15px]" />
              </label>
              <button className="h-10 bg-brand-navy px-5 font-semibold text-white">{hi ? 'खोजें' : 'Show'}</button>
              {filtered && <Link href={`/${lang}/epaper`} className="h-10 px-2 leading-10 text-brand-red-fg hover:underline">{hi ? 'साफ़ करें' : 'Clear'}</Link>}
            </form>
            <h2 className="mb-4 font-serif text-[22px] font-bold">{hi ? 'पुराने अंक' : 'Archive'}</h2>
            {archive.length ? (
              <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 lg:grid-cols-6">{archive.map((e) => <Cover key={e.id} e={e} lang={lang} />)}</div>
            ) : (
              <p className="py-6 text-ink-2">{filtered ? (hi ? 'इस संस्करण या तारीख का कोई अंक नहीं मिला।' : 'No issue was published for this edition or date.') : hi ? 'पिछले अंक यहाँ दिखाई देंगे।' : 'Earlier issues will appear here.'}</p>
            )}
            <Pager page={data.page} pages={data.pages} base={`/${lang}/epaper?${new URLSearchParams({ ...(edition ? { edition } : {}), ...(date ? { date } : {}) })}`} lang={lang} />
          </>
        )}
      </div>
    </Shell>
  );
}
