import Link from 'next/link';
import type { LanguageCode } from '@trieagle/shared';
import { Logo } from '@trieagle/ui';
import { getPublic } from '@/lib/site';
import { NAV_LABELS, NAV_SLUGS, t } from '@/lib/i18n';
import { SocialLinks } from './SocialLinks';

/** Footer. Policy pages are listed only once the publisher has published them (no broken links). */
export async function Footer({ lang }: { lang: LanguageCode }) {
  const d = t(lang);
  const pages = (await getPublic<{ key: string; title: string }[]>(`/pages/${lang}`).catch(() => null)) ?? [];
  const col = 'space-y-2.5 text-[13.5px] text-white/75 [&_a]:transition-colors [&_a:hover]:text-white';
  return (
    <footer className="mt-16 border-t-4 border-brand-red bg-brand-navy text-white">
      <div className="mx-auto grid max-w-[1280px] gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1fr] lg:px-6">
        <div>
          <span className="inline-block rounded-md bg-white px-3 py-2"><Logo width={210} className="tt-logo-bare" /></span>
          <p className={`mt-3 font-serif text-[13px] font-semibold text-white ${lang === 'en' ? 'tracking-[0.2em]' : ''}`}>{lang === 'hi' ? 'समाचार | अन्वेषण | विश्लेषण' : 'NEWS | INVESTIGATION | ANALYSIS'}</p>
          <div className="mt-5 flex gap-3 text-[13px] font-semibold">
            <Link href={`/${lang}/epaper`} className="bg-brand-red px-3 py-1.5 text-white hover:bg-[#a30000]">{d.ui.epaper}</Link>
            <Link href={`/${lang === 'en' ? 'hi' : 'en'}`} className={`border border-white/60 px-3 py-1.5 text-white hover:bg-white/10 ${lang === 'en' ? 'tt-sysfont' : ''}`}>{d.switchTo}</Link>
          </div>
          <SocialLinks lang={lang} className="mt-6" />
        </div>
        <nav aria-label={lang === 'hi' ? 'ख़बरें देखें' : 'Browse news'}>
          <p className="mb-3 border-b-2 border-brand-red pb-1.5 text-[12px] font-bold uppercase tracking-[0.14em] text-white">{lang === 'hi' ? 'सेक्शन' : 'Sections'}</p>
          <ul className={col}>
            {NAV_SLUGS.slice(0, 8).map((s) => <li key={s}><Link href={`/${lang}/${s}`} className="hover:text-brand-red-fg">{NAV_LABELS[lang][s]}</Link></li>)}
          </ul>
        </nav>
        <nav aria-label={d.ui.more}>
          <p className="mb-3 border-b-2 border-brand-red pb-1.5 text-[12px] font-bold uppercase tracking-[0.14em] text-white">{lang === 'hi' ? 'और' : 'More'}</p>
          <ul className={col}>
            {NAV_SLUGS.slice(8).map((s) => <li key={s}><Link href={`/${lang}/${s}`} className="hover:text-brand-red-fg">{NAV_LABELS[lang][s]}</Link></li>)}
            <li><Link href={`/${lang}/videos`} className="hover:text-brand-red-fg">{d.ui.videos}</Link></li>
            <li><Link href={`/${lang}/photos`} className="hover:text-brand-red-fg">{d.ui.photos}</Link></li>
            <li><Link href={`/${lang}/latest`} className="hover:text-brand-red-fg">{d.ui.latest}</Link></li>
            <li><Link href={`/${lang}/date`} className="hover:text-brand-red-fg">{lang === 'hi' ? 'तारीख़ के अनुसार ख़बरें' : 'News by date'}</Link></li>
          </ul>
        </nav>
        <nav aria-label="Trieagle Times">
          <p className="mb-3 border-b-2 border-brand-red pb-1.5 text-[12px] font-bold uppercase tracking-[0.14em] text-white">{lang === 'hi' ? 'हमारे बारे में' : 'About us'}</p>
          <ul className={col}>
            <li><Link href={`/${lang}/team`} className="hover:text-brand-red-fg">{d.ui.team}</Link></li>
            <li><Link href={`/${lang}/careers`} className="hover:text-brand-red-fg">{d.footer.careers}</Link></li>
            <li><Link href={`/${lang}/contact`} className="hover:text-brand-red-fg">{lang === 'hi' ? 'संपर्क करें' : 'Contact Us'}</Link></li>
            <li><Link href={`/${lang}/advertise`} className="hover:text-brand-red-fg">{lang === 'hi' ? 'हमारे साथ विज्ञापन दें' : 'Advertise with Us'}</Link></li>
            <li><Link href={`/${lang}/notices`} className="hover:text-brand-red-fg">{lang === 'hi' ? 'सार्वजनिक सूचनाएँ' : 'Public notices'}</Link></li>
            {pages.filter((p) => p.key !== 'contact' && p.key !== 'advertise').map((p) => <li key={p.key}><Link href={`/${lang}/page/${p.key}`} className="hover:text-brand-red-fg">{p.title}</Link></li>)}
          </ul>
        </nav>
      </div>
      <div className="bg-[#00111f]">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-1 px-4 py-4 text-[12px] text-white/70 md:flex-row md:justify-between lg:px-6">
          <span>© {new Date().getFullYear()} Trieagle Times. {d.footer.rights}</span>
          <span>{lang === 'hi' ? 'विज्ञापन और प्रायोजित सामग्री स्पष्ट रूप से चिह्नित की जाती है।' : 'Advertisements and sponsored content are always labelled.'}</span>
        </div>
      </div>
    </footer>
  );
}
