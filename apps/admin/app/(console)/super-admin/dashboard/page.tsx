'use client';

import { periodLabel } from '@trieagle/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge, SectionLabel } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice } from '@/components/Kit';
import { useAuth } from '@/lib/auth-context';
import { fmtDateTime, useApi } from '@/lib/use-api';

interface Staff { id: string; displayName: string; email: string; status: string; mfaEnabled: boolean; lastLoginAt: string | null; lockedUntil: string | null; roles: { key: string; name: string; requiresMfa: boolean }[] }
interface Admin { id: string; displayName: string; email: string; status: string; mfaEnabled: boolean; lastLoginAt: string | null; permissions: string[] }
interface AuditRow { id: string; action: string; createdAt: string; actor: { displayName: string } | null; entityType: string | null }

function Figure({ label, value, href, tone }: { label: string; value: number | string; href?: string; tone?: 'warn' }) {
  const body = (
    <div className={`border-t-2 pt-3 ${tone === 'warn' ? 'border-danger' : 'border-ink'}`}>
      <p className="text-[12px] font-medium text-ink-2">{label}</p>
      <p className={`mt-1 font-serif text-[30px] font-semibold leading-none tabular-nums ${tone === 'warn' ? 'text-danger' : 'text-ink'}`}>{value}</p>
    </div>
  );
  return href ? <Link href={href} className="block hover:opacity-80">{body}</Link> : body;
}

/** Super Admin panel home: accounts, access, security signals and platform health. */
export default function SuperAdminDashboard() {
  const { can, me } = useAuth();
  const isSuper = can('roles.manage');
  const { data: staff } = useApi<{ items: Staff[]; total: number }>(isSuper ? '/users?pageSize=100' : null);
  const { data: admins } = useApi<Admin[]>(isSuper ? '/admin-accounts' : null);
  const { data: roles } = useApi<{ id: string; isSystem: boolean }[]>(isSuper ? '/rbac/roles' : null);
  const { data: audit } = useApi<{ items: AuditRow[] }>(isSuper ? '/audit?pageSize=12' : null);
  const { data: queue } = useApi<{ status: string; issueDate: string; periodEnd?: string | null; title: string; id: string; submittedAt: string | null; language: string }[]>(isSuper ? '/newspapers-approvals' : null);
  const [health, setHealth] = useState<{ status: string; database: string } | null>(null);
  useEffect(() => {
    if (!isSuper) return;
    void fetch('/api/v1/health').then(async (r) => setHealth(await r.json())).catch(() => setHealth({ status: 'error', database: 'unreachable' }));
  }, [isSuper]);

  if (!isSuper) return <Notice>This dashboard is for Super Admins. Use the Admin panel dashboard instead.</Notice>;
  const items = staff?.items ?? [];
  const active = items.filter((u) => u.status === 'ACTIVE');
  const noMfa = active.filter((u) => u.roles.some((r) => r.requiresMfa) && !u.mfaEnabled);
  const locked = items.filter((u) => u.lockedUntil && new Date(u.lockedUntil) > new Date());
  const suspended = items.filter((u) => u.status !== 'ACTIVE');
  const security = (audit?.items ?? []).filter((a) => /^auth\.|^user\.|^role\.|^admin\./.test(a.action));
  return (
    <>
      <PageHeader kicker="Super Admin panel" title={`Platform control${me ? ` · ${me.displayName}` : ''}`} description="Accounts and access, security signals and platform health. Newsroom figures are on the newsroom dashboard." />
      <div className="mb-8 grid grid-cols-2 gap-6 md:grid-cols-4">
        <Figure label="Newspapers awaiting approval" value={queue ? queue.filter((q) => q.status === 'PENDING_APPROVAL').length : '…'} href="/super-admin/approvals" tone={queue?.some((q) => q.status === 'PENDING_APPROVAL') ? 'warn' : undefined} />
        <Figure label="Revision requested" value={queue ? queue.filter((q) => q.status === 'REVISION_REQUESTED').length : '…'} href="/super-admin/approvals" />
        <Figure label="Rejected" value={queue ? queue.filter((q) => q.status === 'REJECTED').length : '…'} href="/super-admin/approvals" />
        <Figure label="Published issues" value={queue ? queue.filter((q) => q.status === 'PUBLISHED').length : '…'} href="/super-admin/approvals" />
      </div>
      {queue && queue.some((q) => q.status === 'PENDING_APPROVAL') && (
        <div className="mb-8 border-l-[3px] border-brand-red bg-paper px-4 py-3 text-[14px]">
          <p className="font-semibold">New newspaper submissions</p>
          <ul className="mt-1 space-y-0.5">
            {queue.filter((q) => q.status === 'PENDING_APPROVAL').slice(0, 5).map((q) => (
              <li key={q.id}>
                <Link href={`/issues/${q.id}`} className="text-navy hover:underline">{q.title}</Link> · {q.language === 'hi' ? 'Hindi' : 'English'} · for {periodLabel(q.issueDate, q.periodEnd, 'en')}
                {q.submittedAt ? ` · submitted ${fmtDateTime(q.submittedAt)}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mb-10 grid grid-cols-2 gap-6 md:grid-cols-3 xl:grid-cols-6">
        <Figure label="Normal Admin accounts" value={admins?.filter((a) => a.status === 'ACTIVE').length ?? '…'} href="/super-admin/admins" />
        <Figure label="Active staff accounts" value={staff ? active.length : '…'} href="/users" />
        <Figure label="Custom roles" value={roles ? roles.filter((r) => !r.isSystem).length : '…'} href="/roles" />
        <Figure label="Privileged accounts without 2FA" value={staff ? noMfa.length : '…'} tone={noMfa.length ? 'warn' : undefined} href="/users" />
        <Figure label="Locked after failed logins" value={staff ? locked.length : '…'} tone={locked.length ? 'warn' : undefined} href="/users" />
        <Figure label="Suspended accounts" value={staff ? suspended.length : '…'} href="/users" />
      </div>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section>
          <SectionLabel className="mb-3">Normal Admins</SectionLabel>
          {admins && admins.length === 0 && (
            <p className="text-[14px] text-ink-2">
              No Normal Admin accounts yet. <Link href="/super-admin/admins" className="font-medium text-navy hover:underline">Create one</Link> and choose exactly what they can manage.
            </p>
          )}
          <ul className="divide-y divide-border text-[14px]">
            {admins?.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="font-medium">{a.displayName}</span>
                <span className="text-ink-2">{a.email}</span>
                {a.status !== 'ACTIVE' && <Badge tone="red">{a.status.toLowerCase()}</Badge>}
                {!a.mfaEnabled && <Badge tone="warning">2FA not set up</Badge>}
                <span className="ml-auto text-[12.5px] text-ink-2">{a.permissions.length} permissions · last sign-in {a.lastLoginAt ? fmtDateTime(a.lastLoginAt) : 'never'}</span>
              </li>
            ))}
          </ul>
          <SectionLabel className="mb-3 mt-10">Recent account and security events</SectionLabel>
          <ul className="divide-y divide-border text-[13.5px]">
            {security.map((a) => (
              <li key={a.id} className="flex gap-3 py-2">
                <span className="w-40 shrink-0 text-ink-2">{fmtDateTime(a.createdAt)}</span>
                <span className="font-mono text-[12.5px]">{a.action}</span>
                <span className="text-ink-2">{a.actor?.displayName ?? 'system'}</span>
              </li>
            ))}
            {audit && security.length === 0 && <li className="py-2 text-ink-2">No account or security events in the latest activity.</li>}
          </ul>
          <Link href="/audit" className="mt-3 inline-block text-[13px] font-medium text-navy hover:underline">Full audit log →</Link>
        </section>
        <aside>
          <SectionLabel className="mb-3">Platform health</SectionLabel>
          <ul className="space-y-2 text-[14px]">
            <li className="flex justify-between border-b border-border pb-2">
              API <Badge tone={health?.status === 'ok' ? 'success' : 'red'}>{health ? health.status : '…'}</Badge>
            </li>
            <li className="flex justify-between border-b border-border pb-2">
              Database <Badge tone={health?.database === 'up' ? 'success' : 'red'}>{health ? health.database : '…'}</Badge>
            </li>
          </ul>
          <SectionLabel className="mb-3 mt-10">Super Admin tools</SectionLabel>
          <ul className="space-y-1.5 text-[14px]">
            {[
              ['/super-admin/approvals', 'Newspaper Approval Centre'],
              ['/super-admin/admins', 'Admin accounts and their permissions'],
              ['/users', 'All staff accounts'],
              ['/roles', 'Roles and permissions'],
              ['/settings', 'Publication, editorial and system settings'],
              ['/audit', 'Audit log'],
              ['/', 'Newsroom dashboard'],
            ].map(([href, label]) => (
              <li key={href}>
                <Link href={href!} className="font-medium text-navy hover:underline">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </>
  );
}
