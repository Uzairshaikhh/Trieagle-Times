'use client';

import Link from 'next/link';
import { Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { api } from '@/lib/api-client';
import { fmtDateTime, useApi } from '@/lib/use-api';

interface Note {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export default function NotificationsPage() {
  const { data, reload } = useApi<{ items: Note[]; unread: number }>('/notifications');
  return (
    <>
      <PageHeader
        kicker="Governance"
        title="Notifications"
        description="Workflow updates on stories you write or review."
        actions={
          Boolean(data?.unread) && (
            <Button variant="secondary" onClick={() => void api('/notifications/read-all', { method: 'POST' }).then(reload)}>
              Mark all read
            </Button>
          )
        }
      />
      <ul className="max-w-3xl divide-y divide-border border-y border-border bg-paper">
        {data?.items.map((n) => (
          <li key={n.id} className={cx('px-4 py-3', !n.readAt && 'border-l-[3px] border-l-brand-red')}>
            <Link href={n.link ?? '#'} onClick={() => !n.readAt && void api(`/notifications/${n.id}/read`, { method: 'POST' })} className="block">
              <p className={cx('text-[14px]', !n.readAt && 'font-semibold')}>{n.title}</p>
              {n.body && <p className="text-[13px] text-ink-2">{n.body}</p>}
              <p className="mt-0.5 text-[11.5px] text-ink-2">{fmtDateTime(n.createdAt)}</p>
            </Link>
          </li>
        ))}
        {data?.items.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-ink-2">No notifications.</li>}
      </ul>
    </>
  );
}
