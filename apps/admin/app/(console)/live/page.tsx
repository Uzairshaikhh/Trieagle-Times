'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, LangBadge, Notice, Select } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { DeleteButton } from '@/components/DeleteButton';

interface Blog { id: string; title: string; language: 'en' | 'hi'; status: string; isBreaking: boolean; updatedAt: string; _count: { updates: number } }

export default function LiveBlogs() {
  const { can } = useAuth();
  const router = useRouter();
  const { data, reload } = useApi<Blog[]>('/liveblogs');
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const b = await api<{ id: string }>('/liveblogs', { method: 'POST', body: JSON.stringify({ language: f.get('language'), title: f.get('title'), summary: f.get('summary') || null, isBreaking: f.get('isBreaking') === 'on' }) });
      router.push(`/live/${b.id}`);
    } catch (x) {
      setErr(errorMessage(x));
    }
  }
  return (
    <>
      <PageHeader kicker="Editorial" title="Live blogs" description="Running coverage of an event: post timestamped updates with photos or videos; readers see them on the live page within seconds." actions={can('liveblogs.create') && <Button onClick={() => setOpen(true)}>New live blog</Button>} />
      <ul className="divide-y divide-border border border-border bg-paper">
        {data?.map((b) => (
          <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <Link href={`/live/${b.id}`} className="font-serif text-[16.5px] font-semibold hover:underline" lang={b.language}>{b.title}</Link>
              <p className="mt-0.5 text-[12.5px] text-ink-2">{b._count.updates} updates · {fmtDateTime(b.updatedAt)}</p>
            </div>
            <span className="flex shrink-0 items-center gap-1.5">
              {b.isBreaking && <Badge tone="red">Breaking</Badge>}
              <Badge tone={b.status === 'LIVE' ? 'red' : b.status === 'ENDED' ? 'neutral' : 'navy'}>{b.status === 'LIVE' ? '● Live' : b.status.toLowerCase()}</Badge>
              <LangBadge lang={b.language} />
              {(can('liveblogs.update') || can('liveblogs.publish')) && <DeleteButton type="liveblog" id={b.id} name={b.title} warn="All its updates are deleted too." onDeleted={() => void reload()} />}
            </span>
          </li>
        ))}
      </ul>
      {data && data.length === 0 && <p className="py-10 text-center text-[14px] text-ink-2">No live blogs yet.</p>}
      <Drawer open={open} title="New live blog" onClose={() => setOpen(false)}>
        <form onSubmit={create} className="space-y-4">
          <Field label="Title" name="title" required minLength={3} placeholder="Budget 2027: live updates" />
          <Field label="Summary (optional)" name="summary" />
          <Select label="Language" name="language" defaultValue="en">
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </Select>
          <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="isBreaking" /> Breaking news (highlighted on the homepage)</label>
          <Notice>{err}</Notice>
          <Button type="submit">Create</Button>
        </form>
      </Drawer>
    </>
  );
}
