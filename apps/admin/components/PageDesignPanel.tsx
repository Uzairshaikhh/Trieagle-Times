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
  const [keep, setKeep] = useState(true);
  const [keptMsg, setKeptMsg] = useState<string | null>(null);
  type Kept = { placed: number; continued: number; typed: number; ads: number; notPlaced: string[] } | null;
  const describe = (k: Kept) =>
    k ? `Kept: ${k.placed} stor${k.placed === 1 ? 'y' : 'ies'} placed again${k.continued ? `, ${k.continued} continuation${k.continued === 1 ? '' : 's'} linked` : ''}${k.typed ? `, ${k.typed} typed stor${k.typed === 1 ? 'y' : 'ies'} copied` : ''}${k.ads ? `, ${k.ads} advertisement${k.ads === 1 ? '' : 's'} carried over` : ''}.${k.notPlaced.length ? ` No space on the new design for: ${k.notPlaced.join('; ')} — place them from Articles.` : ''} Open each page in the designer: Auto mode arranges and fills it.` : null;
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
        <label className="flex h-9 items-center gap-1" title="Put the page's stories, continued stories, typed texts and own advertisements back on the new design">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} data-testid="keep-stories" /> Keep the stories
        </label>
        <Button
          size="sm"
          disabled={busy || !tplId}
          data-testid="change-page-design"
          onClick={() =>
            window.confirm(keep ? `Give page ${target} this design and put its stories back on it?` : `Give page ${target} this design? Stories placed on page ${target} are taken off it (they stay available).`) &&
            void run(async () => {
              const r = await api<{ kept: Kept }>(`/newspapers/${issueId}/pages/${target}/design`, { method: 'POST', body: JSON.stringify({ templateId: tplId, language: lang, pageIndex: pageIdx, keepStories: keep }) });
              setKeptMsg(describe(r.kept));
            }, `Page ${target} now uses ${tpl?.name ?? 'the design'} (${lang === 'hi' ? 'Hindi' : 'English'}).`)
          }
        >
          Change page design
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || !tplId}
          data-testid="apply-design-all"
          onClick={() =>
            window.confirm(keep ? 'Apply this design to every page and put each page’s stories back on it?' : 'Apply this design to every page? Placed stories are taken off the pages.') &&
            void run(async () => {
              const r = await api<{ kept: Kept }>(`/newspapers/${issueId}/design`, { method: 'POST', body: JSON.stringify({ templateId: tplId, language: lang, keepStories: keep }) });
              setKeptMsg(describe(r.kept));
            }, 'Design applied to every page.')
          }
        >
          Apply to all pages
        </Button>
      </div>
      {keptMsg && (
        <p className="mt-2 text-[13px] text-ink-2" data-testid="kept-report">
          {keptMsg}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          data-testid="masthead-banner"
          onClick={() =>
            void run(async () => {
              const r = await api<{ message: string }>(`/newspapers/${issueId}/masthead-banner`, { method: 'POST' });
              setKeptMsg(r.message);
            }, 'Masthead banner checked on page 1.')
          }
        >
          Use the masthead banner on page 1
        </Button>
        <span className="text-[12px] text-ink-2">New issues get it automatically; this updates an issue made before.</span>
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
