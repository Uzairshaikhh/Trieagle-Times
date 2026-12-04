import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cx } from '@trieagle/ui';
import { Shell, Pager } from '@/components/news/Shell';
import { SectionHeader, ShortTile, VideoTile } from '@/components/news/Blocks';
import { getPublic, type Paged, type VideoCard } from '@/lib/site';
import { parseLang, t } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
export default async function VideosPage({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ kind?: string; page?: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const sp = await searchParams;
  const kind = sp.kind === 'short' ? 'short' : sp.kind === 'standard' ? 'standard' : '';
  const page = Math.max(1, Number(sp.page) || 1);
  const data = await getPublic<Paged<VideoCard>>(`/videos/${lang}?page=${page}${kind ? `&kind=${kind}` : ''}`);
  const ui = t(lang).ui;
  const tab = (k: string, label: string) => <Link href={`/${lang}/videos${k ? `?kind=${k}` : ''}`} aria-current={kind === k ? 'page' : undefined} className={cx('border px-3 py-1 text-[13px] font-medium', kind === k ? 'border-brand-navy-fg bg-brand-navy text-white' : 'border-border')}>{label}</Link>;
  return (
    <Shell lang={lang} active="videos">
      <div className="py-8">
        <SectionHeader title={ui.videos} lang={lang} as="h1" />
        <nav className="mb-6 flex flex-wrap items-center gap-2">
          {tab('', ui.allVideos)}
          {tab('standard', ui.videos)}
          {tab('short', ui.shorts)}
          <Link href={`/${lang}/shorts`} className="ml-auto inline-flex items-center gap-2 rounded-full bg-brand-red px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-brand-navy">
            <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
            {lang === 'hi' ? 'शॉर्ट्स देखें' : 'Watch TRIEAGLE SHORTS'}
          </Link>
        </nav>
        {!data?.items.length ? (
          <p className="py-8 text-ink-2">{lang === 'hi' ? 'अभी कोई वीडियो प्रकाशित नहीं हुआ है।' : 'No videos have been published yet.'}</p>
        ) : kind === 'short' ? (
          <div className="flex flex-wrap gap-4">{data.items.map((v) => <ShortTile key={v.slug} v={v} />)}</div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{data.items.map((v) => <VideoTile key={v.slug} v={v} />)}</div>
        )}
        {data && <Pager page={data.page} pages={data.pages} base={`/${lang}/videos${kind ? `?kind=${kind}` : ''}`} lang={lang} />}
      </div>
    </Shell>
  );
}
