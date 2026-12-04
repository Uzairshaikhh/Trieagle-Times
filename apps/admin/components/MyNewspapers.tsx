'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';

const ORDER = [
  ['DRAFT', 'Drafts'],
  ['IN_DESIGN', 'In design'],
  ['PENDING_APPROVAL', 'Pending Super Admin approval'],
  ['REVISION_REQUESTED', 'Revision requested'],
  ['REJECTED', 'Rejected'],
  ['PUBLISHED', 'Published'],
] as const;

/** Admin dashboard strip: the signed-in user's newspapers by status. */
export function MyNewspapers() {
  const { can } = useAuth();
  const { data } = useApi<Record<string, number>>(can('issues.read') && !can('issues.approve') ? '/newspapers-mine' : null);
  if (!data) return null;
  return (
    <section aria-label="My newspapers" className="mb-10">
      <h2 className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider">
        <span aria-hidden className="h-[3px] w-6 bg-brand-red" /> My newspapers
      </h2>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {ORDER.map(([k, label]) => (
          <Link key={k} href="/issues" className={`block border-t-2 pt-2 hover:opacity-80 ${k === 'REVISION_REQUESTED' && data[k] ? 'border-[#c77d00]' : k === 'REJECTED' && data[k] ? 'border-danger' : 'border-ink'}`}>
            <p className="text-[12px] text-ink-2">{label}</p>
            <p className="font-serif text-[26px] font-semibold tabular-nums">{data[k] ?? 0}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
