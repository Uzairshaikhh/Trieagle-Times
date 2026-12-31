'use client';

import { useEffect, useState } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, Select } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

type Lang = 'en' | 'hi';
interface Slot { id: string; zone: string; position: number; editionId: string | null; startsAt: string | null; endsAt: string | null; live: boolean; article: { id: string; headline: string; status: string } | null }
interface Section { id?: string; type: string; categoryId: string | null; tagId: string | null; title: string | null; layout: string; isVisible: boolean }
interface Topic { id: string; label: string; tagId: string | null; query: string | null; sortOrder: number; isActive: boolean; startsAt: string | null; endsAt: string | null }
interface Cat { id: string; slug: string; name: { en?: string; hi?: string } }
interface Ed { id: string; name: string }

const ZONES = [
  { key: 'LEAD', label: 'Lead story', hint: 'The big story at the top. The first live one wins.' },
  { key: 'SUPPORTING', label: 'Supporting stories', hint: 'Up to four beside the lead, in this order.' },
  { key: 'BREAKING', label: 'Breaking ticker (pinned)', hint: 'Pinned in the ticker in addition to stories marked “Breaking” in the last 24 hours.' },
  { key: 'SPECIAL_COVERAGE', label: 'Special coverage', hint: 'A highlighted band below the top stories (e.g. elections, budget).' },
];
const TYPE_LABEL: Record<string, string> = { CATEGORY: 'Section', TAG: 'Topic / special coverage', LATEST: 'Latest news', BIG_NEWS: 'Big news', VIDEOS: 'Videos', SHORT_VIDEOS: 'Short videos', PHOTOS: 'Photo stories', REGIONAL: 'Regional (reader’s edition)', STATE: 'State news', OPINION: 'Opinion & editorial' };
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const local = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');

function StoryPicker({ lang, onPick }: { lang: Lang; onPick: (a: { id: string; headline: string }) => void }) {
  const [q, setQ] = useState('');
  const { data } = useApi<{ items: { id: string; headline: string; status: string; publishedAt: string | null }[] }>(q.trim().length >= 2 ? `/articles?language=${lang}&q=${encodeURIComponent(q)}&pageSize=8` : `/articles?language=${lang}&status=PUBLISHED&pageSize=8&sort=published`);
  return (
    <div lang={lang}>
      <input aria-label="Find a story" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search published stories…" className="h-9 w-full rounded-sm border border-border bg-paper px-3 text-sm" />
      <ul className="mt-1 max-h-56 divide-y divide-border overflow-y-auto border border-border bg-paper text-[13px]">
        {data?.items.filter((a) => ['PUBLISHED', 'SCHEDULED'].includes(a.status)).map((a) => (
          <li key={a.id}>
            <button className="w-full px-3 py-2 text-left hover:bg-warm" onClick={() => onPick(a)}>
              {a.headline} <span className="text-ink-2">· {a.status === 'SCHEDULED' ? 'scheduled' : fmtDateTime(a.publishedAt)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function HomepageCmsPage() {
  const [lang, setLang] = useState<Lang>('en');
  const { data, reload } = useApi<{ slots: Slot[]; sections: Section[]; topics: Topic[] }>(`/homepage/${lang}`);
  const { data: cats } = useApi<Cat[]>('/categories');
  const { data: pubs } = useApi<{ language: string; frequency: string; editions: Ed[] }[]>('/publications');
  const editions = pubs?.filter((p) => p.language === lang).flatMap((p) => p.editions) ?? [];
  const [sections, setSections] = useState<Section[]>([]);
  const [adding, setAdding] = useState<string | null>(null);
  const [win, setWin] = useState({ startsAt: '', endsAt: '', editionId: '' });
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  useEffect(() => setSections(data?.sections ?? []), [data]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setMsg({ tone: 'success', text: ok });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const move = (i: number, d: number) => setSections((s) => { const n = [...s]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x!); return n; });
  const patch = (i: number, p: Partial<Section>) => setSections((s) => s.map((x, n) => (n === i ? { ...x, ...p } : x)));

  return (
    <>
      <PageHeader
        kicker="Website"
        title="Homepage"
        description="Choose what leads the homepage, pin breaking news, order the sections and manage trending topics. Changes appear on the site within seconds."
        actions={<a href={`${SITE}/${lang}`} target="_blank" rel="noreferrer"><Button variant="secondary">View live homepage ↗</Button></a>}
      />
      <div role="tablist" aria-label="Language" className="mb-6 inline-flex border border-border">
        {(['en', 'hi'] as const).map((l) => <button key={l} role="tab" aria-selected={lang === l} onClick={() => setLang(l)} className={cx('px-4 py-1.5 text-[13px]', lang === l ? 'bg-navy-solid text-white' : 'bg-paper')}>{l === 'en' ? 'English homepage' : 'हिन्दी homepage'}</button>)}
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <div className="grid gap-10 xl:grid-cols-2">
        <section className="space-y-8">
          {ZONES.map((z) => {
            const slots = data?.slots.filter((s) => s.zone === z.key) ?? [];
            return (
              <div key={z.key}>
                <div className="flex items-end justify-between border-b-2 border-ink pb-1.5">
                  <h2 className="font-serif text-[19px] font-semibold">{z.label}</h2>
                  <button className="text-[13px] text-navy hover:underline" onClick={() => { setAdding(adding === z.key ? null : z.key); setWin({ startsAt: '', endsAt: '', editionId: '' }); }}>{adding === z.key ? 'Cancel' : 'Add story'}</button>
                </div>
                <p className="mt-1 text-[12px] text-ink-2">{z.hint}{z.key === 'LEAD' && !slots.length ? ' Nothing chosen — the newest featured story with a photo is used automatically.' : ''}</p>
                {adding === z.key && (
                  <div className="mt-3 space-y-3 border border-border bg-paper p-3">
                    <div className="grid grid-cols-3 gap-2">
                      <Field label="Show from (optional)" name="startsAt" type="datetime-local" value={win.startsAt} onChange={(e) => setWin({ ...win, startsAt: e.target.value })} />
                      <Field label="Until (optional)" name="endsAt" type="datetime-local" value={win.endsAt} onChange={(e) => setWin({ ...win, endsAt: e.target.value })} />
                      <Select label="Edition" name="editionId" value={win.editionId} onChange={(e) => setWin({ ...win, editionId: e.target.value })}>
                        <option value="">Every edition</option>
                        {editions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                      </Select>
                    </div>
                    <StoryPicker
                      lang={lang}
                      onPick={(a) =>
                        void run(
                          () => api('/homepage/slots', { method: 'POST', body: JSON.stringify({ language: lang, zone: z.key, articleId: a.id, position: slots.length, editionId: win.editionId || null, startsAt: win.startsAt ? new Date(win.startsAt).toISOString() : null, endsAt: win.endsAt ? new Date(win.endsAt).toISOString() : null }) }).then(() => setAdding(null)),
                          `“${a.headline}” added.`,
                        )
                      }
                    />
                  </div>
                )}
                <ol className="mt-2 divide-y divide-border">
                  {slots.map((s) => (
                    <li key={s.id} className="flex items-start justify-between gap-3 py-2 text-[13.5px]">
                      <div className="min-w-0" lang={lang}>
                        <p className="font-medium">{s.article?.headline ?? '(story deleted)'}</p>
                        <p className="text-[12px] text-ink-2">
                          {s.live ? <Badge tone="success">live</Badge> : <Badge tone="neutral">scheduled / ended</Badge>} {s.editionId ? `· ${editions.find((e) => e.id === s.editionId)?.name ?? 'edition'}` : ''} {s.startsAt ? `· from ${fmtDateTime(s.startsAt)}` : ''} {s.endsAt ? `· until ${fmtDateTime(s.endsAt)}` : ''}
                          {s.article && s.article.status !== 'PUBLISHED' && <span className="text-warning"> · story not yet published</span>}
                        </p>
                      </div>
                      <button className="shrink-0 text-[12.5px] text-danger hover:underline" onClick={() => void run(() => api(`/homepage/slots/${s.id}`, { method: 'DELETE' }), 'Removed.')}>Remove</button>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })}

          <TopicsEditor lang={lang} topics={data?.topics ?? []} run={run} />
        </section>

        <section>
          <div className="flex items-end justify-between border-b-2 border-ink pb-1.5">
            <h2 className="font-serif text-[19px] font-semibold">Sections (top to bottom)</h2>
            <Button size="sm" onClick={() => void run(() => api('/homepage/sections', { method: 'PUT', body: JSON.stringify({ language: lang, sections: sections.map((s) => ({ type: s.type, categoryId: s.categoryId, tagId: s.tagId, title: s.title, layout: s.layout, isVisible: s.isVisible })) }) }), 'Section order saved.')}>Save order</Button>
          </div>
          <p className="mt-1 text-[12px] text-ink-2">Drag the ⠿ handle (or use ↑ ↓) to reorder, then save. Empty sections are skipped automatically on the site.</p>
          <ol className="mt-3 space-y-2">
            {sections.map((s, i) => (
              <li
                key={`${s.id ?? 'new'}-${i}`}
                draggable
                data-section-row={i}
                onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; }}
                onDragOver={(e) => { e.preventDefault(); setDragOver(i); }}
                onDragEnd={() => { setDragFrom(null); setDragOver(null); }}
                onDrop={(e) => { e.preventDefault(); if (dragFrom !== null && dragFrom !== i) move(dragFrom, i - dragFrom); setDragFrom(null); setDragOver(null); }}
                className={cx('flex items-center gap-2 border bg-paper px-3 py-2 text-[13px]', !s.isVisible && 'opacity-55', dragOver === i && dragFrom !== i ? 'border-navy shadow-[0_-3px_0_#183451]' : 'border-border', dragFrom === i && 'opacity-40')}
              >
                <span aria-hidden title="Drag to reorder" className="cursor-grab select-none text-[16px] leading-none text-ink-2">⠿</span>
                <span className="w-6 tabular-nums text-ink-2">{i + 1}</span>
                <span className="w-40 shrink-0 font-medium">{s.type === 'CATEGORY' ? (cats?.find((c) => c.id === s.categoryId)?.name[lang] ?? 'Section') : TYPE_LABEL[s.type]}</span>
                <input aria-label="Custom title" value={s.title ?? ''} placeholder="Default title" onChange={(e) => patch(i, { title: e.target.value || null })} className="h-8 min-w-0 flex-1 rounded-sm border border-border px-2" lang={lang} />
                {['CATEGORY', 'TAG', 'STATE', 'BIG_NEWS'].includes(s.type) && (
                  <select aria-label="Layout" value={s.layout} onChange={(e) => patch(i, { layout: e.target.value })} className="h-8 rounded-sm border border-border px-1">
                    <option value="lead-list">Lead + list</option>
                    <option value="desk">Big desk (about 16 stories, topic buttons)</option>
                    <option value="grid">Photo grid</option>
                  </select>
                )}
                <label className="flex items-center gap-1"><input type="checkbox" checked={s.isVisible} onChange={(e) => patch(i, { isVisible: e.target.checked })} /> show</label>
                <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="px-1 disabled:opacity-30">↑</button>
                <button aria-label="Move down" disabled={i === sections.length - 1} onClick={() => move(i, 1)} className="px-1 disabled:opacity-30">↓</button>
                <button aria-label="Remove section" onClick={() => setSections((x) => x.filter((_, n) => n !== i))} className="px-1 text-danger">✕</button>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Select label="Add a section" name="addSection" value="" onChange={(e) => {
              const v = e.target.value;
              if (!v) return;
              const [type, id] = v.split(':');
              setSections((x) => [...x, { type: type!, categoryId: type === 'CATEGORY' ? id! : null, tagId: null, title: null, layout: 'lead-list', isVisible: true }]);
            }}>
              <option value="">Choose…</option>
              <optgroup label="Sections">{cats?.map((c) => <option key={c.id} value={`CATEGORY:${c.id}`}>{c.name[lang] ?? c.slug}</option>)}</optgroup>
              <optgroup label="Special">{['LATEST', 'BIG_NEWS', 'VIDEOS', 'SHORT_VIDEOS', 'PHOTOS', 'REGIONAL', 'OPINION'].map((t) => <option key={t} value={`${t}:`}>{TYPE_LABEL[t]}</option>)}</optgroup>
            </Select>
          </div>
        </section>
      </div>
    </>
  );
}

function TopicsEditor({ lang, topics, run }: { lang: Lang; topics: Topic[]; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [label, setLabel] = useState('');
  const [query, setQuery] = useState('');
  return (
    <div>
      <h2 className="border-b-2 border-ink pb-1.5 font-serif text-[19px] font-semibold">Trending topics</h2>
      <p className="mt-1 text-[12px] text-ink-2">Shown as chips under the ticker. Each links to a search (or a topic tag).</p>
      <ul className="mt-2 flex flex-wrap gap-2" lang={lang}>
        {topics.map((t) => (
          <li key={t.id} className={cx('flex items-center gap-1.5 border px-2.5 py-1 text-[13px]', t.isActive ? 'border-border' : 'border-dashed border-border text-ink-2')}>
            {t.label}
            <button aria-label={`${t.isActive ? 'Hide' : 'Show'} ${t.label}`} className="text-[11px] text-navy" onClick={() => void run(() => api(`/homepage/topics/${t.id}`, { method: 'PATCH', body: JSON.stringify({ language: lang, label: t.label, isActive: !t.isActive }) }), 'Updated.')}>{t.isActive ? 'hide' : 'show'}</button>
            <button aria-label={`Delete ${t.label}`} className="text-danger" onClick={() => void run(() => api(`/homepage/topics/${t.id}`, { method: 'DELETE' }), 'Deleted.')}>×</button>
          </li>
        ))}
      </ul>
      <form className="mt-3 flex flex-wrap items-end gap-2" lang={lang} onSubmit={(e) => { e.preventDefault(); void run(() => api('/homepage/topics', { method: 'POST', body: JSON.stringify({ language: lang, label, query: query || null, sortOrder: topics.length }) }).then(() => { setLabel(''); setQuery(''); }), 'Topic added.'); }}>
        <Field label="Topic" name="topicLabel" value={label} onChange={(e) => setLabel(e.target.value)} required minLength={2} />
        <Field label="Search for (optional)" name="topicQuery" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button size="sm" type="submit">Add</Button>
      </form>
    </div>
  );
}
