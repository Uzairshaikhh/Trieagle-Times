'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api-client';
import { Badge, Logo, ThemeToggle, cx } from '@trieagle/ui';
import { useAuth } from '@/lib/auth-context';
import { ADMIN_MODULES, CURRENT_PHASE, type AdminModule } from '@/lib/modules';
import { NotificationBell } from './NotificationBell';

const GROUPS: AdminModule['group'][] = ['Overview', 'Editorial', 'Newspaper', 'Commercial', 'People', 'Governance'];

export function ConsoleShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { me, can, logout, needsMfa, needsPassword } = useAuth();
  const locked = needsMfa || needsPassword;
  const visible = ADMIN_MODULES.filter((m) => can(m.permission));
  // Live count of newspapers waiting for the Super Admin (badge on "Newspaper approvals").
  const [pending, setPending] = useState(0);
  const approver = Boolean(me) && !locked && can('issues.approve');
  // Mark this browser as newsroom staff on the public website too (admin.example.com → .example.com),
  // so the publisher's and editors' own visits are not counted as reader views.
  useEffect(() => {
    if (!me) return;
    const host = location.hostname;
    if (!host.startsWith('admin.')) return; // only where the newsroom has its own admin.<site> address
    document.cookie = `tt_staff=1; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax; domain=.${host.slice(6)}${location.protocol === 'https:' ? '; secure' : ''}`;
  }, [me]);
  useEffect(() => {
    if (!approver) return;
    let alive = true;
    // Badge: newspapers awaiting approval + stories submitted, under review or approved but unpublished.
    const load = () =>
      void Promise.all([
        api<{ pending: number }>('/newspapers-approvals/count').catch(() => ({ pending: 0 })),
        api<{ statusCounts: Record<string, number> }>('/articles?pageSize=1').catch(() => ({ statusCounts: {} as Record<string, number> })),
      ]).then(([n, a]) => alive && setPending(n.pending + (a.statusCounts['SUBMITTED'] ?? 0) + (a.statusCounts['UNDER_REVIEW'] ?? 0) + (a.statusCounts['APPROVED'] ?? 0)));
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [approver, pathname]);

  return (
    <div className="grid min-h-dvh grid-cols-[248px_minmax(0,1fr)] print:block">
      <aside className="sticky top-0 flex h-dvh flex-col border-r border-border bg-paper print:hidden">
        <div className="border-b border-border px-5 py-5">
          <Link href="/" aria-label="Dashboard">
            <Logo width={176} priority />
          </Link>
          <p className="mt-2 kicker text-ink-2">Newsroom</p>
        </div>
        <nav aria-label="Modules" className="flex-1 overflow-y-auto px-3 py-4">
          {locked ? (
            <p className="px-2 text-[13px] text-ink-2">{needsPassword ? 'Choose a new password to unlock the newsroom.' : 'Complete two-factor setup to unlock the newsroom.'}</p>
          ) : (
            GROUPS.map((group) => {
              const items = visible.filter((m) => m.group === group);
              if (!items.length) return null;
              return (
                <div key={group} className="mb-5">
                  <p className="mb-1.5 px-2 text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-2/80">{group}</p>
                  <ul>
                    {items.map((m) => {
                      const ready = m.phase <= CURRENT_PHASE;
                      const active = ready && (m.href === '/' ? pathname === '/' : pathname === m.href || (pathname.startsWith(m.href + '/') && !visible.some((o) => o.href !== m.href && o.href.startsWith(m.href + '/') && pathname.startsWith(o.href))));
                      return (
                        <li key={m.href}>
                          {ready ? (
                            <Link
                              href={m.href}
                              aria-current={active ? 'page' : undefined}
                              className={cx(
                                'flex items-center border-l-2 px-2 py-1.5 text-[13.5px]',
                                active ? 'border-navy bg-neutral-50 font-semibold text-ink' : 'border-transparent text-ink hover:bg-neutral-50',
                              )}
                            >
                              {m.label}
                              {m.href === '/super-admin/approvals' && pending > 0 && (
                                <span aria-label={`${pending} waiting`} className="ml-auto bg-brand-red px-1.5 text-[11px] font-bold leading-[18px] text-white">{pending}</span>
                              )}
                            </Link>
                          ) : (
                            <span aria-disabled className="flex items-center justify-between border-l-2 border-transparent px-2 py-1.5 text-[13.5px] text-ink-2/70" title={`Delivered in Phase ${m.phase}`}>
                              {m.label}
                              <span className="text-[10px] font-semibold tracking-wide">P{m.phase}</span>
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}
        </nav>
        <div className="border-t border-border px-3 py-3">
          <Link href="/security" className={cx('block px-2 py-1.5 text-[13.5px] hover:bg-neutral-50', pathname === '/security' && 'font-semibold')}>
            Account security
          </Link>
          <Link href="/design-system" className="block px-2 py-1.5 text-[13.5px] text-ink-2 hover:bg-neutral-50">
            Brand & design system
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-end gap-4 border-b border-border bg-paper/95 px-8 print:hidden">
          <ThemeToggle />
          {me && (
            <>
              {!locked && can('notifications.read') && <NotificationBell />}
              <div className="text-right leading-tight">
                <p className="text-[13px] font-semibold">{me.displayName}</p>
                <p className="text-[11.5px] text-ink-2">{me.roles.map((r) => (r.name.startsWith('Normal Admin ·') ? 'Normal Admin' : r.name)).join(' · ') || 'No role assigned'}</p>
              </div>
              <Badge tone={can('roles.manage') ? 'navy' : 'neutral'}>{can('roles.manage') ? 'Super Admin panel' : 'Admin panel'}</Badge>
              {me.mfa.enabled ? <Badge tone="success">2FA on</Badge> : <Badge tone={me.mfa.requiredByRole ? 'red' : 'neutral'}>2FA off</Badge>}
              <button onClick={() => void logout()} className="text-[13px] text-ink-2 hover:text-ink">
                Sign out
              </button>
            </>
          )}
        </header>
        <main className="flex-1 px-8 py-8 print:p-0">{children}</main>
      </div>
    </div>
  );
}
