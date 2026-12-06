import Link from 'next/link';
import { LanguageMenu } from '@/components/translated/LanguageMenu';
import type { SiteLang } from '@/lib/translated';
import type { LanguageCode } from '@trieagle/shared';
import { Logo, ThemeToggle, cx } from '@trieagle/ui';
import { formatDateLine, NAV_LABELS, NAV_SLUGS, t } from '@/lib/i18n';
import type { EditionRef } from '@/lib/site';
import { DropdownManager, EditionPicker } from './client';

function SearchForm({ lang, id, autoFocus }: { lang: LanguageCode; id: string; autoFocus?: boolean }) {
  const d = t(lang).ui;
  return (
    <form action={`/${lang}/search`} role="search" className="flex h-11 w-full items-center border border-border bg-paper transition-colors focus-within:border-brand-navy-fg">
      <label htmlFor={id} className="sr-only">{d.search}</label>
      <input id={id} name="q" type="search" required minLength={2} autoFocus={autoFocus} placeholder={d.searchPlaceholder} className="h-full w-full min-w-0 bg-transparent pl-4 pr-2 text-[14.5px] placeholder:text-ink-2/80 focus:outline-none" />
      <button type="submit" className="flex h-full w-11 shrink-0 items-center justify-center border-l border-border text-brand-navy-fg hover:bg-warm" aria-label={d.search}>
        <SearchIcon />
      </button>
    </form>
  );
}

const SearchIcon = ({ size = 18 }: { size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
);
const PaperIcon = () => (
  <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M4 5h13v14H6a2 2 0 0 1-2-2V5z" /><path d="M17 8h3v9a2 2 0 0 1-2 2" /><path d="M7 9h7M7 12h7M7 15h4" /></svg>
);

function Dropdown({ label, children, align = 'right' }: { label: string; children: React.ReactNode; align?: 'left' | 'right' }) {
  return (
    <details data-dd className="group relative">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 whitespace-nowrap px-2.5 py-3 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white group-open:bg-white/10 [&::-webkit-details-marker]:hidden">
        {label}
        <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" className="transition-transform group-open:rotate-180"><path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      </summary>
      <div className={cx('absolute top-full z-40 max-h-[70vh] min-w-[230px] overflow-y-auto border border-border border-t-2 border-t-brand-red bg-paper py-2 text-ink shadow-[0_12px_28px_rgb(1_28_52/0.18)]', align === 'right' ? 'right-0' : 'left-0')}>{children}</div>
    </details>
  );
}

const ddLink = 'block px-4 py-2 text-[14px] font-medium normal-case tracking-normal hover:bg-warm hover:text-brand-red-fg focus-visible:bg-warm focus-visible:outline-none';

/**
 * Site header. ONE E-Paper entry point (brand row, every breakpoint).
 * Navigation never clips: tablets show 4 sections, laptops 6, wide screens 10; the rest
 * live in “More”. Phones get a slide-out drawer and an expandable search instead of a
 * scrolling strip.
 */
export function Header({ lang, editions, edition, active, languages = [] }: { lang: LanguageCode; editions: EditionRef[]; edition?: string | null; active?: string; languages?: SiteLang[] }) {
  const d = t(lang);
  const ui = d.ui;
  const other: LanguageCode = lang === 'en' ? 'hi' : 'en';
  const labels = NAV_LABELS[lang];
  const navCls = (on: boolean) => cx('block whitespace-nowrap px-2.5 py-3 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white', on ? 'bg-brand-red text-white' : 'hover:bg-white/10');
  // Sections in the bar (in this order); index decides from which width they are shown inline:
  // tablets 4, laptops 6, wide screens 9. Entertainment and the rest always fit in “More”.
  const PRIMARY = ['national', 'politics', 'maharashtra', 'world', 'business', 'legal', 'investigation', 'technology', 'sports', 'entertainment'] as const;
  const shownFrom = (i: number) => (i < 4 ? '' : i < 6 ? 'hidden lg:block' : i < 9 ? 'hidden xl:block' : 'hidden');
  const inMoreUntil = (i: number) => (i < 4 ? 'hidden' : i < 6 ? 'lg:hidden' : i < 9 ? 'xl:hidden' : '');
  const EXTRA = NAV_SLUGS.filter((s) => !(PRIMARY as readonly string[]).includes(s));

  const epaper = (
    <Link href={`/${lang}/epaper`} aria-label={ui.epaper} className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 bg-brand-navy px-3 text-[13.5px] font-semibold text-white hover:bg-navy-solid focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy min-[480px]:px-4">
      <PaperIcon />
      <span className="max-[479px]:sr-only">{ui.epaper}</span>
    </Link>
  );

  return (
    <header className="bg-paper shadow-[0_1px_0_rgb(0_0_0/0.06)]">
      <DropdownManager />
      {/* Utility strip */}
      <div className="border-b border-t-[3px] border-border border-t-brand-red bg-warm">
        <div className="mx-auto flex h-9 max-w-[1280px] items-center justify-between gap-3 px-4 text-[12.5px] text-ink-2 lg:px-6">
          <Link href={`/${lang}/date`} className="truncate hover:text-ink hover:underline" title={lang === 'hi' ? 'तारीख़ के अनुसार ख़बरें' : 'News by date'}>{formatDateLine(lang)}</Link>
          <div className="flex shrink-0 items-center gap-4">
            <EditionPicker lang={lang} editions={editions} current={edition} label={ui.yourEdition} allLabel={ui.allIndia} />
            <Link href={`/${other}`} hrefLang={other} lang={other} className={`font-semibold text-ink hover:text-brand-red-fg ${other === 'hi' ? 'tt-sysfont' : ''}`}>{d.switchTo}</Link>
            <LanguageMenu langs={languages} current={lang} label={lang === 'hi' ? 'भाषाएँ' : 'Languages'} soon={lang === 'hi' ? 'जल्द आ रहा है' : 'coming soon'} />
            <span className="hidden md:block"><ThemeToggle lang={lang} /></span>
          </div>
        </div>
      </div>

      {/* Brand row */}
      <div className="relative mx-auto flex max-w-[1280px] items-center gap-3 px-4 py-3 md:gap-6 lg:px-6 lg:py-5">
        {/* Phone drawer */}
        <details data-dd className="group md:hidden">
          <summary aria-label={ui.menu} className="relative z-[60] flex h-11 w-11 cursor-pointer list-none items-center justify-center border border-border bg-paper [&::-webkit-details-marker]:hidden">
            <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" className="group-open:hidden"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
            <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.4" className="hidden group-open:block"><path d="M5 5l14 14M19 5L5 19" /></svg>
          </summary>
          <div data-dd-close aria-hidden className="fixed inset-0 z-40 bg-shade/40" />
          <nav aria-label={ui.menu} className="fixed inset-y-0 left-0 z-50 w-[86vw] max-w-[360px] overflow-y-auto bg-paper px-5 pb-10 pt-[104px] shadow-lift">
            <p className="absolute left-[76px] top-[63px] text-[12px] font-semibold uppercase tracking-[0.18em] text-ink-2">{ui.menu}</p>
            <ul className="grid grid-cols-2 gap-x-4 border-t border-border pt-3 text-[16px] font-semibold">
              <li><Link href={`/${lang}`} className="block py-2.5">{ui.home}</Link></li>
              {NAV_SLUGS.map((s) => <li key={s}><Link href={`/${lang}/${s}`} className="block py-2.5">{labels[s]}</Link></li>)}
              <li><Link href={`/${lang}/state`} className="block py-2.5">{labels.state}</Link></li>
              <li><Link href={`/${lang}/city`} className="block py-2.5">{labels.city}</Link></li>
              <li><Link href={`/${lang}/opinion`} className="block py-2.5">{labels.opinion}</Link></li>
              <li><Link href={`/${lang}/latest`} className="block py-2.5">{ui.latest}</Link></li>
              <li><Link href={`/${lang}/date`} className="block py-2.5">{lang === 'hi' ? 'तारीख़ अनुसार' : 'By date'}</Link></li>
              <li><Link href={`/${lang}/videos`} className="block py-2.5">{ui.videos}</Link></li>
              <li><Link href={`/${lang}/photos`} className="block py-2.5">{ui.photos}</Link></li>
              <li><Link href={`/${lang}/shorts`} className="block py-2.5">Shorts</Link></li>
              <li><Link href={`/${lang}/podcasts`} className="block py-2.5">{lang === 'hi' ? 'पॉडकास्ट' : 'Podcasts'}</Link></li>
            </ul>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4">
              <p className="kicker text-ink-2">{lang === 'hi' ? 'रंग थीम' : 'Theme'}</p>
              <ThemeToggle lang={lang} variant="labelled" />
            </div>
            {editions.length > 0 && (
              <div className="mt-4 border-t border-border pt-4">
                <p className="kicker text-ink-2">{ui.regional}</p>
                <ul className="mt-2 grid grid-cols-2 gap-x-4 text-[15px]">
                  {editions.map((e) => <li key={e.slug}><Link href={`/${lang}/edition/${e.slug}`} className="block py-2">{e.name}</Link></li>)}
                </ul>
              </div>
            )}
          </nav>
        </details>

        <Link href={`/${lang}`} aria-label="Trieagle Times" className="shrink-0">
          <span className="block w-[168px] min-[420px]:w-[200px] md:w-[250px] lg:w-[320px]">
            <Logo width={320} priority />
          </span>
          <span className={cx('mt-1 hidden font-serif text-[10.5px] font-semibold text-ink min-[420px]:block lg:text-[11px]', lang === 'en' && 'tracking-[0.3em]')}>
            {lang === 'hi' ? 'समाचार | अन्वेषण | विश्लेषण' : 'NEWS | INVESTIGATION | ANALYSIS'}
          </span>
        </Link>

        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2.5 md:gap-3">
          {/* Search takes the free space between logo and E-Paper (never narrower than its placeholder). */}
          <div className="hidden min-w-[270px] max-w-[440px] flex-1 md:block">
            <SearchForm lang={lang} id="q-header" />
          </div>
          {/* Phone search: expands below the header row. */}
          <details data-dd className="group md:hidden">
            <summary aria-label={ui.search} className="flex h-11 w-11 cursor-pointer list-none items-center justify-center border border-border bg-paper group-open:border-brand-navy-fg [&::-webkit-details-marker]:hidden">
              <SearchIcon />
            </summary>
            <div className="absolute inset-x-0 top-full z-40 border-y border-border bg-paper px-4 py-3 shadow-lift">
              <SearchForm lang={lang} id="q-mobile" autoFocus />
            </div>
          </details>
          {epaper}
        </div>
      </div>

      {/* Section bar (tablet and up) */}
      <nav aria-label="Sections" className="sticky top-0 z-30 hidden bg-brand-navy shadow-[0_2px_10px_rgb(1_28_52/0.25)] md:block">
        <div className={cx('mx-auto flex max-w-[1280px] items-center px-4 text-[13.5px] font-semibold text-white lg:px-6', lang === 'en' && 'uppercase tracking-[0.04em]')}>
          <ul className="flex min-w-0 flex-1 items-center gap-x-[4px] xl:gap-x-[6px]">
            <li><Link href={`/${lang}`} aria-current={active === 'home' ? 'page' : undefined} className={navCls(active === 'home')}>{ui.home}</Link></li>
            {PRIMARY.map((s, i) => (
              <li key={s} className={shownFrom(i)}>
                <Link href={`/${lang}/${s}`} aria-current={active === s ? 'page' : undefined} className={navCls(active === s)}>{labels[s]}</Link>
              </li>
            ))}
          </ul>
          <div className="flex shrink-0 items-center gap-x-1 pl-4">
            <Dropdown label={ui.regional}>
              <Link href={`/${lang}/state`} className={ddLink}>{labels.state}</Link>
              <Link href={`/${lang}/city`} className={ddLink}>{labels.city}</Link>
              {editions.length > 0 && <hr className="my-1.5 border-border" />}
              {editions.map((e) => <Link key={e.slug} href={`/${lang}/edition/${e.slug}`} className={ddLink}>{e.name}</Link>)}
            </Dropdown>
            <Dropdown label={ui.more}>
              {PRIMARY.map((s, i) => (
                <Link key={s} href={`/${lang}/${s}`} className={cx(ddLink, inMoreUntil(i))}>{labels[s]}</Link>
              ))}
              {EXTRA.map((s) => <Link key={s} href={`/${lang}/${s}`} className={ddLink}>{labels[s]}</Link>)}
              <hr className="my-1.5 border-border" />
              <Link href={`/${lang}/videos`} className={ddLink}>{ui.videos}</Link>
              <Link href={`/${lang}/shorts`} className={ddLink}>TRIEAGLE SHORTS</Link>
              <Link href={`/${lang}/photos`} className={ddLink}>{ui.photos}</Link>
              <Link href={`/${lang}/podcasts`} className={ddLink}>{lang === 'hi' ? 'पॉडकास्ट' : 'Podcasts'}</Link>
              <Link href={`/${lang}/opinion`} className={ddLink}>{labels.opinion}</Link>
              <Link href={`/${lang}/latest`} className={ddLink}>{ui.latest}</Link>
              <Link href={`/${lang}/date`} className={ddLink}>{lang === 'hi' ? 'तारीख़ के अनुसार ख़बरें' : 'News by date'}</Link>
              <hr className="my-1.5 border-border" />
              <Link href={`/${lang}/team`} className={ddLink}>{ui.team}</Link>
              <Link href={`/${lang}/careers`} className={ddLink}>{d.footer.careers}</Link>
            </Dropdown>
          </div>
        </div>
      </nav>
    </header>
  );
}
