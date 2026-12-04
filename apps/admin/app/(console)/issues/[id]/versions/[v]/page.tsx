'use client';

import Link from 'next/link';
import { use, useMemo, useState } from 'react';
import { cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice } from '@/components/Kit';
import { PageCanvas, usePageLayout } from '@/components/designer/PageCanvas';
import type { DBlock, DPage } from '@/lib/designer';
import { fmtDateTime, useApi } from '@/lib/use-api';

interface Snap {
  version: number;
  reason: string | null;
  statusAtSnapshot: string;
  createdAt: string;
  snapshot: { issueVersion: number; pages: (DPage['page'] & { blocks: (Omit<DBlock, 'article' | 'media'> & { mediaId: string | null })[] })[] };
}

/** Read-only view of an immutable issue snapshot. Photos are shown as frames (the snapshot stores references, not images). */
export default function VersionPage({ params }: { params: Promise<{ id: string; v: string }> }) {
  const { id, v } = use(params);
  const { data, error } = useApi<Snap>(`/newspapers/${id}/versions/${v}`);
  const { data: live } = useApi<DPage>(`/newspapers/${id}/pages/1`);
  const [n, setN] = useState(0);
  const page: DPage | null = useMemo(() => {
    if (!data || !live) return null;
    const p = data.snapshot.pages[n];
    if (!p) return null;
    return { ...live, page: { ...p, revision: -1 }, issue: { ...live.issue, editable: false }, blocks: p.blocks.map((b) => ({ ...b, article: null, media: null })) as DBlock[] };
  }, [data, live, n]);
  const { layout } = usePageLayout(page);
  if (error) return <Notice>{error}</Notice>;
  if (!data) return null;
  return (
    <>
      <PageHeader kicker="Issue snapshot (read-only)" title={`Snapshot ${data.version} · issue version ${data.snapshot.issueVersion}`} description={`${data.statusAtSnapshot.toLowerCase().replace(/_/g, ' ')} · ${fmtDateTime(data.createdAt)}${data.reason ? ` · ${data.reason}` : ''}`} actions={<Link href={`/issues/${id}`} className="text-navy hover:underline">← Back to the issue</Link>} />
      <nav aria-label="Pages" className="mb-4 flex gap-1 text-[13px]">
        {data.snapshot.pages.map((p, i) => (
          <button key={i} onClick={() => setN(i)} aria-pressed={n === i} className={cx('border px-2.5 py-1 font-semibold', n === i ? 'border-navy bg-navy-solid text-white' : 'border-border')}>
            {p.pageNumber}
          </button>
        ))}
      </nav>
      <p className="mb-3 text-[13px] text-ink-2">Photographs appear as empty frames in snapshots. Text, positions and styles are exactly as they were saved.</p>
      <div className="overflow-auto bg-desk p-4">{page && <PageCanvas data={page} layout={layout} zoom={0.5} guides={false} />}</div>
    </>
  );
}
