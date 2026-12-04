'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { ConsoleShell } from '@/components/ConsoleShell';
import { useAuth } from '@/lib/auth-context';

/** Client-side gate for UX only. Every API call is independently authorised on the server. */
export default function ConsoleLayout({ children }: { children: ReactNode }) {
  const { me, loading, needsMfa, needsPassword } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading) return;
    if (!me) {
      // Back to the sign-in page of the panel the user last used.
      const panel = typeof window !== 'undefined' ? window.localStorage.getItem('tt_panel') : null;
      router.replace(panel === 'super-admin' ? '/super-admin/login' : panel === 'admin' ? '/admin/login' : '/login');
    }
    else if (needsPassword && pathname !== '/security') router.replace('/security?password=1');
    else if (needsMfa && pathname !== '/security') router.replace('/security?enrol=1');
  }, [loading, me, needsMfa, needsPassword, pathname, router]);

  if (loading || !me) {
    return (
      <div className="grid min-h-dvh place-items-center text-[13px] text-ink-2" role="status">
        Loading newsroom…
      </div>
    );
  }
  return <ConsoleShell>{children}</ConsoleShell>;
}
