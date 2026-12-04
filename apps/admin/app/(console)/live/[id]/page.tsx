'use client';

import Link from 'next/link';
import { use, useState, type FormEvent } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { MediaPicker } from '@/components/MediaPicker';
import { PageHeader } from '@/components/PageHeader';
import { Notice, TextArea } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Update { id: string; headline: string | null; body: string; mediaId: string | null; isPinned: boolean; isKeyEvent: boolean; createdAt: string }
interface Blog { id: string; title: string; summary: string | null; language: 'en' | 'hi'; slug: string; status: string; isBreaking: boolean; updates: Update[] }
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export default function LiveBlogEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useAuth();
  const { data: b, reload } = useApi<Blog>(`/liveblogs/${id}`);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [photo, setPhoto] = useState<{ id: string; thumb: string | null } | null>(null);
  const [pick, setPick] = useState(false);
  const [formKey, setFormKey] = useState(0);
  if (!b) return <p className="text-ink-2">Loading…</p>;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      await reload();
      setMsg({ tone: 'success', text: ok });
      return true;
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
      return false;
    }
  };
  async function post(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const ok = await run(() => api(`/liveblogs/${id}/updates`, { method: 'POST', body: JSON.stringify({ headline: f.get('headline') || null, body: f.get('body'), mediaId: photo?.id ?? null, isPinned: f.get('isPinned') === 'on', isKeyEvent: f.get('isKeyEvent') === 'on' }) }), 'Update posted.');
    if (ok) {
      setPhoto(null);
      setFormKey((k) => k + 1);
    }
  }
  const status = (s: string, ok: string) => run(() => api(`/liveblogs/${id}/status`, { method: 'POST', body: JSON.stringify({ status: s }) }), ok);
  return (
    <>
      <PageHeader
        kicker={<Link href="/live" className="hover:underline">← Live blogs</Link>}
        title={b.title}
        description={b.summary ?? undefined}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={b.status === 'LIVE' ? 'red' : 'neutral'}>{b.status === 'LIVE' ? '● Live' : b.status.toLowerCase()}</Badge>
            {can('liveblogs.publish') && b.status === 'DRAFT' && <Button size="sm" onClick={() => void status('LIVE', 'Live — readers can follow it now.')}>Go live</Button>}
            {can('liveblogs.publish') && b.status === 'LIVE' && <Button size="sm" variant="secondary" onClick={() => window.confirm('End the live blog? It stays readable as a record.') && void status('ENDED', 'Ended.')}>End live blog</Button>}
            {can('liveblogs.publish') && b.status === 'ENDED' && <Button size="sm" variant="secondary" onClick={() => void status('LIVE', 'Live again.')}>Resume</Button>}
            {['LIVE', 'ENDED'].includes(b.status) && <a href={`${SITE}/${b.language}/live/${encodeURIComponent(b.slug)}`} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-navy hover:underline">View ↗</a>}
          </div>
        }
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {can('liveblogs.update') && b.status !== 'ARCHIVED' && (
        <form key={formKey} onSubmit={post} className="mb-8 space-y-3 border border-border bg-warm p-4" lang={b.language} data-testid="live-composer">
          <Field label="Headline (optional)" name="headline" maxLength={200} />
          <TextArea label="Update" name="body" required rows={4} placeholder="What just happened?" />
          <div className="flex flex-wrap items-center gap-4 text-[13.5px]">
            <Button type="button" size="sm" variant="secondary" onClick={() => setPick(true)}>{photo ? 'Change photo' : 'Add photo'}</Button>
            {photo?.thumb && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo.thumb} alt="" className="h-12 border border-border" />
            )}
            <label className="flex items-center gap-1.5"><input type="checkbox" name="isKeyEvent" /> Key event</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" name="isPinned" /> Pin at the top</label>
            <Button type="submit" className="ml-auto">Post update</Button>
          </div>
          <MediaPicker open={pick} onClose={() => setPick(false)} onPick={(m) => { setPick(false); setPhoto({ id: m.id, thumb: m.urls.thumb }); }} />
        </form>
      )}
      <ol className="space-y-3" data-testid="live-admin-updates">
        {b.updates.map((u) => (
          <li key={u.id} className="border border-border bg-paper p-3 text-[14px]" lang={b.language}>
            <p className="flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
              {fmtDateTime(u.createdAt)}
              {u.isKeyEvent && <Badge tone="red">Key event</Badge>}
              {u.isPinned && <Badge tone="navy">Pinned</Badge>}
              {u.mediaId && <span>· photo</span>}
            </p>
            {u.headline && <p className="mt-1 font-semibold">{u.headline}</p>}
            <p className="mt-1 whitespace-pre-line">{u.body}</p>
            {can('liveblogs.update') && (
              <p className="mt-2 flex gap-3 text-[12.5px]">
                <button className="text-navy hover:underline" onClick={() => void run(() => api(`/liveblogs/${id}/updates/${u.id}`, { method: 'PATCH', body: JSON.stringify({ isPinned: !u.isPinned }) }), u.isPinned ? 'Unpinned.' : 'Pinned.')}>{u.isPinned ? 'Unpin' : 'Pin'}</button>
                <button className="text-navy hover:underline" onClick={() => { const t = window.prompt('Edit the update', u.body); if (t && t.trim() !== u.body) void run(() => api(`/liveblogs/${id}/updates/${u.id}`, { method: 'PATCH', body: JSON.stringify({ body: t.trim() }) }), 'Edited.'); }}>Edit</button>
                <button className="text-danger hover:underline" onClick={() => window.confirm('Remove this update from the live page?') && void run(() => api(`/liveblogs/${id}/updates/${u.id}`, { method: 'DELETE' }), 'Removed.')}>Remove</button>
              </p>
            )}
          </li>
        ))}
      </ol>
      {b.updates.length === 0 && <p className="text-ink-2">No updates yet — post the first one, then go live.</p>}
    </>
  );
}
