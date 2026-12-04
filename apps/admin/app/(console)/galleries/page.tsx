'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Select, TextArea, td, th } from '@/components/Kit';
import { MediaPicker, type MediaItem } from '@/components/MediaPicker';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

interface Gallery { id: string; language: 'en' | 'hi'; kind: 'GALLERY' | 'STORY'; title: string; summary: string | null; status: string; publishedAt: string | null; isFeatured: boolean; itemCount?: number }
interface Item { mediaId: string; caption: string | null; credit: string | null; media: MediaItem | null }

export default function GalleriesPage() {
  const { can } = useAuth();
  const { data, reload } = useApi<Gallery[]>('/galleries');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<(Gallery & { items: Item[] }) | null>(null);
  const [picker, setPicker] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg({ tone: 'success', text: ok }); await reload(); } catch (e) { setMsg({ tone: 'error', text: errorMessage(e) }); }
  };
  const load = async (id: string) => setOpen(await api(`/galleries/${id}`));
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await run(async () => {
      const g = await api<Gallery>('/galleries', { method: 'POST', body: JSON.stringify({ language: f.get('language'), kind: f.get('kind'), title: f.get('title'), summary: f.get('summary') || null }) });
      setCreating(false);
      await load(g.id);
    }, 'Created. Now add photos.');
  }
  const saveItems = (items: Item[]) => open && void run(async () => setOpen(await api(`/galleries/${open.id}/items`, { method: 'PUT', body: JSON.stringify({ items: items.map(({ mediaId, caption, credit }) => ({ mediaId, caption, credit })) }) })), 'Photos saved.');
  const setItem = (i: number, p: Partial<Item>) => open && setOpen({ ...open, items: open.items.map((x, n) => (n === i ? { ...x, ...p } : x)) });
  const moveItem = (i: number, d: number) => { if (!open) return; const n = [...open.items]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x!); setOpen({ ...open, items: n }); };

  return (
    <>
      <PageHeader kicker="Website" title="Photo galleries & stories" description="Sequenced photographs with captions. Photos need alt text in the gallery's language before publishing." actions={can('galleries.create') && <Button onClick={() => setCreating(true)}>New gallery</Button>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <table className="w-full border-collapse bg-paper">
        <thead><tr><th className={th}>Gallery</th><th className={th}>Photos</th><th className={th}>Status</th><th className={th} /></tr></thead>
        <tbody>
          {data?.map((g) => (
            <tr key={g.id} className="cursor-pointer hover:bg-warm" onClick={() => void load(g.id)}>
              <td className={td} lang={g.language}><p className="font-medium">{g.title}</p><p className="text-[12px] text-ink-2">{g.language.toUpperCase()} · {g.kind === 'STORY' ? 'photo story' : 'gallery'}</p></td>
              <td className={cx(td, 'tabular-nums')}>{g.itemCount}</td>
              <td className={td}>{g.status === 'PUBLISHED' ? <Badge tone="success">live</Badge> : <Badge tone="neutral">draft</Badge>} <span className="text-[11.5px] text-ink-2">{fmtDateTime(g.publishedAt)}</span></td>
              <td className={cx(td, 'text-right text-[13px] text-navy')}>Open</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data?.length === 0 && <p className="px-3 py-8 text-center text-[13px] text-ink-2">No galleries yet.</p>}

      <Drawer open={creating} title="New gallery" onClose={() => setCreating(false)}>
        <form onSubmit={create} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Select label="Language" name="language" defaultValue="en"><option value="en">English</option><option value="hi">Hindi</option></Select>
            <Select label="Kind" name="kind" defaultValue="GALLERY"><option value="GALLERY">Photo gallery</option><option value="STORY">Photo story</option></Select>
          </div>
          <Field label="Title" name="title" required minLength={3} />
          <TextArea label="Summary" name="summary" />
          <Button type="submit">Create</Button>
        </form>
      </Drawer>

      <Drawer open={Boolean(open)} title={open?.title ?? ''} onClose={() => setOpen(null)} width={760}>
        {open && (
          <div className="space-y-5" lang={open.language}>
            <div className="flex flex-wrap gap-2">
              {can('galleries.update') && <Button size="sm" variant="secondary" onClick={() => setPicker(true)}>Add photo</Button>}
              {can('galleries.update') && <Button size="sm" variant="secondary" onClick={() => saveItems(open.items)}>Save order & captions</Button>}
              {can('galleries.update') && <Button size="sm" onClick={() => void run(async () => setOpen(await api(`/galleries/${open.id}/${open.status === 'PUBLISHED' ? 'unpublish' : 'publish'}`, { method: 'POST' })), open.status === 'PUBLISHED' ? 'Unpublished.' : 'Published.')}>{open.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}</Button>}
              {can('galleries.delete') && <Button size="sm" variant="danger" onClick={() => window.confirm('Delete this gallery?') && void run(() => api(`/galleries/${open.id}`, { method: 'DELETE' }).then(() => setOpen(null)), 'Deleted.')}>Delete</Button>}
            </div>
            <ol className="space-y-3">
              {open.items.map((it, i) => (
                <li key={`${it.mediaId}-${i}`} className="flex gap-3 border border-border bg-paper p-2">
                  {it.media?.urls.thumb && <img src={it.media.urls.thumb} alt="" className="h-20 w-28 shrink-0 object-cover" />}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <input aria-label="Caption" value={it.caption ?? ''} placeholder={it.media?.captionEn ?? 'Caption'} onChange={(e) => setItem(i, { caption: e.target.value || null })} className="h-8 w-full rounded-sm border border-border px-2 text-[13px]" />
                    <input aria-label="Credit" value={it.credit ?? ''} placeholder={it.media?.credit ?? 'Credit'} onChange={(e) => setItem(i, { credit: e.target.value || null })} className="h-8 w-full rounded-sm border border-border px-2 text-[13px]" />
                    {!(open.language === 'hi' ? it.media?.altTextHi : it.media?.altTextEn) && <p className="text-[11.5px] text-warning">Needs {open.language === 'hi' ? 'Hindi' : 'English'} alt text (Media library)</p>}
                  </div>
                  <div className="flex flex-col text-[13px]">
                    <button aria-label="Move up" disabled={i === 0} onClick={() => moveItem(i, -1)} className="disabled:opacity-30">↑</button>
                    <button aria-label="Move down" disabled={i === open.items.length - 1} onClick={() => moveItem(i, 1)} className="disabled:opacity-30">↓</button>
                    <button aria-label="Remove" onClick={() => setOpen({ ...open, items: open.items.filter((_, n) => n !== i) })} className="text-danger">✕</button>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </Drawer>
      <MediaPicker open={picker} onClose={() => setPicker(false)} onPick={(m) => { setPicker(false); if (open) saveItems([...open.items, { mediaId: m.id, caption: null, credit: null, media: m }]); }} />
    </>
  );
}
