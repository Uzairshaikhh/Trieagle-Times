'use client';

import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice } from '@/components/Kit';
import { ReconstructionEditor, type ReconPage } from '@/components/ReconstructionEditor';
import { api, BASE as API_BASE, getAccessToken } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';
import { CATEGORY_LABEL, DESIGN_STATUS } from '@/lib/templates';

interface Detail {
  id: string;
  name: string;
  category: string;
  language: 'en' | 'hi';
  status: string;
  version: number;
  sourceKind: string;
  pageCount: number;
  widthMm: number;
  heightMm: number;
  notes: string | null;
  editable: boolean;
  uploadedBy: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  target: { mode: string; trimWidthMm: number; trimHeightMm: number } | null;
  analysis: { findings: { level: string; code: string; message: string; page?: number }[] } | null;
  regions: { pages: ReconPage[] } | null;
  template: { id: string; familyKey: string; name: string; status: string } | null;
  original: { name: string; sizeBytes: number; mimeType: string } | null;
  versions: { id: string; version: number; status: string; createdAt: string }[];
  pages: { pageNumber: number; widthMm: number; heightMm: number; preview: string | null; thumb: string | null }[];
}

export default function DesignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useAuth();
  const { data, error, reload } = useApi<Detail>(`/design-uploads/${id}`);
  const [pages, setPages] = useState<ReconPage[]>([]);
  const [cur, setCur] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [target, setTarget] = useState<'house' | 'source' | 'custom'>('house');
  const [size, setSize] = useState({ w: 254, h: 381 });

  useEffect(() => {
    if (!data) return;
    setPages(data.regions?.pages ?? data.pages.map((p) => ({ pageNumber: p.pageNumber, regions: [] })));
    setTarget((data.target?.mode as 'house' | 'source' | 'custom') ?? 'house');
    if (data.target) setSize({ w: data.target.trimWidthMm, h: data.target.trimHeightMm });
    setDirty(false);
  }, [data]);

  if (error) return <Notice>{error}</Notice>;
  if (!data) return null;
  const editable = data.editable && can('templates.update');
  const page = pages.find((p) => p.pageNumber === cur) ?? { pageNumber: cur, regions: [] };
  const pv = data.pages.find((p) => p.pageNumber === cur);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      setMsg({ tone: 'success', text: ok });
      await reload();
      return r;
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(
      () =>
        api(`/design-uploads/${id}/reconstruction`, {
          method: 'PUT',
          body: JSON.stringify({ pages, target: target === 'house' ? { mode: 'house', trimWidthMm: 254, trimHeightMm: 381 } : target === 'source' ? { mode: 'source', trimWidthMm: data.widthMm, trimHeightMm: data.heightMm } : { mode: 'custom', trimWidthMm: size.w, trimHeightMm: size.h } }),
        }),
      'Reconstruction saved',
    );
  const upload = async (file: File, path: string, ok: string) => {
    const fd = new FormData();
    fd.append('file', file);
    await run(() => api(path, { method: 'POST', body: fd }), ok);
  };

  return (
    <>
      <PageHeader
        kicker={`Design library · ${CATEGORY_LABEL[data.category] ?? data.category} · v${data.version}`}
        title={data.name}
        description={`${data.sourceKind} · ${data.pageCount} page${data.pageCount === 1 ? '' : 's'} · ${data.widthMm} × ${data.heightMm} mm · uploaded by ${data.uploadedBy ?? '—'} on ${new Date(data.createdAt).toLocaleDateString('en-IN')}`}
        actions={
          <a href={`${API_BASE}/design-uploads/${id}/original`} className="text-[14px] font-semibold text-brand-red-fg hover:underline" onClick={async (e) => {
            e.preventDefault();
            const r = await fetch(`${API_BASE}/design-uploads/${id}/original`, { headers: { authorization: `Bearer ${getAccessToken() ?? ''}` }, credentials: 'include' });
            if (!r.ok) return setMsg({ tone: 'error', text: 'Could not download the original' });
            const url = URL.createObjectURL(await r.blob());
            Object.assign(document.createElement('a'), { href: url, download: data.original?.name ?? 'design' }).click();
            URL.revokeObjectURL(url);
          }}>
            Download the original
          </a>
        }
      />
      <ol className="mb-5 grid gap-2 text-[13px] md:grid-cols-3" aria-label="How this works">
        <li className="border border-border p-3"><strong>1. Original artwork</strong> — your file, kept unchanged and private. It is shown underneath as a reference layer and never printed.</li>
        <li className="border border-border p-3"><strong>2. Reconstructed layout</strong> — the coloured regions. Only these become editable text and photo frames in the template.</li>
        <li className="border border-border p-3"><strong>3. Final newspaper</strong> — issues built from the approved template: printed PDF and e-paper.</li>
      </ol>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-[13.5px]">
        <span className="border border-border px-2 py-0.5 font-semibold">{DESIGN_STATUS[data.status] ?? data.status}</span>
        {data.template && (
          <span>
            Template: <Link className="underline" href={`/templates/${data.template.id}`}>{data.template.familyKey} — {data.template.name}</Link>
          </span>
        )}
        {data.reviewNote && <span className="text-ink-2">Super Admin: “{data.reviewNote}”{data.reviewedBy ? ` (${data.reviewedBy})` : ''}</span>}
        {data.versions.length > 1 && (
          <span>
            Versions:{' '}
            {data.versions.map((v) => (
              <Link key={v.id} href={`/design-library/${v.id}`} className={cx('mr-2 underline', v.id === id && 'font-bold no-underline')}>
                v{v.version}
              </Link>
            ))}
          </span>
        )}
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {(data.analysis?.findings ?? []).length > 0 && (
        <ul className="mb-4 space-y-1 border-l-4 border-gold bg-warning-tint p-3 text-[13px]">
          {data.analysis!.findings.map((f, i) => (
            <li key={i}>{f.message}</li>
          ))}
        </ul>
      )}
      <div className="mb-4 flex flex-wrap gap-3" role="tablist" aria-label="Pages">
        {data.pages.map((p) => (
          <button key={p.pageNumber} role="tab" aria-selected={cur === p.pageNumber} onClick={() => setCur(p.pageNumber)} className={cx('border-2 p-1 text-[12px]', cur === p.pageNumber ? 'border-navy' : 'border-transparent')}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.thumb && <img src={p.thumb} alt="" className="w-20 border border-border" />}
            <span className="block">Page {p.pageNumber}{pages.find((x) => x.pageNumber === p.pageNumber)?.language === 'hi' ? ' · हि' : ''}</span>
          </button>
        ))}
        {editable && (
          <label className="flex cursor-pointer flex-col items-center justify-center border border-dashed border-border px-3 text-[12px]">
            + Add pages
            <input type="file" className="sr-only" accept="application/pdf,image/png,image/jpeg,image/svg+xml" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], `/design-uploads/${id}/pages`, 'Pages added')} />
          </label>
        )}
      </div>
      <ReconstructionEditor
        page={page}
        preview={pv?.preview ?? null}
        widthMm={pv?.widthMm ?? data.widthMm}
        heightMm={pv?.heightMm ?? data.heightMm}
        editable={editable}
        onChange={(p) => {
          setPages((all) => (all.some((x) => x.pageNumber === p.pageNumber) ? all.map((x) => (x.pageNumber === p.pageNumber ? p : x)) : [...all, p]));
          setDirty(true);
        }}
      />
      {editable && (
        <section className="mt-6 flex flex-wrap items-end gap-3 border-t border-border pt-4 text-[13px]">
          <label className="flex flex-col">
            Template page size
            <select value={target} onChange={(e) => { setTarget(e.target.value as never); setDirty(true); }} className="h-9 border border-border px-2" aria-label="Template page size">
              <option value="house">House trim 10 × 15 in (254 × 381 mm)</option>
              <option value="source">Original size {data.widthMm} × {data.heightMm} mm</option>
              <option value="custom">Printer-specific size…</option>
            </select>
          </label>
          {target === 'custom' && (
            <>
              <label className="flex flex-col">Width (mm)<input type="number" min={100} max={1200} value={size.w} onChange={(e) => { setSize({ ...size, w: Number(e.target.value) }); setDirty(true); }} className="h-9 w-24 border border-border px-2" /></label>
              <label className="flex flex-col">Height (mm)<input type="number" min={100} max={1200} value={size.h} onChange={(e) => { setSize({ ...size, h: Number(e.target.value) }); setDirty(true); }} className="h-9 w-24 border border-border px-2" /></label>
            </>
          )}
          <Button disabled={busy || !dirty} onClick={save}>Save reconstruction</Button>
          <Button variant="secondary" disabled={busy || dirty} onClick={() => run(() => api(`/design-uploads/${id}/build`, { method: 'POST' }), 'Editable template built (draft). Open it to preview, then submit it for approval.')}>
            Build editable template
          </Button>
          <Button variant="secondary" disabled={busy || dirty} onClick={() => run(() => api(`/design-uploads/${id}/submit`, { method: 'POST' }), 'Submitted to the Super Admin for approval')}>
            Submit for approval
          </Button>
          <label className="cursor-pointer text-brand-red-fg underline">
            Replace this page
            <input type="file" className="sr-only" accept="application/pdf,image/png,image/jpeg,image/svg+xml" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], `/design-uploads/${id}/pages/${cur}`, `Page ${cur} replaced`)} />
          </label>
          {dirty && <span className="text-gold-ink">Unsaved changes</span>}
        </section>
      )}
      {can('templates.create') && !data.editable && (
        <p className="mt-6 text-[13px]">
          To change this design, upload a new version:{' '}
          <label className="cursor-pointer text-brand-red-fg underline">
            choose file
            <input type="file" className="sr-only" accept="application/pdf,image/png,image/jpeg,image/svg+xml" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const fd = new FormData();
              fd.append('file', f);
              const r = (await run(() => api<{ id: string }>(`/design-uploads/${id}/versions`, { method: 'POST', body: fd }), 'New version uploaded')) as { id: string } | undefined;
              if (r?.id) window.location.href = `/design-library/${r.id}`;
            }} />
          </label>
        </p>
      )}
      {can('templates.archive') && data.status !== 'ARCHIVED' && data.status !== 'SUBMITTED' && (
        <button className="mt-4 text-[13px] text-ink-2 underline" onClick={() => window.confirm('Archive this design?') && run(() => api(`/design-uploads/${id}/archive`, { method: 'POST' }), 'Archived')}>
          Archive this design
        </button>
      )}
    </>
  );
}
