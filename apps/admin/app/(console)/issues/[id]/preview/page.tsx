'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { PageCanvas, pageProblems, usePageLayout } from '@/components/designer/PageCanvas';
import type { DPage } from '@/lib/designer';
import { useApi } from '@/lib/use-api';

interface Issue { id: string; issueNumber: number; issueDate: string; pageCount: number; edition: { name: string }; language: string; pages: { pageNumber: number; role: string; label?: string | null; revision: number }[] }

function PreviewPage({ issueId, n, label, zoom }: { issueId: string; n: number; label?: string | null; zoom: number }) {
  const { data } = useApi<DPage>(`/newspapers/${issueId}/pages/${n}`);
  const { layout } = usePageLayout(data);
  const problems = data ? pageProblems(data, layout) : [];
  return (
    <figure className="mx-auto w-fit" id={`p${n}`} data-testid={`preview-page-${n}`}>
      <div className="bg-[#e9e7e1] shadow-md">{data ? <PageCanvas data={data} layout={layout} zoom={zoom} guides={false} /> : <div style={{ width: 280 * zoom * 3.78, height: 430 * zoom * 3.78 }} />}</div>
      <figcaption className="mt-2 flex justify-between text-[12.5px] text-ink-2">
        <span>
          Page {n}
          {label ? ` · ${label}` : ''}
        </span>
        {problems.length > 0 && <Link href={`/issues/${issueId}/pages/${n}`} className="text-danger hover:underline">{problems.length} to check</Link>}
      </figcaption>
    </figure>
  );
}

/** The whole newspaper, page after page, as it will print (read-only). */
export default function IssuePreview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data } = useApi<Issue>(`/newspapers/${id}`);
  const [zoom, setZoom] = useState(0.45);
  if (!data) return <p className="text-[13px] text-ink-2">Loading…</p>;
  return (
    <>
      <PageHeader
        kicker="Newspaper preview"
        title={`${data.edition.name} · No. ${data.issueNumber} · ${data.pageCount} pages`}
        description="Every page in order, exactly as it will be printed. Open a page to change it."
        actions={
          <div className="flex items-center gap-2 text-[13px]">
            <label>
              Size{' '}
              <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="h-8 border border-border px-2">
                <option value={0.3}>Small</option>
                <option value={0.45}>Medium</option>
                <option value={0.7}>Large</option>
              </select>
            </label>
            <Link href={`/issues/${id}`} className="inline-flex h-8 items-center border border-border px-3 font-semibold hover:bg-warm">Back to pages</Link>
          </div>
        }
      />
      <nav aria-label="Pages" className="sticky top-0 z-10 mb-6 flex flex-wrap gap-1 bg-paper py-2 text-[12px]">
        {data.pages.map((p) => (
          <a key={p.pageNumber} href={`#p${p.pageNumber}`} className="border border-border px-2 py-0.5 hover:bg-warm">{p.pageNumber}</a>
        ))}
      </nav>
      <div className="space-y-10" data-testid="newspaper-preview">
        {data.pages.map((p) => <PreviewPage key={`${p.pageNumber}-${p.revision}`} issueId={id} n={p.pageNumber} label={p.label} zoom={zoom} />)}
      </div>
    </>
  );
}
