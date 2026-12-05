import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { LANGUAGES, SITE_LANGUAGE_CATALOGUE } from '@trieagle/shared';
import { PageTranslator } from '@/components/PageTranslator';
import { themeInitScript } from '@trieagle/ui';
import '../globals.css';
import '@/lib/fonts';
import { parseLang } from '@/lib/i18n';
import { extraLang } from '@/lib/translated';

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export function generateStaticParams() {
  return LANGUAGES.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const lang = parseLang((await params).lang) ?? 'en';
  return {
    metadataBase: new URL(SITE),
    title: { default: 'Trieagle Times — News | Investigation | Analysis', template: '%s — Trieagle Times' },
    description:
      lang === 'hi'
        ? 'Trieagle Times — समाचार, अन्वेषण और विश्लेषण।'
        : 'Trieagle Times — national, business, legal, investigation, technology and lifestyle journalism.',
    alternates: { canonical: `/${lang}`, languages: { en: '/en', hi: '/hi', 'x-default': '/en' } },
    openGraph: { siteName: 'Trieagle Times', type: 'website', locale: lang === 'hi' ? 'hi_IN' : 'en_IN', images: ['/brand/trieagle-times-logo-white-bg.png'] },
  };
}

export const viewport: Viewport = {
  themeColor: '#ffffff',
  width: 'device-width',
  initialScale: 1,
};

/** Translated website languages (served as the English page and translated in the browser). */
const TRANSLATED: Record<string, 'ltr' | 'rtl'> = Object.fromEntries(SITE_LANGUAGE_CATALOGUE.filter((l) => l.code !== 'en' && l.code !== 'hi').map((l) => [l.code, l.dir]));
/** Before first paint: the right language (fonts) and a brief hide until remembered translations are applied. */
const translateInitScript = `(function(){try{var c=${JSON.stringify(TRANSLATED)};var m=location.pathname.split('/')[1];if(c[m]){var d=document.documentElement;d.lang=m;d.classList.add('tt-translating')}}catch(e){}})();`;

/** Applies the reader's light/dark choice before first paint (no flash of the wrong theme). */
const ThemeHead = () => (
  <head>
    <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
    <script dangerouslySetInnerHTML={{ __html: translateInitScript }} />
  </head>
);

export default async function RootLayout({ children, params }: { children: ReactNode; params: Promise<{ lang: string }> }) {
  const code = (await params).lang;
  const lang = parseLang(code);
  // Translated website languages (switched on by the Super Admin) have their own pages and direction.
  const ext = lang ? null : await extraLang(code);
  if (!lang && !ext) notFound();
  if (ext)
    return (
      <html lang={ext.code} dir={ext.dir} suppressHydrationWarning>
        <ThemeHead />
        <body className="min-h-dvh bg-paper text-ink antialiased">{children}</body>
      </html>
    );
  return (
    <html lang={lang!} suppressHydrationWarning>
      <ThemeHead />
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:bg-paper focus:px-3 focus:py-2">
          {lang === 'hi' ? 'मुख्य सामग्री पर जाएँ' : 'Skip to main content'}
        </a>
        {children}
        {lang === 'en' && <PageTranslator codes={TRANSLATED} />}
      </body>
    </html>
  );
}
