'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Select, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { STATUS } from '@/lib/translation-ui';

interface Row { id: string; subjectType: string; subjectId: string; sourceLang: string; targetLang: string; status: string; displayStatus: string; version: number; sourceTitle: string; sensitive: boolean; outdated: boolean; live: boolean; error: string | null; model: string | null; updatedAt: string }
interface Pair { source: string; target: string; enabled: boolean; verified: boolean }
interface Lang { code: string; name: string; nativeName: string }
interface Cat { id: string; slug: string; name: { en?: string } }
interface Story { id: string; headline: string; language: string; status: string }

const TABS = ['', 'NEEDS_REVIEW', 'APPROVED', 'PUBLISHED', 'OUTDATED', 'QUEUED', 'FAILED'];
const TYPES: Record<string, string> = { ARTICLE: 'Story', VIDEO: 'Video', GALLERY: 'Photo story', PAGE: 'Website page', CATEGORY: 'Section name', UI: 'Website interface' };

/** Website translations: request, follow progress, review, approve and publish. */
export default function TranslationsPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState('NEEDS_REVIEW');
  const [target, setTarget] = useState('');
  const [type, setType] = useState('');
  const q = new URLSearchParams({ ...(tab ? { status: tab } : {}), ...(target ? { target } : {}), ...(type ? { type } : {}) });
  const { data, reload } = useApi<{ items: Row[]; total: number; counts: Record<string, number> }>(`/translations?${q}`);
  const { data: pairs } = useApi<Pair[]>('/translation/pairs');
  const { data: langs } = useApi<Lang[]>('/translation/languages');
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const name = (c: string) => langs?.find((l) => l.code === c)?.name ?? c;
  const usable = (pairs ?? []).filter((p) => p.enabled && p.verified);
  const targets = [...new Set(usable.map((p) => p.target))];

  return (
    <>
      <PageHeader
        kicker="Editorial"
        title="Translations"
        description="Machine translations made by your own free translation server. Every translation is checked by an editor before it goes on the website; legal, political, investigative and breaking stories need a second person. A published translation stays live until a newer one is approved."
        actions={can('translations.create') && <Button onClick={() => setOpen(true)} disabled={!targets.length}>Translate…</Button>}
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {pairs && !targets.length && <Notice tone="info">No translation pair is switched on yet. A Super Admin sets up engines and verifies pairs under Languages & translation.</Notice>}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <nav aria-label="Status" className="flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button key={t || 'all'} type="button" onClick={() => setTab(t)} aria-pressed={tab === t} className={cx('rounded-full border px-3 py-1 text-[13px] font-medium', tab === t ? 'border-navy bg-navy-solid text-white' : 'border-border hover:border-navy')}>
              {t ? STATUS[t]!.label : 'All'}
              {t && data?.counts[t] ? <span className="ml-1.5 text-[11px] opacity-80">{data.counts[t]}</span> : null}
            </button>
          ))}
        </nav>
        <Select label="Language" value={target} onChange={(e) => setTarget(e.target.value)} className="w-44"><option value="">All</option>{langs?.filter((l) => targets.includes(l.code)).map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</Select>
        <Select label="Type" value={type} onChange={(e) => setType(e.target.value)} className="w-44"><option value="">All</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      <table className="w-full border-collapse bg-paper" data-testid="translation-list">
        <thead><tr><th className={th}>Original</th><th className={th}>Into</th><th className={th}>Status</th><th className={th}>Updated</th></tr></thead>
        <tbody>
          {data?.items.map((r) => (
            <tr key={r.id}>
              <td className={td}>
                <Link href={`/translations/${r.id}`} className="font-semibold text-navy hover:underline">{r.sourceTitle}</Link>
                <span className="block text-[12px] text-ink-2">{TYPES[r.subjectType] ?? r.subjectType} · from {name(r.sourceLang)}{r.sensitive ? ' · sensitive: second approver' : ''}</span>
              </td>
              <td className={td}>{name(r.targetLang)}</td>
              <td className={td}>
                <Badge tone={STATUS[r.displayStatus]?.tone ?? 'neutral'}>{STATUS[r.displayStatus]?.label ?? r.displayStatus}</Badge>
                {r.live && r.displayStatus !== 'PUBLISHED' && <span className="ml-1 text-[11.5px] text-ink-2">(older version live)</span>}
                {r.error && <span className="block max-w-sm text-[12px] text-danger">{r.error}</span>}
              </td>
              <td className={td}>{fmtDateTime(r.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && !data.items.length && <p className="py-8 text-center text-[13px] text-ink-2">Nothing here.</p>}
      {open && <RequestDrawer targets={targets} name={name} onClose={() => setOpen(false)} onDone={async (text) => { setOpen(false); setMsg({ tone: 'success', text }); await reload(); }} />}
    </>
  );
}

function RequestDrawer({ targets, name, onClose, onDone }: { targets: string[]; name: (c: string) => string; onClose: () => void; onDone: (msg: string) => Promise<void> }) {
  const [type, setType] = useState('ARTICLE');
  const [mode, setMode] = useState<'pick' | 'category'>('pick');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [langs, setLangs] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const { data: cats } = useApi<Cat[]>('/categories');
  const { data: stories } = useApi<{ items: Story[] }>(type === 'ARTICLE' ? `/articles?status=PUBLISHED&pageSize=30${q ? `&q=${encodeURIComponent(q)}` : ''}` : null);
  const { data: videos } = useApi<{ items: { id: string; title: string }[] } | { id: string; title: string }[]>(type === 'VIDEO' ? '/videos?status=PUBLISHED&pageSize=30' : null);
  const vids = Array.isArray(videos) ? videos : (videos?.items ?? []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setErr(null);
    try {
      const body = { subjectType: type, targets: langs, ...(type === 'ARTICLE' && mode === 'category' ? { categoryId: f.get('categoryId') } : {}), ...(type === 'CATEGORY' ? { ids: (cats ?? []).map((c) => c.id) } : {}), ...((type === 'ARTICLE' && mode === 'pick') || type === 'VIDEO' ? { ids: picked } : {}), force: f.get('force') === 'on' };
      const r = await api<{ queued: number; skipped: { reason: string }[] }>('/translations/request', { method: 'POST', body: JSON.stringify(body) });
      await onDone(`${r.queued} translation${r.queued === 1 ? '' : 's'} queued.${r.skipped.length ? ` ${r.skipped.length} skipped (${[...new Set(r.skipped.map((s) => s.reason))].join('; ')}).` : ''}`);
    } catch (e2) {
      setErr(errorMessage(e2));
    }
  }
  const toggle = (arr: string[], v: string, set: (x: string[]) => void) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  return (
    <Drawer open title="Translate" onClose={onClose} width={560}>
      <form onSubmit={submit} className="space-y-4 text-[13px]" data-testid="translate-request">
        <Select label="What" value={type} onChange={(e) => { setType(e.target.value); setPicked([]); }}>
          <option value="ARTICLE">Stories</option>
          <option value="VIDEO">Video titles and descriptions</option>
          <option value="CATEGORY">Section names</option>
          <option value="UI">Website interface words</option>
        </Select>
        {type === 'ARTICLE' && (
          <div className="flex gap-4">
            <label className="flex items-center gap-1.5"><input type="radio" checked={mode === 'pick'} onChange={() => setMode('pick')} /> Selected stories</label>
            <label className="flex items-center gap-1.5"><input type="radio" checked={mode === 'category'} onChange={() => setMode('category')} /> A whole section</label>
          </div>
        )}
        {type === 'ARTICLE' && mode === 'category' && <Select label="Section" name="categoryId" required>{cats?.map((c) => <option key={c.id} value={c.id}>{c.name.en ?? c.slug}</option>)}</Select>}
        {type === 'ARTICLE' && mode === 'pick' && (
          <div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search published stories" className="mb-2 h-9 w-full border border-border px-2" />
            <ul className="max-h-60 overflow-y-auto border border-border">{stories?.items.map((s) => <li key={s.id}><label className="flex items-start gap-2 px-2 py-1 hover:bg-warm"><input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(picked, s.id, setPicked)} /> <span lang={s.language}>{s.headline}</span></label></li>)}</ul>
          </div>
        )}
        {type === 'VIDEO' && <ul className="max-h-60 overflow-y-auto border border-border">{vids.map((v) => <li key={v.id}><label className="flex items-start gap-2 px-2 py-1 hover:bg-warm"><input type="checkbox" checked={picked.includes(v.id)} onChange={() => toggle(picked, v.id, setPicked)} /> {v.title}</label></li>)}</ul>}
        <fieldset>
          <legend className="mb-1 font-medium">Into (pairs switched on)</legend>
          <div className="flex flex-wrap gap-3">{targets.map((t) => <label key={t} className="flex items-center gap-1.5"><input type="checkbox" checked={langs.includes(t)} onChange={() => toggle(langs, t, setLangs)} /> {name(t)}</label>)}</div>
        </fieldset>
        <label className="flex items-center gap-2"><input type="checkbox" name="force" /> Translate again even if an up-to-date translation exists (the live version stays until the new one is approved)</label>
        {err && <p className="text-danger">{err}</p>}
        <Button type="submit" disabled={!langs.length}>Queue translations</Button>
      </form>
    </Drawer>
  );
}
