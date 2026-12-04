'use client';

import { useState } from 'react';
import { Button } from '@trieagle/ui';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';
import { CATEGORY_LABEL } from '@/lib/templates';

interface Tpl { id: string; familyKey: string; name: string; category: string; variants: { language: string }[]; preview: { pages: { role: string }[] } | null }
const ROLE: Record<string, string> = { FRONT: 'Front page', NATIONAL_STATE: 'Inside page', CITY_REGIONAL: 'Inside page', BACK: 'Back page', INSIDE: 'Inside page' };

/**
 * Page-by-page design control: a different design (and language) per page, one design for
 * every page, copying a page's layout, moving pages, saving the issue as a reusable design.
 */
export function PageDesignPanel({ issueId, editionId, pageCount, run, busy, canSave }: { issueId: string; editionId?: string; pageCount: number; run: (fn: () => Promise<unknown>, ok: string) => Promise<void>; busy: boolean; canSave: boolean }) {
  const { data: tpls } = useApi<Tpl[]>(`/templates${editionId ? `?editionId=${editionId}` : ''}`);
  const [tplId, setTplId] = useState('');
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [pageIdx, setPageIdx] = useState(0);
  const [target, setTarget] = useState(1);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(2);
  const tpl = tpls?.find((t) => t.id === tplId);
  const nums = Array.from({ length: pageCount }, (_, i) => i + 1);
  const sel = 'h-9 border border-border bg-paper px-2 text-[13px]';
  return (
    <section aria-label="Page designs" className="mb-8 border border-border p-4 text-[13px]">
      <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider">Page designs</h2>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col">
          Design
          <select value={tplId} onChange={(e) => { setTplId(e.target.value); setPageIdx(0); }} className={`${sel} w-72`} aria-label="Design">
            <option value="">Choose an approved design…</option>
            {tpls?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.familyKey} — {t.name} ({CATEGORY_LABEL[t.category] ?? t.category})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col">
          Language
          <select value={lang} onChange={(e) => setLang(e.target.value as 'en' | 'hi')} className={sel} aria-label="Design language">
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </select>
        </label>
        <label className="flex flex-col">
          Design page
          <select value={pageIdx} onChange={(e) => setPageIdx(Number(e.target.value))} className={sel} aria-label="Design page">
            {(tpl?.preview?.pages ?? [{ role: 'FRONT' }]).map((p, i) => (
              <option key={i} value={i}>
                Design page {i + 1} — {ROLE[p.role] ?? p.role}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col">
          Apply to issue page
          <select value={target} onChange={(e) => setTarget(Number(e.target.value))} className={sel} aria-label="Issue page">
            {nums.map((n) => (
              <option key={n} value={n}>
                Page {n}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" disabled={busy || !tplId} onClick={() => window.confirm(`Give page ${target} this design? Stories placed on page ${target} are taken off it (they stay available).`) && void run(() => api(`/newspapers/${issueId}/pages/${target}/design`, { method: 'POST', body: JSON.stringify({ templateId: tplId, language: lang, pageIndex: pageIdx }) }), `Page ${target} now uses ${tpl?.name ?? 'the design'} (${lang === 'hi' ? 'Hindi' : 'English'}).`)}>
          Change page design
        </Button>
        <Button size="sm" variant="secondary" disabled={busy || !tplId} onClick={() => window.confirm('Apply this design to every page? Placed stories are taken off the pages.') && void run(() => api(`/newspapers/${issueId}/design`, { method: 'POST', body: JSON.stringify({ templateId: tplId, language: lang }) }), 'Design applied to every page.')}>
          Apply to all pages
        </Button>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-2">
        <label className="flex flex-col">
          Page
          <select value={from} onChange={(e) => setFrom(Number(e.target.value))} className={sel} aria-label="From page">
            {nums.map((n) => (
              <option key={n} value={n}>
                Page {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col">
          to / onto
          <select value={to} onChange={(e) => setTo(Number(e.target.value))} className={sel} aria-label="To page">
            {nums.map((n) => (
              <option key={n} value={n}>
                Page {n}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" variant="secondary" disabled={busy || from === to} onClick={() => void run(() => api(`/newspapers/${issueId}/pages-move`, { method: 'POST', body: JSON.stringify({ from, to }) }), `Page ${from} moved to position ${to}.`)}>
          Move page
        </Button>
        <Button size="sm" variant="secondary" disabled={busy || from === to} onClick={() => window.confirm(`Copy the layout of page ${from} onto page ${to}? Page ${to}'s current layout and stories are replaced.`) && void run(() => api(`/newspapers/${issueId}/pages-copy`, { method: 'POST', body: JSON.stringify({ from, to }) }), `Layout of page ${from} copied onto page ${to}.`)}>
          Duplicate layout
        </Button>
        {canSave && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
            const name = window.prompt('Name for the new reusable design');
            if (name?.trim()) void run(() => api(`/newspapers/${issueId}/save-as-design`, { method: 'POST', body: JSON.stringify({ name: name.trim() }) }), 'Saved as a draft design in the library. Submit it there for Super Admin approval.');
          }}>
            Save issue as a reusable design
          </Button>
        )}
      </div>
    </section>
  );
}
