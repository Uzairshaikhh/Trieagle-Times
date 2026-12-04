import Link from 'next/link';
import { Logo } from '@trieagle/ui';

/** 404 inside the site: the brand, a search and the main ways back (both languages). */
export default function NotFound() {
  const links = [
    { href: '/en', en: 'Home', hi: 'मुख पृष्ठ', hiHref: '/hi' },
    { href: '/en/latest', en: 'Latest News', hi: 'ताज़ा ख़बरें', hiHref: '/hi/latest' },
    { href: '/en/epaper', en: 'E-Paper', hi: 'ई-पेपर', hiHref: '/hi/epaper' },
  ];
  return (
    <main className="min-h-screen border-t-[3px] border-brand-red bg-warm">
      <div className="mx-auto max-w-xl px-6 py-16 text-center">
        <Link href="/en" aria-label="Trieagle Times" className="mx-auto inline-block w-[240px]">
          <Logo width={240} />
        </Link>
        <p className="kicker mt-10 text-brand-red-fg">404</p>
        <h1 className="mt-2 font-serif text-[34px] font-bold leading-tight">Page not found</h1>
        <p className="mt-1 font-serif text-[22px] font-bold" lang="hi">पृष्ठ नहीं मिला</p>
        <p className="mt-4 text-ink-2">The page may have moved or the link may be wrong. Try a search, or go back to the news.</p>
        <form action="/en/search" role="search" className="mx-auto mt-6 flex h-11 max-w-md border border-border bg-paper focus-within:border-brand-navy-fg">
          <label htmlFor="q404" className="sr-only">Search</label>
          <input id="q404" name="q" type="search" required minLength={2} placeholder="Search news…" className="h-full w-full min-w-0 bg-transparent px-4 text-[15px] focus:outline-none" />
          <button className="h-full shrink-0 bg-brand-navy px-5 text-[14px] font-semibold text-white">Search</button>
        </form>
        <ul className="mt-8 grid gap-3 sm:grid-cols-3">
          {links.map((l) => (
            <li key={l.href} className="rounded-sm bg-paper p-3 shadow-hairline">
              <Link href={l.href} className="block font-semibold text-brand-navy-fg hover:text-brand-red-fg">{l.en}</Link>
              <Link href={l.hiHref} lang="hi" className="block text-[14px] text-ink-2 hover:text-brand-red-fg">{l.hi}</Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
