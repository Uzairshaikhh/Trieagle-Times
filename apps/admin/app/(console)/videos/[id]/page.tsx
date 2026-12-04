'use client';

import { TranscriptPanel } from '@/components/TranscriptPanel';
import { SubtitlesPanel, TranslationsPanel } from '@/components/TranslationPanels';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { MediaPicker } from '@/components/MediaPicker';
import { PageHeader } from '@/components/PageHeader';
import { LangBadge, Notice, Select, TextArea } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { VideoUploader, fmtBytes, fmtDuration, type UploadProgress } from '@/lib/video-upload';
import { PROCESSING, VIDEO_STATUS } from '@/lib/videos';

interface Detail {
  id: string;
  title: string;
  description: string | null;
  language: 'en' | 'hi';
  kind: 'STANDARD' | 'SHORT';
  alsoShort: boolean;
  provider: 'UPLOAD' | 'YOUTUBE' | 'VIMEO';
  externalUrl: string | null;
  status: string;
  processing: string;
  processingError: string | null;
  processingAttempts: number;
  thumbnail: string | null;
  thumbnailMediaId: string | null;
  sources: { name: string; width: number; height: number; url: string }[];
  embedUrl: string | null;
  playable: boolean;
  durationSec: number | null;
  widthPx: number | null;
  heightPx: number | null;
  techInfo: Record<string, unknown> | null;
  categoryId: string | null;
  editionId: string | null;
  reporterId: string | null;
  location: string | null;
  tags: string[];
  copyright: string | null;
  sourceInfo: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  isListed: boolean;
  isFeatured: boolean;
  isBreaking: boolean;
  viewCount: number;
  reviewNote: string | null;
  scheduledAt: string | null;
  publishedAt: string | null;
  slug: string;
  media: { originalName: string | null; mimeType: string; sizeBytes: number } | null;
  usedIn: { id: string; headline: string; status: string }[];
  uploads: { id: string; fileName: string; sizeBytes: number; status: string; error: string | null; createdAt: string }[];
}
interface Cat { id: string; isActive: boolean; name: { en?: string; hi?: string } }
interface Reporter { id: string; displayNameEn: string; displayNameHi: string | null }
interface Pub { id: string; name: string; language: 'en' | 'hi'; editions: { id: string; name: string; isActive: boolean }[] }

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export default function VideoEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { can } = useAuth();
  const { data: v, reload, error } = useApi<Detail>(`/videos/${id}`);
  const { data: cats } = useApi<Cat[]>('/categories');
  const { data: reporters } = useApi<Reporter[]>('/reporters');
  const { data: pubs } = useApi<Pub[]>('/publications');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [thumbOpen, setThumbOpen] = useState(false);
  const [note, setNote] = useState('');
  const [when, setWhen] = useState('');
  const [replace, setReplace] = useState<UploadProgress | null>(null);
  const canPublish = can('videos.publish');
  const editable = can('videos.update') && v?.status !== 'ARCHIVED';

  const busy = v && ['UPLOADING', 'QUEUED', 'PROCESSING'].includes(v.processing);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void reload(), 3000);
    return () => clearInterval(t);
  }, [busy, reload]);

  const run = useCallback(async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      await reload();
      setMsg({ tone: 'success', text: ok });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }, [reload]);

  if (error) return <Notice>{errorMessage(error)}</Notice>;
  if (!v) return <p className="text-ink-2">Loading video…</p>;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const str = (k: string) => (f.get(k) as string | null)?.trim() ?? '';
    const body = {
      title: str('title'),
      description: str('description') || null,
      kind: str('kind'),
      alsoShort: f.get('alsoShort') === 'on',
      categoryId: str('categoryId') || null,
      editionId: str('editionId') || null,
      reporterId: str('reporterId') || null,
      location: str('location') || null,
      tags: str('tags').split(',').map((t) => t.trim()).filter(Boolean),
      copyright: str('copyright') || null,
      sourceInfo: str('sourceInfo') || null,
      seoTitle: str('seoTitle') || null,
      seoDescription: str('seoDescription') || null,
      isListed: f.get('isListed') === 'on',
      isFeatured: f.get('isFeatured') === 'on',
      isBreaking: f.get('isBreaking') === 'on',
      ...(v!.provider !== 'UPLOAD' && str('durationMin') ? { durationSec: Math.round(Number(str('durationMin')) * 60) } : {}),
    };
    await run(() => api(`/videos/${id}`, { method: 'PATCH', body: JSON.stringify(body) }), 'Saved.');
  }

  const act = (action: string, extra: Record<string, unknown> = {}, ok = 'Done.') => run(() => api(`/videos/${id}/transitions`, { method: 'POST', body: JSON.stringify({ action, ...extra }) }), ok);

  function startReplace(file: File) {
    const u = new VideoUploader(file, { videoId: id }, (p) => {
      setReplace(p);
      if (p.state === 'queued') void reload();
    });
    void u.start();
  }

  const editions = (pubs ?? []).filter((p) => p.language === v.language).flatMap((p) => p.editions.filter((e) => e.isActive).map((e) => ({ id: e.id, name: `${e.name} — ${p.name}` })));
  const portrait = (v.heightPx ?? 0) > (v.widthPx ?? 0);
  const status = VIDEO_STATUS[v.status];

  return (
    <>
      <PageHeader
        kicker={<Link href="/videos" className="hover:underline">← Videos & Shorts</Link>}
        title={v.title}
        description={`${v.kind === 'SHORT' ? 'Short' : 'Full-length video'}${v.alsoShort ? ' · also in Shorts' : ''} · ${v.provider === 'UPLOAD' ? 'uploaded file' : v.provider === 'YOUTUBE' ? 'YouTube' : 'Vimeo'}`}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={status?.tone ?? 'neutral'}>{status?.label ?? v.status}</Badge>
            {v.provider === 'UPLOAD' && <Badge tone={PROCESSING[v.processing]?.tone ?? 'neutral'}>{PROCESSING[v.processing]?.label ?? v.processing}</Badge>}
            <LangBadge lang={v.language} />
          </div>
        }
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {v.reviewNote && v.status === 'DRAFT' && <Notice tone="info">Returned by the reviewer: {v.reviewNote}</Notice>}

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* Left: player + metadata */}
        <div>
          <section aria-label="Preview" className="mb-6 bg-shade">
            {v.sources.length > 0 ? (
              <video key={v.sources[0]!.url} controls preload="metadata" poster={v.thumbnail ?? undefined} className={cx('mx-auto block bg-shade', portrait ? 'max-h-[70vh]' : 'w-full')} data-testid="video-preview">
                {v.sources.map((s) => <source key={s.name} src={s.url} type="video/mp4" />)}
              </video>
            ) : v.embedUrl ? (
              <div className="relative aspect-video"><iframe src={v.embedUrl} title={v.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="absolute inset-0 h-full w-full" /></div>
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center gap-2 text-white">
                {v.processing === 'FAILED' ? (
                  <>
                    <p className="font-semibold">Processing failed</p>
                    <p className="max-w-lg text-center text-[13px] text-white/80">{v.processingError}</p>
                    {editable && <Button size="sm" variant="secondary" onClick={() => void run(() => api(`/videos/${id}/retry-processing`, { method: 'POST' }), 'Queued again.')}>Retry processing</Button>}
                  </>
                ) : (
                  <>
                    <span className="h-8 w-8 animate-spin rounded-full border-2 border-paper/30 border-t-paper" aria-hidden />
                    <p className="text-[14px]">{PROCESSING[v.processing]?.label ?? 'Waiting'}… the preview appears when the video is ready.</p>
                  </>
                )}
              </div>
            )}
          </section>

          <form onSubmit={save} className="grid gap-4 md:grid-cols-2" key={`${v.title}-${v.status}`} lang={v.language}>
            <Field label="Title" name="title" defaultValue={v.title} required minLength={3} disabled={!editable} className="md:col-span-2" />
            <TextArea label="Description" name="description" defaultValue={v.description ?? ''} rows={4} disabled={!editable} className="md:col-span-2" />
            <Select label="Type" name="kind" defaultValue={v.kind} disabled={!editable}>
              <option value="STANDARD">Full-length video</option>
              <option value="SHORT">Short (vertical)</option>
            </Select>
            <label className="flex items-center gap-2 self-end pb-2 text-[13.5px]">
              <input type="checkbox" name="alsoShort" defaultChecked={v.alsoShort} disabled={!editable} /> Also show in TRIEAGLE SHORTS
            </label>
            <Select label="Category" name="categoryId" defaultValue={v.categoryId ?? ''} disabled={!editable}>
              <option value="">—</option>
              {cats?.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name[v.language] ?? c.name.en}</option>)}
            </Select>
            <Select label="Edition" name="editionId" defaultValue={v.editionId ?? ''} disabled={!editable}>
              <option value="">All editions</option>
              {editions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
            <Select label="Reporter / author" name="reporterId" defaultValue={v.reporterId ?? ''} disabled={!editable}>
              <option value="">—</option>
              {reporters?.map((r) => <option key={r.id} value={r.id}>{v.language === 'hi' ? (r.displayNameHi ?? r.displayNameEn) : r.displayNameEn}</option>)}
            </Select>
            <Field label="Location" name="location" defaultValue={v.location ?? ''} disabled={!editable} placeholder="e.g. Mumbai" />
            <Field label="Tags (comma separated)" name="tags" defaultValue={v.tags.join(', ')} disabled={!editable} className="md:col-span-2" />
            <Field label="Copyright" name="copyright" defaultValue={v.copyright ?? ''} disabled={!editable} placeholder="© Trieagle Times" />
            <Field label="Source" name="sourceInfo" defaultValue={v.sourceInfo ?? ''} disabled={!editable} placeholder="Own footage / courtesy of …" />
            <Field label="SEO title" name="seoTitle" defaultValue={v.seoTitle ?? ''} maxLength={80} disabled={!editable} />
            <Field label="SEO description" name="seoDescription" defaultValue={v.seoDescription ?? ''} maxLength={200} disabled={!editable} />
            {v.provider !== 'UPLOAD' && <Field label="Duration (minutes)" name="durationMin" type="number" step="0.1" min={0} defaultValue={v.durationSec ? (v.durationSec / 60).toFixed(1) : ''} disabled={!editable} />}
            <fieldset className="flex flex-wrap gap-5 text-[13.5px] md:col-span-2">
              <label className="flex items-center gap-2"><input type="checkbox" name="isListed" defaultChecked={v.isListed} disabled={!editable} /> Listed on the website (off = plays only by direct link)</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="isFeatured" defaultChecked={v.isFeatured} disabled={!editable} /> Featured</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="isBreaking" defaultChecked={v.isBreaking} disabled={!editable} /> Breaking news</label>
            </fieldset>
            {editable && <div className="md:col-span-2"><Button type="submit">Save details</Button></div>}
          </form>
        </div>

        {/* Right: workflow, thumbnail, file */}
        <aside className="space-y-6">
          <section className="border border-border bg-warm p-4" aria-label="Workflow">
            <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider">Publishing</h2>
            <p className="mb-3 text-[13px] text-ink-2">
              {v.status === 'PUBLISHED' && v.publishedAt ? `Published ${fmtDateTime(v.publishedAt)}. ` : ''}
              {v.status === 'SCHEDULED' && v.scheduledAt ? `Goes live ${fmtDateTime(v.scheduledAt)}. ` : ''}
              {!v.playable ? 'Available once processing is complete.' : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              {can('videos.update') && ['DRAFT', 'UNPUBLISHED'].includes(v.status) && <Button size="sm" disabled={!v.playable} onClick={() => void act('submit', {}, 'Sent for review.')}>Submit for review</Button>}
              {canPublish && v.status === 'PENDING_REVIEW' && <Button size="sm" onClick={() => void act('approve', { note: note || undefined }, 'Approved.')}>Approve</Button>}
              {canPublish && ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'SCHEDULED', 'UNPUBLISHED'].includes(v.status) && <Button size="sm" disabled={!v.playable} onClick={() => void act('publish', {}, 'Published.')}>Publish now</Button>}
              {canPublish && ['PUBLISHED', 'SCHEDULED'].includes(v.status) && <Button size="sm" variant="secondary" onClick={() => void act('unpublish', {}, 'Unpublished.')}>Unpublish</Button>}
              {canPublish && v.status !== 'ARCHIVED' && <Button size="sm" variant="ghost" onClick={() => void act('archive', {}, 'Archived.')}>Archive</Button>}
              {canPublish && v.status === 'ARCHIVED' && <Button size="sm" variant="secondary" onClick={() => void act('restore', {}, 'Restored to draft.')}>Restore</Button>}
            </div>
            {canPublish && v.status === 'PENDING_REVIEW' && (
              <div className="mt-4 space-y-2">
                <TextArea label="Note to the editor (required to send back)" name="note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
                <Button size="sm" variant="secondary" onClick={() => void act('reject', { note }, 'Sent back with your note.')}>Send back for changes</Button>
              </div>
            )}
            {canPublish && ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'UNPUBLISHED'].includes(v.status) && v.playable && (
              <div className="mt-4 flex items-end gap-2">
                <label className="flex flex-1 flex-col gap-1 text-[13px] font-medium">
                  Schedule for
                  <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-9 border border-border bg-paper px-2" aria-label="Schedule for" />
                </label>
                <Button size="sm" variant="secondary" disabled={!when} onClick={() => void act('schedule', { scheduledAt: new Date(when).toISOString() }, 'Scheduled.')}>Schedule</Button>
              </div>
            )}
            {!canPublish && <p className="mt-3 text-[12.5px] text-ink-2">An editor with video publishing permission approves and publishes.</p>}
            {v.status === 'PUBLISHED' && (
              <p className="mt-3 text-[13px]"><a href={`${SITE}/${v.language}/videos/${encodeURIComponent(v.slug)}`} target="_blank" rel="noreferrer" className="font-semibold text-navy hover:underline">View on the website ↗</a> · {v.viewCount} views</p>
            )}
          </section>

          <section className="border border-border p-4" aria-label="Thumbnail">
            <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider">Thumbnail</h2>
            {v.thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={v.thumbnail} alt="" className="mb-3 aspect-video w-full bg-shade object-contain" />
            ) : (
              <p className="mb-3 text-[13px] text-ink-2">{v.provider === 'UPLOAD' ? 'Made automatically from the video when processing finishes.' : 'No thumbnail yet.'}</p>
            )}
            {editable && (
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setThumbOpen(true)}>{v.thumbnailMediaId ? 'Change image' : 'Use my own image'}</Button>
                {v.thumbnailMediaId && <Button size="sm" variant="ghost" onClick={() => void run(() => api(`/videos/${id}`, { method: 'PATCH', body: JSON.stringify({ thumbnailMediaId: null }) }), 'Using the automatic thumbnail.')}>Use automatic</Button>}
              </div>
            )}
            <MediaPicker open={thumbOpen} onClose={() => setThumbOpen(false)} onPick={(m) => { setThumbOpen(false); void run(() => api(`/videos/${id}`, { method: 'PATCH', body: JSON.stringify({ thumbnailMediaId: m.id }) }), 'Thumbnail updated.'); }} />
          </section>

          {v.provider === 'UPLOAD' && (
            <section className="border border-border p-4 text-[13px]" aria-label="Video file">
              <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider">Video file</h2>
              {v.media && <p className="mb-1"><span className="font-medium">{v.media.originalName}</span> · {fmtBytes(v.media.sizeBytes)} (original kept privately)</p>}
              {v.widthPx && <p className="text-ink-2">{v.widthPx} × {v.heightPx} · {fmtDuration(v.durationSec)}{v.techInfo ? ` · ${String(v.techInfo['videoCodec'] ?? '')}${v.techInfo['fps'] ? ` ${v.techInfo['fps']} fps` : ''}${v.techInfo['hasAudio'] === false ? ' · no sound' : ''}` : ''}</p>}
              {v.sources.length > 0 && <p className="text-ink-2">Web versions: {v.sources.map((s) => s.name).join(', ')}</p>}
              {editable && (
                <div className="mt-3">
                  <label className={cx('inline-flex h-8 cursor-pointer items-center border border-navy px-3 font-semibold text-navy hover:bg-warm', replace && ['uploading', 'preparing', 'finishing'].includes(replace.state) && 'pointer-events-none opacity-50')}>
                    Replace file…
                    <input type="file" accept="video/*,.mp4,.mov,.m4v,.webm,.mkv" className="sr-only" onChange={(e) => e.target.files?.[0] && startReplace(e.target.files[0])} />
                  </label>
                  {replace && (
                    <p className="mt-2 text-ink-2">
                      {replace.state === 'queued' ? 'New file uploaded — it replaces the current one when processing finishes.' : `${replace.state} · ${Math.round((replace.sentBytes / replace.sizeBytes) * 100)}%`}
                      {replace.error ? ` — ${replace.error}` : ''}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}
          <section className="border border-border p-4" aria-label="Subtitles">
            <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider">Subtitles</h2>
            <SubtitlesPanel videoId={id} language={v.language} uploaded={v.provider === 'UPLOAD'} />
          </section>
          <section className="border border-border p-4" aria-label="Translations">
            <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider">Title & description translations</h2>
            <TranslationsPanel type="VIDEO" id={id} sourceLang={v.language} />
          </section>
          <section className="border border-border p-4" aria-label="Transcript">
            <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider">Transcript</h2>
            <TranscriptPanel kind="videos" id={id} language={v.language} uploaded={v.provider === 'UPLOAD'} />
          </section>
          {v.provider !== 'UPLOAD' && v.externalUrl && (
            <p className="text-[13px]">Source: <a href={v.externalUrl} target="_blank" rel="noreferrer" className="text-navy hover:underline">{v.externalUrl}</a></p>
          )}

          <section className="border border-border p-4 text-[13px]" aria-label="Used in">
            <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wider">Used in articles</h2>
            {v.usedIn.length ? (
              <ul className="space-y-1">{v.usedIn.map((a) => <li key={a.id}><Link href={`/articles/${a.id}`} className="text-navy hover:underline">{a.headline}</Link> <span className="text-ink-2">({a.status.toLowerCase().replace('_', ' ')})</span></li>)}</ul>
            ) : (
              <p className="text-ink-2">Not embedded in any article.</p>
            )}
          </section>

          {can('videos.delete') && (
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                if (!window.confirm(`Delete “${v.title}” permanently? The file and all its versions are removed.`)) return;
                void api(`/videos/${id}`, { method: 'DELETE' }).then(() => router.push('/videos'), (e) => setMsg({ tone: 'error', text: errorMessage(e) }));
              }}
            >
              Delete video
            </Button>
          )}
        </aside>
      </div>
    </>
  );
}
