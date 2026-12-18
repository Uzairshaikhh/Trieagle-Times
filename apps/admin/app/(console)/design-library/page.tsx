'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, Select, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';
import { CATEGORY_LABEL, DESIGN_STATUS } from '@/lib/templates';
import { DeleteButton } from '@/components/DeleteButton';

interface Upload { id: string; name: string; category: string; language: string; status: string; version: number; sourceKind: string; pageCount: number; widthMm: number; heightMm: number; createdAt: string; uploadedBy: string | null; template: { id: string; familyKey: string; status: string } | null; cover: string | null }


/** Upload reference designs (PDF, PNG, JPEG, SVG) and rebuild them as editable templates. */
export default function DesignLibraryPage() {
  const { can } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState('');
  const { data, error, reload } = useApi<Upload[]>(`/design-uploads${status ? `?status=${status}` : ''}`);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const fd = new FormData(e.currentTarget);
      for (const k of ['widthMm', 'heightMm', 'notes']) if (!fd.get(k)) fd.delete(k);
      const r = await api<{ id: string }>('/design-uploads', { method: 'POST', body: fd });
      router.push(`/design-library/${r.id}`);
    } catch (err) {
      setMsg(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        kicker="Newspaper"
        title="Design library"
        description="Upload a newspaper design you want to work from — a complete four-page PDF, single page layouts, a scanned page image or SVG artwork. The original is kept unchanged as reference artwork; you then rebuild it as editable frames (headlines, text columns, photos, masthead, folio, imprint), and the Super Admin approves it before it can be used for issues."
      />
      {can('templates.create') && (
        <form onSubmit={upload} className="mb-8 grid max-w-4xl gap-4 border border-border bg-warm p-5 md:grid-cols-3">
          <label className="flex flex-col gap-1 text-[13px] md:col-span-3">
            <span className="font-medium">Design file (PDF, PNG, JPEG or SVG, up to 60 MB)</span>
            <input type="file" name="file" required accept="application/pdf,image/png,image/jpeg,image/svg+xml,.pdf,.png,.jpg,.jpeg,.svg" className="text-[13px]" />
          </label>
          <label className="flex flex-col gap-1 text-[13px]">
            <span className="font-medium">Design name</span>
            <input name="name" required minLength={3} maxLength={120} className="h-9 border border-border px-3" />
          </label>
          <Select label="Category" name="category" defaultValue="TRADITIONAL_INDIAN" required>
            {Object.entries(CATEGORY_LABEL)
              .filter(([k]) => k !== 'OFFICIAL_REFERENCE')
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </Select>
          <Select label="Main language" name="language" defaultValue="en">
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </Select>
          <Select label="Build the template for" name="target" defaultValue="house">
            <option value="house">House trim 10 × 15 in (254 × 381 mm, recommended)</option>
            <option value="source">The design’s own page size</option>
          </Select>
          <label className="flex flex-col gap-1 text-[13px]">
            <span className="font-medium">Page width, mm (images only, optional)</span>
            <input name="widthMm" type="number" min={100} max={1200} step="0.1" className="h-9 border border-border px-3" />
          </label>
          <label className="flex flex-col gap-1 text-[13px]">
            <span className="font-medium">Page height, mm (images only, optional)</span>
            <input name="heightMm" type="number" min={100} max={1200} step="0.1" className="h-9 border border-border px-3" />
          </label>
          <label className="flex flex-col gap-1 text-[13px] md:col-span-3">
            <span className="font-medium">Notes (optional)</span>
            <input name="notes" maxLength={2000} className="h-9 border border-border px-3" />
          </label>
          <div className="md:col-span-3">
            <Button type="submit" disabled={busy}>{busy ? 'Reading the design…' : 'Upload and analyse'}</Button>
            <span className="ml-3 text-[12.5px] text-ink-2">PDFs are read locally (pdf.js) — no AI or outside service is used.</span>
          </div>
          {msg && <div className="md:col-span-3"><Notice>{msg}</Notice></div>}
        </form>
      )}
      <div className="mb-4 flex items-end gap-3">
        <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All except archived</option>
          {Object.entries(DESIGN_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </div>
      {error && <Notice>{error}</Notice>}
      {data && !data.length && <p className="text-ink-2">No uploaded designs yet.</p>}
      {data && data.length > 0 && (
        <table className="w-full border-collapse">
          <thead>
            <tr><th className={th} /><th className={th}>Design</th><th className={th}>Pages</th><th className={th}>Language</th><th className={th}>Status</th><th className={th}>Template</th><th className={th}>Uploaded</th><th className={th} /></tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <td className={td}>{d.cover && <img src={d.cover} alt="" className="w-16 border border-border" />}</td>
                <td className={td}>
                  <Link href={`/design-library/${d.id}`} className="font-semibold hover:underline">{d.name}</Link>
                  <div className="text-[12px] text-ink-2">{CATEGORY_LABEL[d.category] ?? d.category} · {d.sourceKind} · v{d.version}</div>
                </td>
                <td className={td}>{d.pageCount} · {d.widthMm} × {d.heightMm} mm</td>
                <td className={td}>{d.language === 'hi' ? 'Hindi' : 'English'}</td>
                <td className={td}>{DESIGN_STATUS[d.status] ?? d.status}</td>
                <td className={td}>{d.template ? <Link className="underline" href={`/templates/${d.template.id}`}>{d.template.familyKey}</Link> : '—'}</td>
                <td className={td}>{d.uploadedBy ?? '—'}<div className="text-[12px] text-ink-2">{new Date(d.createdAt).toLocaleDateString('en-IN')}</div></td>
                <td className={td}>{(can('templates.archive') || can('templates.create')) && <DeleteButton type="design-upload" id={d.id} name={d.name} warn="A design already made from it stays." onDeleted={() => void reload()} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
