'use client';

import { Node, mergeAttributes } from '@tiptap/core';
import { useState, type FormEvent } from 'react';
import { Button, Field, cx } from '@trieagle/ui';
import { externalVideo } from '@trieagle/shared';
import { Drawer, Notice } from './Kit';
import { MediaPicker } from './MediaPicker';
import { useApi } from '@/lib/use-api';
import { VideoUploader, fmtBytes, type UploadProgress } from '@/lib/video-upload';
import type { VideoList } from '@/lib/videos';

/**
 * Media embedded in an article body. Each is a single block holding only a reference (video id,
 * YouTube / Vimeo id, library image id or gallery id) plus caption and credit — the same
 * allow-list the server validates. The website resolves them and shows only published media.
 */
const card = (icon: string, label: string, detail: string) => {
  const dom = document.createElement('figure');
  dom.className = 'tt-embed';
  dom.contentEditable = 'false';
  dom.setAttribute('data-embed', label.toLowerCase());
  const b = document.createElement('strong');
  b.textContent = `${icon} ${label}`;
  const s = document.createElement('span');
  s.textContent = detail;
  dom.append(b, s);
  return { dom };
};
const attr = (name: string) => ({ default: null, parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`), renderHTML: (a: Record<string, unknown>) => (a[name] ? { [`data-${name}`]: a[name] } : {}) });

export const VideoNode = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ videoId: attr('videoId'), provider: attr('provider'), externalId: attr('externalId'), caption: attr('caption'), credit: attr('credit') }),
  parseHTML: () => [{ tag: 'figure[data-embed="video"]' }],
  renderHTML: ({ HTMLAttributes }) => ['figure', mergeAttributes(HTMLAttributes, { 'data-embed': 'video' })],
  addNodeView: () => ({ node }) =>
    card('▶', 'Video', [node.attrs['provider'] ? `${node.attrs['provider'] === 'VIMEO' ? 'Vimeo' : 'YouTube'} ${node.attrs['externalId']}` : 'Uploaded video', node.attrs['caption']].filter(Boolean).join(' · ')),
});
export const ImageNode = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ mediaId: attr('mediaId'), caption: attr('caption'), credit: attr('credit') }),
  parseHTML: () => [{ tag: 'figure[data-embed="image"]' }],
  renderHTML: ({ HTMLAttributes }) => ['figure', mergeAttributes(HTMLAttributes, { 'data-embed': 'image' })],
  addNodeView: () => ({ node }) => card('🖼', 'Image', [node.attrs['caption'], node.attrs['credit']].filter(Boolean).join(' · ') || 'Library image'),
});
export const GalleryNode = Node.create({
  name: 'gallery',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ galleryId: attr('galleryId'), caption: attr('caption') }),
  parseHTML: () => [{ tag: 'figure[data-embed="gallery"]' }],
  renderHTML: ({ HTMLAttributes }) => ['figure', mergeAttributes(HTMLAttributes, { 'data-embed': 'gallery' })],
  addNodeView: () => ({ node }) => card('▦', 'Photo gallery', node.attrs['caption'] || 'Gallery'),
});

type Insert = (node: { type: 'video' | 'image' | 'gallery'; attrs: Record<string, string | null> }) => void;

/** “Add video”: upload a file, pick an existing video, or paste a YouTube / Vimeo link. */
export function VideoDialog({ open, onClose, onInsert, language }: { open: boolean; onClose: () => void; onInsert: Insert; language: 'en' | 'hi' }) {
  const [tab, setTab] = useState<'existing' | 'upload' | 'link'>('existing');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<{ videoId?: string; provider?: string; externalId?: string; label: string } | null>(null);
  const [up, setUp] = useState<UploadProgress | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { data } = useApi<VideoList>(open && tab === 'existing' ? `/videos?language=${language}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}` : null);

  function upload(file: File) {
    setErr(null);
    const u = new VideoUploader(file, { language, kind: 'STANDARD' }, (p) => {
      setUp(p);
      if (p.state === 'queued' && p.videoId) setPicked({ videoId: p.videoId, label: file.name });
    });
    void u.start();
  }
  function insert(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    let target = picked;
    if (tab === 'link') {
      const ext = externalVideo(String(f.get('url') ?? ''));
      if (!ext) return setErr('Paste a YouTube or Vimeo link.');
      target = { provider: ext.provider, externalId: ext.id, label: ext.provider };
    }
    if (!target) return setErr('Choose or upload a video first.');
    onInsert({ type: 'video', attrs: { videoId: target.videoId ?? null, provider: target.provider ?? null, externalId: target.externalId ?? null, caption: String(f.get('caption') ?? '').trim() || null, credit: String(f.get('credit') ?? '').trim() || null } });
    setPicked(null);
    setUp(null);
    onClose();
  }
  const tabBtn = (k: typeof tab, label: string) => (
    <button type="button" onClick={() => { setTab(k); setErr(null); }} aria-pressed={tab === k} className={cx('border-b-2 px-3 py-2 text-[13.5px] font-semibold', tab === k ? 'border-brand-red text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>{label}</button>
  );
  return (
    <Drawer open={open} title="Add a video to the article" onClose={onClose} width={680}>
      <form onSubmit={insert} className="space-y-4" data-testid="video-dialog">
        <div className="flex gap-1 border-b border-border">{tabBtn('existing', 'Choose a video')}{tabBtn('upload', 'Upload a new video')}{tabBtn('link', 'YouTube / Vimeo link')}</div>
        {tab === 'existing' && (
          <>
            <Field label="Search videos" name="vq" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title or tag" />
            <ul className="grid max-h-[46vh] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3">
              {data?.items.filter((v) => v.status !== 'ARCHIVED').map((v) => (
                <li key={v.id}>
                  <button type="button" onClick={() => setPicked({ videoId: v.id, label: v.title })} className={cx('block w-full border text-left', picked?.videoId === v.id ? 'border-navy ring-2 ring-navy' : 'border-border')}>
                    <span className="relative block aspect-video bg-shade">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {v.thumbnail && <img src={v.thumbnail} alt="" className="absolute inset-0 h-full w-full object-cover" />}
                    </span>
                    <span className="block p-1.5 text-[12.5px] leading-snug" lang={v.language}>{v.title}</span>
                    <span className="block px-1.5 pb-1.5 text-[11px] text-ink-2">{v.status === 'PUBLISHED' ? 'Published' : 'Not published yet — appears in the article once published'}</span>
                  </button>
                </li>
              ))}
            </ul>
            {data && data.items.length === 0 && <p className="text-[13px] text-ink-2">No videos in this language yet — upload one.</p>}
          </>
        )}
        {tab === 'upload' && (
          <div className="space-y-2 text-[13.5px]">
            <label className="inline-flex h-10 cursor-pointer items-center bg-navy-solid px-4 font-semibold text-white">
              Choose a video file
              <input type="file" accept="video/*,.mp4,.mov,.m4v,.webm,.mkv" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
            {up && (
              <p className={up.state === 'error' ? 'text-danger' : 'text-ink-2'}>
                {up.fileName}: {fmtBytes(up.sentBytes)} / {fmtBytes(up.sizeBytes)} — {up.state === 'queued' ? 'uploaded; it is processed in the background and appears in the article once ready and published.' : up.state}
                {up.error ? ` (${up.error})` : ''}
              </p>
            )}
            <p className="text-[12.5px] text-ink-2">The video is also added to the Videos library, where its details can be completed and it can be published.</p>
          </div>
        )}
        {tab === 'link' && <Field label="YouTube or Vimeo link" name="url" placeholder="https://youtu.be/… or https://vimeo.com/…" />}
        {picked && tab !== 'link' && <p className="text-[13px]">Selected: <strong>{picked.label}</strong></p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Caption (optional)" name="caption" maxLength={300} />
          <Field label="Credit (optional)" name="credit" maxLength={120} />
        </div>
        <Notice>{err}</Notice>
        <Button type="submit">Insert video</Button>
      </form>
    </Drawer>
  );
}

/** “Add image”: a library image (or a new upload) with caption and credit. */
export function ImageDialog({ open, onClose, onInsert }: { open: boolean; onClose: () => void; onInsert: Insert }) {
  const [pick, setPick] = useState(false);
  const [media, setMedia] = useState<{ id: string; thumb: string | null; caption: string | null; credit: string | null } | null>(null);
  function insert(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!media) return;
    const f = new FormData(e.currentTarget);
    onInsert({ type: 'image', attrs: { mediaId: media.id, caption: String(f.get('caption') ?? '').trim() || null, credit: String(f.get('credit') ?? '').trim() || null } });
    setMedia(null);
    onClose();
  }
  return (
    <Drawer open={open} title="Add an image to the article" onClose={onClose}>
      <form onSubmit={insert} className="space-y-4" key={media?.id ?? 'none'}>
        {media?.thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={media.thumb} alt="" className="max-h-56 border border-border object-contain" />
        )}
        <Button type="button" variant="secondary" onClick={() => setPick(true)}>{media ? 'Choose another image' : 'Choose or upload an image'}</Button>
        <Field label="Caption" name="caption" defaultValue={media?.caption ?? ''} maxLength={300} />
        <Field label="Credit" name="credit" defaultValue={media?.credit ?? ''} maxLength={120} />
        <Button type="submit" disabled={!media}>Insert image</Button>
        <MediaPicker open={pick} onClose={() => setPick(false)} onPick={(m) => { setPick(false); setMedia({ id: m.id, thumb: m.urls.thumb, caption: m.captionEn, credit: m.credit }); }} />
      </form>
    </Drawer>
  );
}

/** “Add gallery”: one of the photo galleries / photo stories. */
export function GalleryDialog({ open, onClose, onInsert, language }: { open: boolean; onClose: () => void; onInsert: Insert; language: 'en' | 'hi' }) {
  const { data } = useApi<{ id: string; title: string; status: string; itemCount: number }[]>(open ? `/galleries?language=${language}` : null);
  return (
    <Drawer open={open} title="Add a photo gallery" onClose={onClose}>
      <ul className="divide-y divide-border border border-border">
        {data?.map((g) => (
          <li key={g.id}>
            <button type="button" className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-warm" onClick={() => { onInsert({ type: 'gallery', attrs: { galleryId: g.id, caption: g.title } }); onClose(); }}>
              <span lang={language}>{g.title}</span>
              <span className="text-[12px] text-ink-2">{g.itemCount} photos · {g.status.toLowerCase()}</span>
            </button>
          </li>
        ))}
      </ul>
      {data && data.length === 0 && <p className="text-[13px] text-ink-2">No galleries in this language yet (Photo Galleries).</p>}
    </Drawer>
  );
}
