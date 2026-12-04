import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import '@/lib/fonts';
import { AuthProvider } from '@/lib/auth-context';
import { themeInitScript } from '@trieagle/ui';

export const metadata: Metadata = {
  title: { default: 'Trieagle Times — Newsroom', template: '%s — Trieagle Times Newsroom' },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Applies the staff member's light/dark choice before first paint. Skipped on /print (always light). */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-dvh bg-warm text-ink antialiased">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
