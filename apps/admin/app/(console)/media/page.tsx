'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Pagination, Select } from '@/components/Kit';
import { uploadMedia, type MediaItem } from '@/components/MediaPicker';
import { api, getAccessToken } from '@/lib/api-client';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
const STAGE: Record<string, string> = { UPLOADED: 'Uploaded — waiting', ANALYSING: 'Analysing', EDITING: 'Editing', RESIZING: 'Resizing', OPTIMISING: 'Optimising', COMPLETED: 'Ready', FAILED: 'Processing failed' };
const busyStage = (s?: string) => Boolean(s && !['COMPLETED', 'FAILED'].includes(s));
const ASSET: Record<string, string> = { PHOTO: 'Photo', GRAPHIC: 'Graphic', INFOGRAPHIC: 'Infographic', LOGO: 'Logo', THUMBNAIL: 'Thumbnail', DOCUMENT: 'Document', AUDIO: 'Audio' };
interface Folder { id: string; name: string; parentId: string | null; count: number }
interface Usage {
  total: number;
  articles: { id: string; headline: string; status: string; how: string }[];
  galleries: { id: string; title: string; status: string }[];
  videos: { id: string; title: string; status: string }[];
  newspaperPages: { issueId: string; page: number; edition: string; date: string; status: string }[];
  adCreatives: number;
  reporters: { id: string; displayNameEn: string }[];
  brandAssets: number;
}
interface Cat { id: string; slug: string; name: { en?: string; hi?: string } }
interface Reporter { id: string; displayNameEn: string }
interface Pub { name: string; editions: { id: string; name: string }[] }

function MediaLibrary() {
  const { can, me } = useAuth();
  const focus = useSearchParams().get('focus');
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(false);
  const [folder, setFolder] = useState<string>(''); // '' all · 'none' · id
  const [f, setF] = useState({ kind: '', assetType: '', language: '', tag: '', reporterId: '', editionId: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ page: String(page), pageSize: '36', ...(q ? { q } : {}), ...(mine ? { mine: 'true' } : {}), ...(folder ? { folder } : {}), ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
  const { data, reload } = useApi<{ items: MediaItem[]; total: number; page: number; pageSize: number }>(`/media?${qs}`);
  const { data: folders, reload: reloadFolders } = useApi<Folder[]>('/media/folders');
  const { data: cats } = useApi<Cat[]>('/categories');
  const { data: reporters } = useApi<Reporter[]>('/reporters');
  const { data: pubs } = useApi<Pub[]>('/publications');
  const [sel, setSel] = useState<MediaItem | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const editions = (pubs ?? []).flatMap((p) => p.editions.map((e) => ({ id: e.id, name: `${e.name} — ${p.name}` })));

  useEffect(() => {
    if (focus) void api<MediaItem>(`/media/${focus}`).then(setSel).catch(() => undefined);
  }, [focus]);
  const processing = Boolean(data?.items.some((m) => m.kind === 'IMAGE' && busyStage(m.processingStatus))) || (sel ? busyStage(sel.processingStatus) : false);
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => {
      void reload();
      if (sel && busyStage(sel.processingStatus)) void api<MediaItem>(`/media/${sel.id}`).then(setSel).catch(() => undefined);
    }, 2500);
    return () => clearInterval(t);
  }, [processing, reload, sel]);
  useEffect(() => {
    setUsage(null);
    if (sel) void api<Usage>(`/media/${sel.id}/usage`).then(setUsage).catch(() => undefined);
  }, [sel]);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const results: string[] = [];
    for (const [i, file] of [...files].entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}: ${file.name}`);
      try {
        const r = await uploadMedia(file, folder && folder !== 'none' ? { folderId: folder } : {});
        results.push(r.deduplicated ? `${file.name}: already in the library` : `${file.name}: uploaded`);
      } catch (e) {
        results.push(`${file.name}: ${errorMessage(e)}`);
      }
    }
    setBusy(null);
    setMsg({ tone: results.some((r) => !r.endsWith('uploaded') && !r.endsWith('library')) ? 'error' : 'success', text: results.join(' · ') });
    await Promise.all([reload(), reloadFolders()]);
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!sel) return;
    const fd = new FormData(e.currentTarget);
    const v = (k: string) => (fd.get(k) as string | null)?.trim() || null;
    try {
      const updated = await api<MediaItem>(`/media/${sel.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...Object.fromEntries(['altTextEn', 'altTextHi', 'captionEn', 'captionHi', 'credit', 'sourceAttribution'].map((k) => [k, fd.get(k)])),
          folderId: v('folderId'),
          assetType: v('assetType'),
          language: v('language'),
          categoryId: v('categoryId'),
          reporterId: v('reporterId'),
          editionId: v('editionId'),
          tags: (v('tags') ?? '').split(',').map((t) => t.trim()).filter(Boolean),
        }),
      });
      setSel(updated);
      setMsg({ tone: 'success', text: 'Details saved.' });
      await Promise.all([reload(), reloadFolders()]);
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  async function download(m: MediaItem) {
    // Authenticated download of the untouched master file (may include EXIF/GPS — handle with care).
    const res = await fetch(`/api/v1/media/${m.id}/original`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
    if (!res.ok) return setMsg({ tone: 'error', text: 'Download failed' });
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: m.originalName ?? m.id });
    a.click();
    URL.revokeObjectURL(url);
  }
  async function replace(m: MediaItem, file: File | undefined) {
    if (!file) return;
    if (!window.confirm(`Replace “${m.originalName}” with “${file.name}”? Every article, gallery, page and video using it will show the new file.`)) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      setBusy('Replacing…');
      const updated = await api<MediaItem>(`/media/${m.id}/replace`, { method: 'POST', body: fd });
      setSel(updated);
      setMsg({ tone: 'success', text: 'File replaced everywhere it is used.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }
  async function remove(m: MediaItem) {
    if (usage && usage.total > 0) return setMsg({ tone: 'error', text: `This file is used in ${usage.total} place(s) (listed below). Remove it from them first.` });
    if (!window.confirm('Delete this file permanently?')) return;
    try {
      await api(`/media/${m.id}`, { method: 'DELETE' });
      setSel(null);
      await Promise.all([reload(), reloadFolders()]);
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  async function moveSelected(target: string) {
    if (!picked.size) return;
    try {
      const r = await api<{ moved: number }>('/media/move', { method: 'POST', body: JSON.stringify({ ids: [...picked], folderId: target === 'none' ? null : target }) });
      setPicked(new Set());
      setMsg({ tone: 'success', text: `${r.moved} file(s) moved.` });
      await Promise.all([reload(), reloadFolders()]);
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  async function newFolder() {
    const name = window.prompt('Folder name');
    if (!name?.trim()) return;
    try {
      await api('/media/folders', { method: 'POST', body: JSON.stringify({ name: name.trim(), parentId: folder && folder !== 'none' ? folder : null }) });
      await reloadFolders();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  async function renameFolder(fo: Folder) {
    const name = window.prompt('New name', fo.name);
    if (!name?.trim() || name.trim() === fo.name) return;
    await api(`/media/folders/${fo.id}`, { method: 'PATCH', body: JSON.stringify({ name: name.trim() }) }).catch((e) => setMsg({ tone: 'error', text: errorMessage(e) }));
    await reloadFolders();
  }
  async function deleteFolder(fo: Folder) {
    if (!window.confirm(`Delete the folder “${fo.name}”? Its files are kept and move to “No folder”.`)) return;
    await api(`/media/folders/${fo.id}`, { method: 'DELETE' }).catch((e) => setMsg({ tone: 'error', text: errorMessage(e) }));
    setFolder('');
    await Promise.all([reload(), reloadFolders()]);
  }
  const canEdit = (m: MediaItem) => can('media.update') || m.uploadedById === me?.id;
  const tree = (parent: string | null, depth: number): React.ReactNode =>
    (folders ?? [])
      .filter((x) => x.parentId === parent)
      .map((fo) => (
        <li key={fo.id}>
          <button onClick={() => { setFolder(fo.id); setPage(1); }} className={cx('flex w-full items-center justify-between rounded-sm py-1.5 pr-2 text-left text-[13.5px] hover:bg-warm', folder === fo.id && 'bg-navy-solid text-white hover:bg-navy-solid')} style={{ paddingLeft: 10 + depth * 14 }}>
            <span className="truncate">📁 {fo.name}</span>
            <span className="text-[11.5px] opacity-70">{fo.count}</span>
          </button>
          <ul>{tree(fo.id, depth + 1)}</ul>
        </li>
      ));
  const current = folders?.find((x) => x.id === folder);
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setPage(1); };

  return (
    <>
      <PageHeader
        kicker="Editorial"
        title="Media library"
        description="One library for photos, graphics, infographics, logos, documents and audio. Originals are stored privately at full quality for print; the website only receives resized copies with camera metadata (including GPS) removed. Videos live in Videos & Shorts."
        actions={
          can('media.upload') && (
            <label className={cx('inline-flex h-10 cursor-pointer items-center rounded-sm border border-navy bg-navy-solid px-4 text-sm font-medium text-white', busy && 'pointer-events-none opacity-60')}>
              Upload{current ? ` to “${current.name}”` : ''}
              <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/tiff,image/gif,application/pdf,audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,.mp3,.m4a,.wav,.ogg,.aac" className="sr-only" disabled={Boolean(busy)} onChange={(e) => void onFiles(e.target.files)} data-testid="media-upload" />
            </label>
          )
        }
      />
      {busy && <Notice tone="info">{busy}</Notice>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Folders */}
        <aside aria-label="Folders" className="space-y-1">
          <button onClick={() => { setFolder(''); setPage(1); }} className={cx('block w-full rounded-sm px-2.5 py-1.5 text-left text-[13.5px] font-medium hover:bg-warm', folder === '' && 'bg-navy-solid text-white hover:bg-navy-solid')}>All files</button>
          <button onClick={() => { setFolder('none'); setPage(1); }} className={cx('block w-full rounded-sm px-2.5 py-1.5 text-left text-[13.5px] hover:bg-warm', folder === 'none' && 'bg-navy-solid text-white hover:bg-navy-solid')}>No folder</button>
          <ul data-testid="folder-tree">{tree(null, 0)}</ul>
          {can('media.upload') && <button onClick={() => void newFolder()} className="mt-2 text-[13px] font-semibold text-navy hover:underline">+ New folder{current ? ' inside' : ''}</button>}
          {current && can('media.update') && (
            <p className="flex gap-3 pt-1 text-[12.5px]">
              <button onClick={() => void renameFolder(current)} className="text-navy hover:underline">Rename</button>
              {can('media.delete') && <button onClick={() => void deleteFolder(current)} className="text-danger hover:underline">Delete folder</button>}
            </p>
          )}
          <Link href="/videos" className="mt-4 block border-t border-border pt-3 text-[13.5px] font-semibold text-navy hover:underline">▶ Videos & Shorts →</Link>
        </aside>

        <div>
          {/* Filters */}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
            <Field label="Search" name="mq" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="File name, caption, credit" />
            <Select label="File type" value={f.kind} onChange={(e) => set('kind', e.target.value)}>
              <option value="">All</option>
              <option value="IMAGE">Images</option>
              <option value="PDF">Documents (PDF)</option>
              <option value="AUDIO">Audio</option>
            </Select>
            <Select label="Asset" value={f.assetType} onChange={(e) => set('assetType', e.target.value)}>
              <option value="">All</option>
              {Object.entries(ASSET).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Select label="Language" value={f.language} onChange={(e) => set('language', e.target.value)}>
              <option value="">All</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </Select>
            <Field label="Tag" name="mtag" value={f.tag} onChange={(e) => set('tag', e.target.value)} placeholder="e.g. monsoon" />
            <Select label="Reporter" value={f.reporterId} onChange={(e) => set('reporterId', e.target.value)}>
              <option value="">Anyone</option>
              {reporters?.map((r) => <option key={r.id} value={r.id}>{r.displayNameEn}</option>)}
            </Select>
            <Select label="Edition" value={f.editionId} onChange={(e) => set('editionId', e.target.value)}>
              <option value="">All</option>
              {editions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
            <Field label="Uploaded from" name="mfrom" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} />
            <Field label="Uploaded to" name="mto" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} />
            <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); setPage(1); }} /> Only my uploads</label>
          </div>

          {picked.size > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-3 border border-navy bg-info-tint px-3 py-2 text-[13px]" data-testid="bulk-bar">
              <strong>{picked.size} selected</strong>
              <select aria-label="Move to folder" defaultValue="" onChange={(e) => e.target.value && void moveSelected(e.target.value)} className="h-8 border border-border bg-paper px-2">
                <option value="">Move to folder…</option>
                <option value="none">No folder</option>
                {folders?.map((fo) => <option key={fo.id} value={fo.id}>{fo.name}</option>)}
              </select>
              <button onClick={() => setPicked(new Set())} className="text-ink-2 hover:underline">Clear selection</button>
            </div>
          )}

          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
            {data?.items.map((m) => (
              <li key={m.id} className="relative">
                <input type="checkbox" aria-label={`Select ${m.originalName}`} checked={picked.has(m.id)} onChange={(e) => setPicked((s) => { const n = new Set(s); e.target.checked ? n.add(m.id) : n.delete(m.id); return n; })} className="absolute left-2 top-2 z-10 h-4 w-4" />
                <button onClick={() => setSel(m)} className="group block w-full text-left">
                  <span className="flex aspect-[4/3] items-center justify-center overflow-hidden border border-border bg-paper">
                    {m.urls.thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.urls.thumb} alt={m.altTextEn ?? ''} className="h-full w-full object-cover group-hover:opacity-85" />
                    ) : (
                      <span className="text-[28px]" aria-hidden>{m.kind === 'AUDIO' ? '🎧' : '📄'}</span>
                    )}
                  </span>
                  <span className="mt-1.5 block truncate text-[12.5px]">{m.captionEn ?? m.originalName}</span>
                  <span className="flex flex-wrap items-center gap-1 text-[11px] text-ink-2">
                    {m.assetType ? ASSET[m.assetType] : m.kind.toLowerCase()} · {m.widthPx ? `${m.widthPx}×${m.heightPx}` : mb(m.sizeBytes)}
                    {m.kind === 'IMAGE' && !m.altTextEn && !m.altTextHi && <Badge tone="warning">No alt</Badge>}
                    {m.kind === 'IMAGE' && busyStage(m.processingStatus) && <Badge tone="navy">{STAGE[m.processingStatus!]}…</Badge>}
                    {m.processingStatus === 'FAILED' && <Badge tone="red">Processing failed</Badge>}
                    {m.processingStatus === 'COMPLETED' && (m.processing?.edits?.[0] ?? '') !== 'no corrections needed' && m.processing?.edits && <Badge tone="success">Auto-edited</Badge>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {data && data.items.length === 0 && <p className="py-10 text-center text-[13px] text-ink-2">No files here.</p>}
          {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
        </div>
      </div>

      <Drawer open={Boolean(sel)} title="File details" onClose={() => setSel(null)} width={600}>
        {sel && (
          <form key={sel.id} onSubmit={save} className="space-y-4">
            {sel.urls.web && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={sel.urls.web} alt={sel.altTextEn ?? ''} className="w-full border border-border" />
            )}
            {sel.urls.audio && <audio controls src={sel.urls.audio} className="w-full" data-testid="media-audio" />}
            {sel.kind === 'IMAGE' && <AutoPanel m={sel} onChange={(m) => { setSel(m); void reload(); }} canEdit={can('media.update')} />}
            <dl className="grid grid-cols-[120px_1fr] gap-y-1 text-[12.5px]">
              <dt className="text-ink-2">File</dt>
              <dd className="truncate">{sel.originalName}</dd>
              <dt className="text-ink-2">Type</dt>
              <dd>{sel.mimeType} · {mb(sel.sizeBytes)}</dd>
              {sel.widthPx && (
                <>
                  <dt className="text-ink-2">Pixels</dt>
                  <dd>{sel.widthPx} × {sel.heightPx}</dd>
                  <dt className="text-ink-2">Print quality</dt>
                  <dd>{sel.printPpi!.fullWidth >= 300 ? 'Excellent at full page width' : sel.printPpi!.fullWidth >= 200 ? 'Good at full page width' : sel.printPpi!.oneColumn >= 200 ? 'Good up to one column' : 'Low — use on the website only'}</dd>
                </>
              )}
              <dt className="text-ink-2">Uploaded</dt>
              <dd>{fmtDateTime(sel.createdAt)}</dd>
            </dl>

            <section aria-label="Where it is used" className="border border-border bg-warm p-3 text-[12.5px]" data-testid="media-usage">
              <h3 className="mb-1 text-[11.5px] font-semibold uppercase tracking-wider">Where it is used</h3>
              {!usage ? (
                <p className="text-ink-2">Checking…</p>
              ) : usage.total === 0 ? (
                <p className="text-ink-2">Not used anywhere — safe to delete.</p>
              ) : (
                <ul className="space-y-0.5">
                  {usage.articles.map((a) => <li key={`a${a.id}`}>Article: <Link className="text-navy hover:underline" href={`/articles/${a.id}`}>{a.headline}</Link> ({a.how}, {a.status.toLowerCase()})</li>)}
                  {usage.galleries.map((g) => <li key={`g${g.id}`}>Gallery: {g.title} ({g.status.toLowerCase()})</li>)}
                  {usage.videos.map((v) => <li key={`v${v.id}`}>Video thumbnail: <Link className="text-navy hover:underline" href={`/videos/${v.id}`}>{v.title}</Link></li>)}
                  {usage.newspaperPages.map((p, i) => <li key={`p${i}`}>Newspaper: {p.edition}, {new Date(p.date).toLocaleDateString('en-IN', { timeZone: 'UTC' })}, page {p.page} ({p.status.toLowerCase().replace('_', ' ')})</li>)}
                  {usage.reporters.map((r) => <li key={`r${r.id}`}>Reporter photo: {r.displayNameEn}</li>)}
                  {usage.adCreatives > 0 && <li>Advertisement creative ({usage.adCreatives})</li>}
                  {usage.brandAssets > 0 && <li>Brand asset ({usage.brandAssets})</li>}
                </ul>
              )}
            </section>

            <fieldset disabled={!canEdit(sel)} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Select label="Folder" name="folderId" defaultValue={sel.folderId ?? ''}>
                  <option value="">No folder</option>
                  {folders?.map((fo) => <option key={fo.id} value={fo.id}>{fo.name}</option>)}
                </Select>
                <Select label="Asset type" name="assetType" defaultValue={sel.assetType ?? ''}>
                  <option value="">—</option>
                  {Object.entries(ASSET).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
                <Select label="Language" name="language" defaultValue={sel.language ?? ''}>
                  <option value="">Any</option>
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                </Select>
                <Select label="Category" name="categoryId" defaultValue={sel.categoryId ?? ''}>
                  <option value="">—</option>
                  {cats?.map((c) => <option key={c.id} value={c.id}>{c.name.en ?? c.slug}</option>)}
                </Select>
                <Select label="Reporter / photographer" name="reporterId" defaultValue={sel.reporterId ?? ''}>
                  <option value="">—</option>
                  {reporters?.map((r) => <option key={r.id} value={r.id}>{r.displayNameEn}</option>)}
                </Select>
                <Select label="Edition" name="editionId" defaultValue={sel.editionId ?? ''}>
                  <option value="">—</option>
                  {editions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </Select>
              </div>
              <Field label="Tags (comma separated)" name="tags" defaultValue={(sel.tags ?? []).join(', ')} />
              {sel.kind === 'IMAGE' && <Field label="Alt text (English)" name="altTextEn" defaultValue={sel.altTextEn ?? ''} hint="Describe what the image shows for readers using screen readers." />}
              {sel.kind === 'IMAGE' && <div lang="hi"><Field label="Alt text (Hindi)" name="altTextHi" defaultValue={sel.altTextHi ?? ''} /></div>}
              <Field label="Caption (English)" name="captionEn" defaultValue={sel.captionEn ?? ''} />
              <div lang="hi"><Field label="Caption (Hindi)" name="captionHi" defaultValue={sel.captionHi ?? ''} /></div>
              <Field label="Credit" name="credit" defaultValue={sel.credit ?? ''} placeholder="Photographer / agency" />
              <Field label="Copyright, source & rights" name="sourceAttribution" defaultValue={sel.sourceAttribution ?? ''} placeholder="Licence, agency reference, permission" />
              <div className="flex flex-wrap gap-2">
                <Button type="submit">Save details</Button>
                <Button type="button" variant="secondary" onClick={() => void download(sel)}>Download original</Button>
                {can('media.update') && (
                  <label className="inline-flex h-10 cursor-pointer items-center rounded-sm border border-navy px-4 text-sm font-medium text-navy hover:bg-warm">
                    Replace file…
                    <input type="file" className="sr-only" data-testid="media-replace" onChange={(e) => void replace(sel, e.target.files?.[0])} />
                  </label>
                )}
                {can('media.delete') && (
                  <Button type="button" variant="danger" disabled={Boolean(usage?.total)} title={usage?.total ? 'In use — see “Where it is used”' : ''} onClick={() => void remove(sel)}>Delete</Button>
                )}
              </div>
            </fieldset>
          </form>
        )}
      </Drawer>
    </>
  );
}

export default function MediaPage() {
  return (
    <Suspense>
      <MediaLibrary />
    </Suspense>
  );
}

/** What the automatic pipeline did: live status, analysis, corrections, versions and destinations. */
function AutoPanel({ m, onChange, canEdit }: { m: MediaItem; onChange: (m: MediaItem) => void; canEdit: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  const p = m.processing;
  const status = m.processingStatus ?? 'COMPLETED';
  const act = async (path: string, body?: unknown) => {
    setErr(null);
    try {
      onChange(await api<MediaItem>(`/media/${m.id}/${path}`, { method: 'POST', body: body ? JSON.stringify(body) : undefined }));
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  const steps = ['UPLOADED', 'ANALYSING', 'EDITING', 'RESIZING', 'OPTIMISING', 'COMPLETED'];
  const at = steps.indexOf(status);
  return (
    <section aria-label="Automatic editing" className="border border-border p-3 text-[12.5px]" data-testid="auto-panel" data-status={status}>
      <h3 className="mb-2 text-[11.5px] font-semibold uppercase tracking-wider">Automatic editing</h3>
      <ol className="mb-3 flex flex-wrap gap-1">
        {steps.map((s, i) => (
          <li key={s} className={cx('rounded-full px-2 py-0.5 text-[11px]', status === 'FAILED' ? 'bg-neutral-50 text-ink-2' : i < at || status === 'COMPLETED' ? 'bg-success/15 text-success' : i === at ? 'bg-navy-solid text-white' : 'bg-neutral-50 text-ink-2')}>
            {STAGE[s]}
          </li>
        ))}
      </ol>
      {status === 'FAILED' && <p className="mb-2 text-danger">Processing failed{p?.error ? `: ${p.error}` : ''}. The original is safe and still usable.</p>}
      {status === 'COMPLETED' && p?.analysis && (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2">
            <figure>
              <figcaption className="mb-1 font-semibold">Original</figcaption>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {m.versions?.original.web && <img src={m.versions.original.web} alt="" className="w-full border border-border" />}
            </figure>
            <figure>
              <figcaption className="mb-1 font-semibold">Processed (recommended)</figcaption>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {m.versions?.auto.web && <img src={m.versions.auto.web} alt="" className="w-full border border-border" data-testid="auto-processed" />}
            </figure>
          </div>
          <p><strong>Found:</strong> {p.analysis.width}×{p.analysis.height} {p.analysis.orientation}; {p.analysis.verdicts.length ? p.analysis.verdicts.join(', ') : 'no problems'}.</p>
          <p className="mt-1"><strong>Done:</strong> {(p.edits ?? []).join(', ')}{p.upscaled ? ', enlarged for the web (interpolation — no new detail)' : ''}.</p>
          {p.printMm && <p className="mt-1"><strong>Print:</strong> up to {p.printMm.at300} mm wide at 300 ppi · {p.printMm.at200} mm at 200 ppi.</p>}
          {(p.warnings ?? []).length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-5 text-warning" data-testid="auto-warnings">{p.warnings!.map((w) => <li key={w}>{w}</li>)}</ul>}
          <details className="mt-2">
            <summary className="cursor-pointer font-semibold text-navy">Versions for each place ({p.destinations?.length ?? 0})</summary>
            <ul className="mt-2 grid grid-cols-3 gap-2">
              {p.destinations?.map((d) => (
                <li key={d.name}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {m.versions?.auto[d.name] && <img src={m.versions.auto[d.name]} alt="" className="w-full border border-border bg-shade object-contain" style={{ aspectRatio: `${d.width}/${d.height}` }} />}
                  <span className="block font-medium">{d.label}</span>
                  <span className={cx('block text-[11px]', d.ok ? 'text-ink-2' : 'text-warning')}>{d.width}×{d.height}{d.note ? ` · ${d.note}` : ''}</span>
                </li>
              ))}
            </ul>
          </details>
          <p className="mt-3 text-[11.5px] text-ink-2">Only technical corrections: nothing is added, removed or generated. The original is kept unchanged.</p>
        </>
      )}
      {canEdit && (
        <div className="mt-3 flex flex-wrap gap-2">
          {status === 'COMPLETED' && (m.activeVersion === 'original' ? (
            <Button type="button" size="sm" onClick={() => void act('version', { version: 'auto' })}>Use processed version</Button>
          ) : (
            <Button type="button" size="sm" variant="secondary" onClick={() => void act('version', { version: 'original' })} data-testid="use-original">Restore original</Button>
          ))}
          {['COMPLETED', 'FAILED'].includes(status) && <Button type="button" size="sm" variant="ghost" onClick={() => void act('reprocess')}>Process again</Button>}
        </div>
      )}
      {m.activeVersion === 'original' && <p className="mt-2 font-semibold">The website is using the original version.</p>}
      {err && <p className="mt-2 text-danger">{err}</p>}
    </section>
  );
}
