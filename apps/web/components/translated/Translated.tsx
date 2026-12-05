import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo, ThemeToggle, cx } from '@trieagle/ui';
import { getPublic } from '@/lib/site';
import { siteLanguages, uiStrings, type SiteLang, type TCard, type TPara, type Ui } from '@/lib/translated';
import { PageView } from '@/components/news/client';
import { LanguageMenu } from './LanguageMenu';
export { LanguageMenu };
import { VideoPlayer } from '@/components/news/VideoPlayer';

const s = (ui: Ui, k: string, fallback: string) => ui[k] || fallback;
const fmt = (iso: string | null, code: string) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(code, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
  }
};

/** Header/footer for translated website languages (English and Hindi use the full newsroom site). */
export async function TShell({ lang, ui, sections, children, active }: { lang: SiteLang; ui: Ui; sections?: { slug: string; name: string }[]; children: ReactNode; active?: string }) {
  const langs = await siteLanguages();
  return (
    <div dir={lang.dir} lang={lang.code} className="tt-translated">
      <header className="bg-paper shadow-[0_1px_0_rgb(0_0_0/0.06)]">
        <div className="border-b border-t-[3px] border-border border-t-brand-red bg-warm">
          <div className="mx-auto flex h-9 max-w-[1280px] items-center justify-between gap-3 px-4 text-[12.5px] text-ink-2 lg:px-6">
            <span>{lang.nativeName}</span>
            <div className="flex items-center gap-3">
              <LanguageMenu langs={langs} current={lang.code} label={s(ui, 'language', 'Language')} />
              <ThemeToggle />
            </div>
          </div>
        </div>
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-4 py-4 lg:px-6">
          <Link href={`/${lang.code}`} aria-label="Trieagle Times" dir="ltr"><Logo width={260} priority /></Link>
          <form action={`/${lang.code}/search`} className="flex" role="search">
            <input name="q" placeholder={s(ui, 'searchPlaceholder', 'Search news')} aria-label={s(ui, 'search', 'Search')} className="h-10 w-56 border border-border bg-paper px-3 text-[15px]" />
            <button className="h-10 bg-brand-navy px-4 text-[14px] font-semibold text-white">{s(ui, 'search', 'Search')}</button>
          </form>
        </div>
        {sections && sections.length > 0 && (
          <nav aria-label={s(ui, 'sections', 'Sections')} className="bg-brand-navy text-white">
            <ul className="mx-auto flex max-w-[1280px] flex-wrap px-2 text-[14px] font-semibold lg:px-4">
              <li><Link href={`/${lang.code}`} className={cx('block px-3 py-3', !active && 'bg-brand-red')}>{s(ui, 'home', 'Home')}</Link></li>
              {sections.map((x) => (
                <li key={x.slug}><Link href={`/${lang.code}/${x.slug}`} className={cx('block px-3 py-3 hover:bg-white/10', active === x.slug && 'bg-brand-red')}>{x.name}</Link></li>
              ))}
            </ul>
          </nav>
        )}
      </header>
      <main id="main" className="mx-auto max-w-[1280px] px-4 lg:px-6">{children}</main>
      <footer className="mt-12 border-t-4 border-brand-red bg-brand-navy py-8 text-[14px] text-white/85">
        <div className="mx-auto flex max-w-[1280px] flex-wrap justify-between gap-4 px-4 lg:px-6">
          <span dir="ltr">© {new Date().getFullYear()} Trieagle Times</span>
          <span>{s(ui, 'epaperNote', 'The e-paper is available in English and Hindi.')} <Link href="/en/epaper" className="font-semibold underline">English</Link> · <Link href="/hi/epaper" lang="hi" className="font-semibold underline">हिंदी</Link></span>
        </div>
      </footer>
      <PageView lang={lang.code as never} />
    </div>
  );
}

function CardView({ c, big }: { c: TCard; big?: boolean }) {
  return (
    <article className="group">
      <Link href={c.path} className="block">
        {c.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={big ? c.image.url : (c.image.thumb ?? c.image.url)} alt={c.image.alt} loading={big ? 'eager' : 'lazy'} className={cx('mb-2 w-full object-cover', big ? 'aspect-[16/9]' : 'aspect-[16/10]')} />
        )}
        <p className="text-[12px] font-bold uppercase tracking-wide text-brand-red-fg">{c.section.name}</p>
        <h2 lang={c.pending ? c.language : undefined} dir={c.pending ? 'ltr' : undefined} className={cx('mt-1 font-serif font-bold leading-snug group-hover:underline', big ? 'text-[28px]' : 'text-[18px]')}>{c.headline}</h2>
        {big && c.summary && <p lang={c.pending ? c.language : undefined} dir={c.pending ? 'ltr' : undefined} className="mt-2 text-[16px] text-ink-2">{c.summary}</p>}
      </Link>
    </article>
  );
}

interface Home { lead: TCard | null; latest: TCard[]; sections: { section: { slug: string; name: string }; items: TCard[] }[] }

export async function THome({ lang }: { lang: SiteLang }) {
  const [ui, home] = await Promise.all([uiStrings(lang.code), getPublic<Home>(`/t/${lang.code}/home`, { noStore: true })]);
  const sections = home?.sections.map((x) => x.section) ?? [];
  return (
    <TShell lang={lang} ui={ui} sections={sections}>
      {!home?.lead ? (
        <p className="py-16 text-center text-[17px] text-ink-2" data-testid="t-empty">{s(ui, 'noStories', 'No stories in this language yet.')}</p>
      ) : (
        <div className="py-8" data-testid="t-home">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <CardView c={home.lead} big />
            <section aria-label={s(ui, 'latest', 'Latest news')} className="tt-panel p-4">
              <h2 className="mb-3 border-b-2 border-brand-red pb-2 font-serif text-[20px] font-bold">{s(ui, 'latest', 'Latest news')}</h2>
              <ul className="space-y-3">{home.latest.slice(0, 6).map((c) => <li key={c.id}><Link href={c.path} lang={c.pending ? c.language : undefined} dir={c.pending ? 'ltr' : undefined} className="font-serif text-[16px] font-semibold hover:underline">{c.headline}</Link></li>)}</ul>
            </section>
          </div>
          {home.sections.map((sec) => (
            <section key={sec.section.slug} className="tt-panel mt-8 p-4" aria-label={sec.section.name}>
              <h2 className="mb-4 font-serif text-[22px] font-bold"><Link href={`/${lang.code}/${sec.section.slug}`} className="hover:text-brand-red-fg">{sec.section.name}</Link></h2>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{sec.items.map((c) => <CardView key={c.id} c={c} />)}</div>
            </section>
          ))}
        </div>
      )}
    </TShell>
  );
}

export async function TSection({ lang, slug, page }: { lang: SiteLang; slug: string; page: number }) {
  const [ui, data] = await Promise.all([uiStrings(lang.code), getPublic<{ section: { slug: string; name: string }; items: TCard[] }>(`/t/${lang.code}/section/${slug}?page=${page}`, { noStore: true })]);
  if (!data) return null;
  return (
    <TShell lang={lang} ui={ui} active={slug}>
      <div className="py-8">
        <h1 className="mb-6 border-b-2 border-brand-navy-fg pb-2 font-serif text-[30px] font-bold">{data.section.name}</h1>
        {data.items.length ? <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">{data.items.map((c) => <CardView key={c.id} c={c} />)}</div> : <p className="text-ink-2">{s(ui, 'noStories', 'No stories in this language yet.')}</p>}
      </div>
    </TShell>
  );
}

interface TArticleData { id: string; headline: string; subheadline: string | null; summary: string | null; caption: string | null; credit: string | null; paragraphs: TPara[]; section: { slug: string; name: string }; image: TCard['image']; publishedAt: string | null; originalPath: string; originalLanguage: string; byline: string | null; outdated: boolean; path: string; reviewed?: boolean; pending?: boolean }
export async function loadTArticle(code: string, slug: string) {
  return getPublic<TArticleData>(`/t/${code}/article/${encodeURIComponent(slug)}`, { noStore: true });
}
export async function TArticle({ lang, slug }: { lang: SiteLang; slug: string }) {
  const [ui, a] = await Promise.all([uiStrings(lang.code), loadTArticle(lang.code, slug)]);
  if (!a) return null;
  return (
    <TShell lang={lang} ui={ui} active={a.section.slug}>
      <article className="mx-auto max-w-[780px] py-8" data-testid="t-article">
        <p className="text-[13px] font-bold uppercase text-brand-red-fg"><Link href={`/${lang.code}/${a.section.slug}`}>{a.section.name}</Link></p>
        <h1 lang={a.pending ? a.originalLanguage : undefined} dir={a.pending ? 'ltr' : undefined} className="mt-2 font-serif text-[34px] font-bold leading-tight">{a.headline}</h1>
        {a.subheadline && <p className="mt-2 font-serif text-[20px] text-ink-2">{a.subheadline}</p>}
        <p className="mt-3 border-y border-border py-2 text-[13px] text-ink-2">{a.byline ? <span dir="auto">{a.byline} · </span> : null}{s(ui, 'published', 'Published')}: {fmt(a.publishedAt, lang.code)}</p>
        <p className={cx('mt-4 border-s-[3px] px-4 py-2 text-[13.5px]', a.pending || a.reviewed ? 'border-brand-navy-fg bg-warm' : 'border-warning bg-warning-tint')} data-testid="t-notice" data-kind={a.pending ? 'pending' : a.reviewed ? 'reviewed' : 'machine'}>
          {a.pending
            ? s(ui, 'pendingNotice', 'This story is still being translated. The original is shown for now.')
            : a.reviewed
              ? s(ui, 'translatedNotice', 'This article was translated from the original with the help of a machine translation system and checked by our editors.')
              : s(ui, 'autoTranslatedNotice', 'This article was translated automatically by a machine translation system and has not been reviewed by our editors. It may contain errors.')}{' '}
          <Link href={a.originalPath} hrefLang={a.originalLanguage} className="font-semibold text-brand-navy-fg underline">{s(ui, 'readOriginal', 'Read the original')}</Link>
        </p>
        {a.outdated && <p className="mt-2 border-s-[3px] border-brand-red bg-danger-tint px-4 py-2 text-[13.5px]" data-testid="t-outdated">{s(ui, 'outdatedNotice', 'The original article has been updated since this translation was published.')}</p>}
        {a.image && (
          <figure className="mt-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={a.image.url} alt={a.image.alt} className="w-full" />
            {(a.caption || a.credit) && <figcaption className="mt-2 text-[13px] text-ink-2">{a.caption} {a.credit && <span dir="auto">({a.credit})</span>}</figcaption>}
          </figure>
        )}
        <div lang={a.pending ? a.originalLanguage : undefined} dir={a.pending ? 'ltr' : undefined} className="tt-article mt-6 space-y-4 font-serif text-[18px] leading-relaxed">
          {a.paragraphs.map((p, i) => (p.kind === 'h' ? <h2 key={i} className="text-[22px] font-bold">{p.text}</h2> : p.kind === 'quote' ? <blockquote key={i} className="border-s-4 border-brand-red ps-4 italic">{p.text}</blockquote> : p.kind === 'li' ? <p key={i} className="ps-4">• {p.text}</p> : <p key={i}>{p.text}</p>))}
        </div>
      </article>
    </TShell>
  );
}

export async function TVideo({ lang, slug }: { lang: SiteLang; slug: string }) {
  type V = { id: string; title: string; description: string | null; sources: never[]; embedUrl: string | null; thumbnail: string | null; width: number | null; height: number | null; originalPath: string; publishedAt: string | null; reviewed?: boolean; pending?: boolean; subtitles?: { id: string; language: string; label: string; src: string }[] };
  const [ui, v] = await Promise.all([uiStrings(lang.code), getPublic<V>(`/t/${lang.code}/video/${encodeURIComponent(slug)}`, { noStore: true })]);
  if (!v) return null;
  return (
    <TShell lang={lang} ui={ui}>
      <div className="mx-auto max-w-[900px] py-8" data-testid="t-video">
        <VideoPlayer id={v.id} title={v.title} sources={v.sources} embedUrl={v.embedUrl} poster={v.thumbnail} width={v.width} height={v.height} lang="en" subtitles={v.subtitles} defaultSubtitle={lang.code} />
        <h1 className="mt-5 font-serif text-[30px] font-bold leading-tight">{v.title}</h1>
        {v.description && <p className="mt-3 whitespace-pre-line text-[16.5px]">{v.description}</p>}
        <p className="mt-4 text-[13.5px] text-ink-2">{v.pending ? s(ui, 'pendingNotice', 'This story is still being translated. The original is shown for now.') : v.reviewed ? s(ui, 'translatedNotice', 'This article was translated from the original with the help of a machine translation system and checked by our editors.') : s(ui, 'autoTranslatedNotice', 'This article was translated automatically by a machine translation system and has not been reviewed by our editors. It may contain errors.')} <Link href={v.originalPath} className="font-semibold underline">{s(ui, 'readOriginal', 'Read the original')}</Link></p>
      </div>
    </TShell>
  );
}

export async function TPage({ lang, pageKey }: { lang: SiteLang; pageKey: string }) {
  const [ui, p] = await Promise.all([uiStrings(lang.code), getPublic<{ title: string; paragraphs: TPara[]; originalPath: string }>(`/t/${lang.code}/page/${pageKey}`, { noStore: true })]);
  if (!p) return null;
  return (
    <TShell lang={lang} ui={ui}>
      <article className="mx-auto max-w-[780px] py-8">
        <h1 className="font-serif text-[32px] font-bold">{p.title}</h1>
        <div className="mt-5 space-y-4 text-[17px] leading-relaxed">{p.paragraphs.map((x, i) => (x.kind === 'h' ? <h2 key={i} className="text-[21px] font-bold">{x.text}</h2> : <p key={i}>{x.text}</p>))}</div>
        <p className="mt-6 text-[13.5px] text-ink-2"><Link href={p.originalPath} className="underline">{s(ui, 'readOriginal', 'Read the original')}</Link></p>
      </article>
    </TShell>
  );
}

export async function TSearch({ lang, q }: { lang: SiteLang; q: string }) {
  const [ui, r] = await Promise.all([uiStrings(lang.code), getPublic<{ items: TCard[] }>(`/t/${lang.code}/search?q=${encodeURIComponent(q)}`, { noStore: true })]);
  return (
    <TShell lang={lang} ui={ui}>
      <div className="py-8" data-testid="t-search">
        <h1 className="mb-6 font-serif text-[28px] font-bold">{s(ui, 'results', 'Results')}: “{q}”</h1>
        {r?.items.length ? <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">{r.items.map((c) => <CardView key={c.id} c={c} />)}</div> : <p className="text-ink-2">{s(ui, 'noResults', 'Nothing found.')}</p>}
      </div>
    </TShell>
  );
}
