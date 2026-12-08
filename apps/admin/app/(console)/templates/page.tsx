'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { PageSpec, VariantSpec } from '@trieagle/template-schema';
import { cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Select } from '@/components/Kit';
import { TemplateWireframe } from '@/components/TemplateWireframe';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';
import { CATEGORY_LABEL, TEMPLATE_STATUS } from '@/lib/templates';
import { DeleteButton } from '@/components/DeleteButton';

interface TemplateSummary {
  id: string;
  familyKey: string;
  name: string;
  category: string;
  description: string;
  styleTags: string[];
  status: string;
  isSystem: boolean;
  createdAt: string;
  createdBy: string | null;
  version: number | null;
  languages: string[];
  pendingVersions: number;
  pageCount: number;
  page: { widthMm: number; heightMm: number } | null;
  editions: { id: string; name: string }[];
  preview: (Pick<VariantSpec, 'language' | 'page' | 'palette'> & { pages: PageSpec[] }) | null;
}
interface Edition { id: string; name: string; publication?: { language: string } }

/** Template & design library: the official design, the 100-family library and approved/pending custom designs. */
export default function TemplatesPage() {
  const { can } = useAuth();
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState('');
  const [origin, setOrigin] = useState('');
  const [editionId, setEditionId] = useState('');
  const [q, setQ] = useState('');
  const [pageIdx, setPageIdx] = useState(0);
  const qs = new URLSearchParams({ language: lang, ...(cat ? { category: cat } : {}), ...(status ? { status } : {}), ...(origin ? { origin } : {}), ...(editionId ? { editionId } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
  const { data, reload } = useApi<TemplateSummary[]>(`/template-library?${qs}`);
  const { data: editions } = useApi<Edition[]>('/editions');
  const pending = (data ?? []).filter((t) => t.status === 'PENDING_APPROVAL' || t.pendingVersions > 0).length;
  return (
    <>
      <PageHeader
        kicker="Newspaper"
        title="Template & design library"
        description="The official TriEagle Times design, the 100-family library and your own designs (duplicated, saved from an issue or rebuilt from an uploaded reference). New designs and changes to approved ones are used for issues only after the Super Admin approves them."
        actions={
          <div className="flex gap-2">
            {can('templates.create') && (
              <Link href="/design-library" className="bg-navy-solid px-4 py-2 text-[14px] font-medium text-white hover:bg-brand-navy">
                Upload a design
              </Link>
            )}
          </div>
        }
      />
      {can('templates.approve') && pending > 0 && (
        <button onClick={() => setStatus('PENDING_APPROVAL')} className="mb-4 w-full border border-gold bg-warning-tint px-4 py-3 text-left text-[14px]">
          <strong>{pending}</strong> design{pending === 1 ? '' : 's'} waiting for your approval — show them
        </button>
      )}
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[13px]">
          <span className="font-medium">Search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, key or style" className="h-9 w-56 border border-border px-3" />
        </label>
        <Select label="Category" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {Object.entries(TEMPLATE_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
        <Select label="Origin" value={origin} onChange={(e) => setOrigin(e.target.value)}>
          <option value="">Library and custom</option>
          <option value="system">Shipped library</option>
          <option value="custom">Custom designs</option>
        </Select>
        <Select label="Edition" value={editionId} onChange={(e) => setEditionId(e.target.value)}>
          <option value="">Any edition</option>
          {editions?.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
        <div className="flex border border-border text-[13px]" role="group" aria-label="Preview language">
          {(['en', 'hi'] as const).map((l) => (
            <button key={l} onClick={() => setLang(l)} aria-pressed={lang === l} className={cx('px-3 py-2', lang === l ? 'bg-navy-solid text-white' : 'hover:bg-warm')}>
              {l === 'en' ? 'English' : 'हिन्दी'}
            </button>
          ))}
        </div>
        <div className="flex border border-border text-[13px]" role="group" aria-label="Preview page">
          {['Page 1', 'Page 2', 'Page 3', 'Page 4'].map((l, i) => (
            <button key={l} onClick={() => setPageIdx(i)} aria-pressed={pageIdx === i} className={cx('px-3 py-2', pageIdx === i ? 'bg-navy-solid text-white' : 'hover:bg-warm')}>
              {l}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[13px] text-ink-2">{data?.length ?? '…'} shown</span>
      </div>
      <ul className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {(data ?? []).map((t) => {
          const pg = t.preview?.pages[Math.min(pageIdx, (t.preview?.pages.length ?? 1) - 1)];
          const st = TEMPLATE_STATUS[t.status];
          return (
            <li key={t.id}>
              <Link href={`/templates/${t.id}`} className="group block">
                {t.preview && pg && <TemplateWireframe variant={t.preview as unknown as VariantSpec} page={pg} width={200} />}
                <p className="mt-2 font-mono text-[11.5px] text-ink-2">{t.familyKey}</p>
                <p className="text-[14px] font-semibold group-hover:underline">{t.name}</p>
                <p className="text-[12px] text-ink-2">{CATEGORY_LABEL[t.category] ?? t.category}</p>
                <p className="text-[11.5px] text-ink-2">
                  {t.pageCount} page{t.pageCount === 1 ? '' : 's'} · {t.page ? `${t.page.widthMm} × ${t.page.heightMm} mm` : ''} · v{t.version ?? '—'} · {t.languages.join('/').toUpperCase()}
                </p>
                <p className="text-[11.5px] text-ink-2">
                  {t.createdBy ?? '—'} · {new Date(t.createdAt).toLocaleDateString('en-IN')}
                </p>
                {st && <span className={cx('mt-1 inline-block border px-1.5 py-0.5 text-[11px] font-semibold', st.tone)}>{st.label}</span>}
                {t.pendingVersions > 0 && <span className="ml-1 mt-1 inline-block border border-gold px-1.5 py-0.5 text-[11px] font-semibold text-gold-ink">Change awaiting approval</span>}
                {t.editions.length > 0 && <p className="text-[11px] text-ink-2">For: {t.editions.map((e) => e.name).join(', ')}</p>}
              </Link>
              {!t.isSystem && can('templates.archive') && <DeleteButton type="design" id={t.id} name={t.name} onDeleted={() => void reload()} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}
