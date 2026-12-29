import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { LANGUAGES } from '@trieagle/shared';
import { themeInitScript } from '@trieagle/ui';
import '../globals.css';
import '@/lib/fonts';
import { parseLang } from '@/lib/i18n';
import { MediaGuard } from '@/components/news/MediaGuard';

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

/** Applies the reader's light/dark choice before first paint (no flash of the wrong theme). */
const ThemeHead = () => (
  <head>
    <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
  </head>
);

export default async function RootLayout({ children, params }: { children: ReactNode; params: Promise<{ lang: string }> }) {
  const code = (await params).lang;
  const lang = parseLang(code);
  if (!lang) notFound();
  return (
    <html lang={lang} suppressHydrationWarning>
      <ThemeHead />
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:bg-paper focus:px-3 focus:py-2">
          {lang === 'hi' ? 'मुख्य सामग्री पर जाएँ' : 'Skip to main content'}
        </a>
        <MediaGuard />
        {children}
      </body>
    </html>
  );
}
