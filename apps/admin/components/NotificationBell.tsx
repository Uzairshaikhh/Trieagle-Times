'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api-client';
import { fmtDateTime } from '@/lib/use-api';

interface Note {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

/** Unread count polled every 60 s; dropdown shows the latest notifications. */
export function NotificationBell() {
  const [data, setData] = useState<{ items: Note[]; unread: number } | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const load = () => api<{ items: Note[]; unread: number }>('/notifications').then(setData).catch(() => undefined);

  useEffect(() => {
    void load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  async function readAll() {
    await api('/notifications/read-all', { method: 'POST' });
    await load();
  }

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Notifications${data?.unread ? `, ${data.unread} unread` : ''}`}
        className="relative flex h-8 items-center gap-1.5 rounded-sm px-2 text-[13px] text-ink hover:bg-neutral-50"
      >
        Notifications
        {Boolean(data?.unread) && (
          <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand-red px-1 text-[10.5px] font-bold text-paper tabular-nums">{data!.unread}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-40 w-[360px] border border-border bg-paper shadow-lift">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-ink-2">Notifications</p>
            {Boolean(data?.unread) && (
              <button onClick={() => void readAll()} className="text-[12px] text-navy hover:underline">
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-[420px] divide-y divide-border overflow-y-auto">
            {data?.items.length ? (
              data.items.map((n) => (
                <li key={n.id} className={n.readAt ? '' : 'bg-warm'}>
                  <Link
                    href={n.link ?? '#'}
                    onClick={() => {
                      setOpen(false);
                      if (!n.readAt) void api(`/notifications/${n.id}/read`, { method: 'POST' }).then(load);
                    }}
                    className="block px-4 py-3 hover:bg-neutral-50"
                  >
                    <p className="text-[13px] font-medium">{n.title}</p>
                    {n.body && <p className="mt-0.5 line-clamp-2 text-[12.5px] text-ink-2">{n.body}</p>}
                    <p className="mt-1 text-[11px] text-ink-2">{fmtDateTime(n.createdAt)}</p>
                  </Link>
                </li>
              ))
            ) : (
              <li className="px-4 py-6 text-center text-[13px] text-ink-2">You’re all caught up.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
