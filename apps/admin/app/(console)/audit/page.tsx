'use client';

import { Fragment, useState } from 'react';
import { cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, Pagination, td, th } from '@/components/Kit';
import { fmtDateTime, useApi } from '@/lib/use-api';

interface Entry {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: unknown;
  ip: string | null;
  createdAt: string;
  actor: { displayName: string; email: string } | null;
}

const PREFIXES = ['', 'auth.', 'article.', 'user.', 'role.', 'media.', 'category.', 'publication.', 'settings.'];

export default function AuditPage() {
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const { data, error } = useApi<{ items: Entry[]; total: number; page: number; pageSize: number }>(`/audit?page=${page}&pageSize=50${action ? `&action=${encodeURIComponent(action)}` : ''}`);
  return (
    <>
      <PageHeader kicker="Governance" title="Audit log" description="An append-only record of sign-ins, editorial decisions, permission changes and settings changes. It cannot be edited or deleted from the application." />
      <Notice>{error}</Notice>
      <div className="mb-4 flex gap-3">
        <select aria-label="Filter by area" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
          {PREFIXES.map((p) => (
            <option key={p} value={p}>
              {p ? p.replace('.', '') : 'All activity'}
            </option>
          ))}
        </select>
      </div>
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>When</th>
            <th className={th}>Who</th>
            <th className={th}>Action</th>
            <th className={th}>Subject</th>
            <th className={th}>IP</th>
          </tr>
        </thead>
        <tbody>
          {data?.items.map((e) => (
            <Fragment key={e.id}>
              <tr className="cursor-pointer hover:bg-warm" onClick={() => setOpen(open === e.id ? null : e.id)}>
                <td className={cx(td, 'whitespace-nowrap tabular-nums text-ink-2')}>{fmtDateTime(e.createdAt)}</td>
                <td className={td}>{e.actor?.displayName ?? <span className="text-ink-2">System / anonymous</span>}</td>
                <td className={cx(td, 'font-mono text-[12.5px] text-navy')}>{e.action}</td>
                <td className={cx(td, 'text-[12.5px] text-ink-2')}>
                  {e.entityType} {e.entityId && <span className="font-mono">{e.entityId.slice(0, 8)}</span>}
                </td>
                <td className={cx(td, 'font-mono text-[12px] text-ink-2')}>{e.ip ?? '—'}</td>
              </tr>
              {open === e.id && e.metadata != null && (
                <tr>
                  <td colSpan={5} className="border-b border-border bg-warm px-3 py-2">
                    <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[12px]">{JSON.stringify(e.metadata, null, 2)}</pre>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </>
  );
}
