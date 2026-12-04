'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, LangBadge, Notice, Select } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { VideoUploader, fmtBytes, fmtDuration, type UploadProgress } from '@/lib/video-upload';
import { PROCESSING, VIDEO_STATUS, type VideoItem, type VideoList } from '@/lib/videos';

const TABS = [
  { key: 'all', label: 'All', q: '' },
  { key: 'full', label: 'Full-length', q: 'kind=STANDARD' },
  { key: 'shorts', label: 'Shorts', q: 'kind=shorts' },
  { key: 'review', label: 'Pending review', q: 'status=PENDING_REVIEW' },
  { key: 'published', label: 'Published', q: 'status=PUBLISHED' },
  { key: 'drafts', label: 'Drafts', q: 'status=DRAFT' },
  { key: 'processing', label: 'Processing', q: 'processing=PROCESSING' },
  { key: 'failed', label: 'Failed', q: 'processing=FAILED' },
] as const;

const STATE_LABEL: Record<string, string> = { preparing: 'Preparing…', uploading: 'Uploading', paused: 'Paused', finishing: 'Checking the file…', queued: 'Uploaded — processing in the background', error: 'Stopped', cancelled: 'Cancelled' };

export default function VideosPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('all');
  const [lang, setLang] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const query = [TABS.find((t) => t.key === tab)!.q, lang && `language=${lang}`, q.trim() && `q=${encodeURIComponent(q.trim())}`, `page=${page}`].filter(Boolean).join('&');
  const { data, reload, error } = useApi<VideoList>(`/videos?${query}`);
  const { data: limits } = useApi<{ maxBytes: number; accepted: string[] }>(can('videos.create') ? '/video-uploads/limits' : null);

  // Uploads in this browser tab.
  const [uploads, setUploads] = useState<UploadProgress[]>([]);
  const uploaders = useRef(new Map<string, VideoUploader>());
  const [upLang, setUpLang] = useState<'en' | 'hi'>('en');
  const [upKind, setUpKind] = useState<'STANDARD' | 'SHORT'>('STANDARD');
  const [drag, setDrag] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);

  const onProgress = useCallback((p: UploadProgress) => {
    setUploads((list) => list.map((x) => (x.key === p.key ? p : x)));
    if (p.state === 'queued') void reload();
  }, [reload]);

  function add(files: FileList | File[]) {
    setMsg(null);
    for (const f of Array.from(files)) {
      const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
      if (limits && !limits.accepted.includes(ext)) {
        setMsg({ tone: 'error', text: `${f.name}: not a supported video (${limits.accepted.join(', ').toUpperCase()}).` });
        continue;
      }
      if (limits && f.size > limits.maxBytes) {
        setMsg({ tone: 'error', text: `${f.name} is ${fmtBytes(f.size)}; the limit is ${fmtBytes(limits.maxBytes)}.` });
        continue;
      }
      const u = new VideoUploader(f, { language: upLang, kind: upKind }, onProgress);
      uploaders.current.set(u.key, u);
      setUploads((list) => [{ key: u.key, fileName: f.name, sizeBytes: f.size, sentBytes: 0, state: 'preparing', bytesPerSecond: 0 }, ...list]);
      void u.start();
    }
  }

  // While anything is processing, refresh the list so statuses move on by themselves.
  const busy = Boolean(data?.items.some((v) => ['UPLOADING', 'QUEUED', 'PROCESSING'].includes(v.processing)));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void reload(), 4000);
    return () => clearInterval(t);
  }, [busy, reload]);

  // Warn before closing the tab while an upload is running.
  const active = uploads.some((u) => ['preparing', 'uploading', 'finishing'].includes(u.state));
  useEffect(() => {
    if (!active) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [active]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (e.dataTransfer.files.length) add(e.dataTransfer.files);
  };

  return (
    <>
      <PageHeader
        kicker="Website"
        title="Videos & Shorts"
        description="Upload full-length news videos and vertical TRIEAGLE SHORTS straight from your computer, or add a YouTube / Vimeo link. Uploaded files are checked, converted for the web and given a thumbnail automatically."
        actions={can('videos.create') && <Button variant="secondary" onClick={() => setLinkOpen(true)}>Add YouTube / Vimeo link</Button>}
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      {can('videos.create') && (
        <section aria-label="Upload videos" className="mb-8">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            data-testid="video-dropzone"
            className={cx('flex flex-col items-center justify-center gap-3 border-2 border-dashed px-6 py-8 text-center transition-colors', drag ? 'border-navy bg-info-tint' : 'border-border bg-warm')}
          >
            <svg aria-hidden width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-navy"><rect x="3" y="5" width="13" height="14" rx="2" /><path d="M16 10l5-3v10l-5-3z" /><path d="M9.5 9v6M7 11.5l2.5-2.5 2.5 2.5" /></svg>
            <p className="text-[15px] font-semibold">Drag and drop video files here</p>
            <p className="text-[13px] text-ink-2">
              MP4, MOV, M4V, WebM or MKV · up to {limits ? fmtBytes(limits.maxBytes) : '…'} each · several files at once. Large files upload in parts and can be paused and resumed.
            </p>
            <div className="mt-1 flex flex-wrap items-end justify-center gap-3">
              <Select label="Language" value={upLang} onChange={(e) => setUpLang(e.target.value as 'en' | 'hi')} className="w-36">
                <option value="en">English</option>
                <option value="hi">Hindi</option>
              </Select>
              <Select label="Type" value={upKind} onChange={(e) => setUpKind(e.target.value as 'STANDARD' | 'SHORT')} className="w-48">
                <option value="STANDARD">Full-length video</option>
                <option value="SHORT">Short (vertical 9:16)</option>
              </Select>
              <label className="inline-flex h-10 cursor-pointer items-center rounded-sm bg-navy-solid px-5 text-sm font-semibold text-white hover:opacity-90">
                Choose video files
                <input type="file" multiple accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-m4v,.mp4,.mov,.m4v,.webm,.mkv" className="sr-only" data-testid="video-file-input" onChange={(e) => e.target.files && add(e.target.files)} />
              </label>
            </div>
          </div>

          {uploads.length > 0 && (
            <ul className="mt-4 divide-y divide-border border border-border bg-paper" data-testid="upload-queue">
              {uploads.map((u) => {
                const pct = u.sizeBytes ? Math.round((u.sentBytes / u.sizeBytes) * 100) : 0;
                const up = uploaders.current.get(u.key);
                return (
                  <li key={u.key} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13.5px]" data-upload-state={u.state}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate font-medium">{u.fileName}</span>
                        <span className="shrink-0 tabular-nums text-ink-2">
                          {fmtBytes(u.sentBytes)} / {fmtBytes(u.sizeBytes)} · {pct}%{u.state === 'uploading' && u.bytesPerSecond > 0 ? ` · ${fmtBytes(u.bytesPerSecond)}/s` : ''}
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-neutral-50" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Upload of ${u.fileName}`}>
                        <div className={cx('h-full transition-[width]', u.state === 'error' ? 'bg-danger' : u.state === 'queued' ? 'bg-success' : 'bg-navy-solid')} style={{ width: `${pct}%` }} />
                      </div>
                      <p className={cx('mt-1 text-[12.5px]', u.state === 'error' ? 'text-danger' : 'text-ink-2')}>
                        {STATE_LABEL[u.state]}
                        {u.error && u.error !== 'aborted' ? ` — ${u.error}` : ''}
                        {u.duplicateOf ? ` — note: the same file was already uploaded as “${u.duplicateOf.title}”.` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {u.state === 'uploading' && <Button size="sm" variant="secondary" onClick={() => up?.pause()}>Pause</Button>}
                      {u.state === 'paused' && <Button size="sm" variant="secondary" onClick={() => up?.resume()}>Resume</Button>}
                      {u.state === 'error' && <Button size="sm" variant="secondary" onClick={() => up?.resume()}>Retry</Button>}
                      {['preparing', 'uploading', 'paused', 'error'].includes(u.state) && <Button size="sm" variant="ghost" onClick={() => void up?.cancel()}>Cancel</Button>}
                      {u.state === 'queued' && u.videoId && <Link href={`/videos/${u.videoId}`} className="text-[13px] font-semibold text-navy hover:underline">Edit details →</Link>}
                      {['queued', 'cancelled'].includes(u.state) && (
                        <button className="text-[12.5px] text-ink-2 hover:underline" onClick={() => setUploads((l) => l.filter((x) => x.key !== u.key))}>Dismiss</button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <nav aria-label="Video filters" className="flex flex-wrap gap-1.5">
          {TABS.map((t) => {
            const n = t.key === 'review' ? data?.counts.byStatus['PENDING_REVIEW'] : t.key === 'failed' ? data?.counts.byProcessing['FAILED'] : t.key === 'processing' ? (data?.counts.byProcessing['PROCESSING'] ?? 0) + (data?.counts.byProcessing['QUEUED'] ?? 0) : undefined;
            return (
              <button key={t.key} onClick={() => { setTab(t.key); setPage(1); }} aria-pressed={tab === t.key} className={cx('rounded-full border px-3.5 py-1.5 text-[13px] font-medium', tab === t.key ? 'border-navy bg-navy-solid text-white' : 'border-border bg-paper hover:border-ink-2')}>
                {t.label}
                {n ? <span className={cx('ml-1.5 rounded-full px-1.5 text-[11px]', tab === t.key ? 'bg-paper/20' : 'bg-warm')}>{n}</span> : null}
              </button>
            );
          })}
        </nav>
        <div className="ml-auto flex gap-2">
          <Select label="Language" value={lang} onChange={(e) => { setLang(e.target.value); setPage(1); }} className="w-32">
            <option value="">All</option>
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </Select>
          <Field label="Search" name="video-q" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Title or tag" className="w-56" />
        </div>
      </div>

      {error && <Notice>{errorMessage(error)}</Notice>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-testid="video-grid">
        {data?.items.map((v) => {
          const portrait = (v.heightPx ?? 0) > (v.widthPx ?? 1) || (v.kind === 'SHORT' && !v.widthPx);
          return (
            <li key={v.id}>
              <Link href={`/videos/${v.id}`} className="group block border border-border bg-paper transition-shadow hover:shadow-[0_6px_20px_rgb(1_28_52/0.12)]">
                <span className="relative block aspect-video overflow-hidden bg-shade">
                  {v.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={v.thumbnail} alt="" className={cx('absolute inset-0 h-full w-full', portrait ? 'object-contain' : 'object-cover')} />
                  ) : (
                    <span className="absolute inset-0 flex items-center justify-center text-[12px] text-white/70">{PROCESSING[v.processing]?.label ?? 'No thumbnail'}</span>
                  )}
                  <span className="absolute left-2 top-2 flex gap-1">
                    {v.kind === 'SHORT' || v.alsoShort ? <span className="bg-brand-red px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white">Short</span> : null}
                    {v.provider !== 'UPLOAD' && <span className="bg-shade/80 px-1.5 py-0.5 text-[10.5px] font-semibold text-white">{v.provider === 'YOUTUBE' ? 'YouTube' : 'Vimeo'}</span>}
                  </span>
                  {v.durationSec ? <span className="absolute bottom-2 right-2 bg-shade/85 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">{fmtDuration(v.durationSec)}</span> : null}
                  {['QUEUED', 'PROCESSING', 'UPLOADING'].includes(v.processing) && <span className="absolute inset-x-0 bottom-0 h-1 animate-pulse bg-warning" />}
                </span>
                <span className="block p-3">
                  <span className="line-clamp-2 font-serif text-[15px] font-semibold leading-snug group-hover:underline" lang={v.language}>{v.title}</span>
                  <span className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge tone={VIDEO_STATUS[v.status]?.tone ?? 'neutral'}>{VIDEO_STATUS[v.status]?.label ?? v.status}</Badge>
                    {v.provider === 'UPLOAD' && v.processing !== 'READY' && <Badge tone={PROCESSING[v.processing]?.tone ?? 'neutral'}>{PROCESSING[v.processing]?.label ?? v.processing}</Badge>}
                    <LangBadge lang={v.language} />
                  </span>
                  <span className="mt-1.5 block text-[12px] text-ink-2">
                    {v.category?.name ?? 'No category'} · {v.viewCount} views · {fmtDateTime(v.updatedAt)}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {data && data.items.length === 0 && <p className="py-10 text-center text-[14px] text-ink-2">No videos here yet.</p>}
      {data && data.pages > 1 && (
        <div className="mt-6 flex items-center justify-between text-[13px]">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Newer</Button>
          <span>Page {data.page} of {data.pages} · {data.total} videos</span>
          <Button size="sm" variant="ghost" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Older →</Button>
        </div>
      )}
      <ExternalVideo open={linkOpen} onClose={() => setLinkOpen(false)} onCreated={(id) => { setLinkOpen(false); location.assign(`/videos/${id}`); }} />
    </>
  );
}

function ExternalVideo({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [err, setErr] = useState<string | null>(null);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setErr(null);
    try {
      const v = await api<{ id: string }>('/videos', { method: 'POST', body: JSON.stringify({ language: f.get('language'), kind: f.get('kind'), title: f.get('title'), url: f.get('url') }) });
      onCreated(v.id);
    } catch (x) {
      setErr(errorMessage(x));
    }
  }
  return (
    <Drawer open={open} title="Add a YouTube or Vimeo video" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Link" name="url" required placeholder="https://youtu.be/… or https://vimeo.com/…" />
        <Field label="Title" name="title" required minLength={3} />
        <Select label="Language" name="language" defaultValue="en">
          <option value="en">English</option>
          <option value="hi">Hindi</option>
        </Select>
        <Select label="Type" name="kind" defaultValue="STANDARD">
          <option value="STANDARD">Full-length video</option>
          <option value="SHORT">Short</option>
        </Select>
        <Notice>{err}</Notice>
        <Button type="submit">Add video</Button>
      </form>
    </Drawer>
  );
}
