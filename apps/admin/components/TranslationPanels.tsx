'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button } from '@trieagle/ui';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';
import { STATUS } from '@/lib/translation-ui';

interface Pair { source: string; target: string; enabled: boolean; verified: boolean }
interface Lang { code: string; name: string; direction: string }
interface Row { id: string; targetLang: string; displayStatus: string; live: boolean }

/** Translation status of one item per language, and a quick "translate into…" request. */
export function TranslationsPanel({ type, id, sourceLang }: { type: 'ARTICLE' | 'VIDEO'; id: string; sourceLang: string }) {
  const { can } = useAuth();
  const { data: rows, reload } = useApi<Row[]>(can('translations.read') ? `/translations/for/${type}/${id}` : null);
  const { data: pairs } = useApi<Pair[]>(can('translations.read') ? '/translation/pairs' : null);
  const { data: langs } = useApi<Lang[]>(can('translations.read') ? '/translation/languages' : null);
  const [pick, setPick] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  if (!can('translations.read')) return null;
  const targets = (pairs ?? []).filter((p) => p.source === sourceLang && p.enabled && p.verified && (type === 'ARTICLE' || !['en', 'hi'].includes(p.target))).map((p) => p.target);
  const name = (c: string) => langs?.find((l) => l.code === c)?.name ?? c;
  return (
    <div className="space-y-2 text-[13px]" data-testid="translations-panel">
      {rows?.length ? (
        <ul className="space-y-1">{rows.map((r) => <li key={r.id} className="flex items-center justify-between gap-2"><Link href={`/translations/${r.id}`} className="text-navy hover:underline">{name(r.targetLang)}</Link><Badge tone={STATUS[r.displayStatus]?.tone ?? 'neutral'}>{STATUS[r.displayStatus]?.label ?? r.displayStatus}</Badge></li>)}</ul>
      ) : <p className="text-ink-2">Not translated yet.</p>}
      {can('translations.create') && targets.length > 0 && (
        <div className="border-t border-border pt-2">
          <div className="flex flex-wrap gap-x-3 gap-y-1">{targets.map((t) => <label key={t} className="flex items-center gap-1"><input type="checkbox" checked={pick.includes(t)} onChange={() => setPick(pick.includes(t) ? pick.filter((x) => x !== t) : [...pick, t])} /> {name(t)}</label>)}</div>
          <Button size="sm" variant="secondary" className="mt-2" disabled={!pick.length} onClick={async () => {
            setMsg(null);
            try {
              const r = await api<{ queued: number; skipped: { reason: string }[] }>('/translations/request', { method: 'POST', body: JSON.stringify({ subjectType: type, ids: [id], targets: pick }) });
              setMsg(`${r.queued} queued${r.skipped.length ? `; skipped: ${[...new Set(r.skipped.map((s) => s.reason))].join('; ')}` : ''}.`);
              setPick([]);
              await reload();
            } catch (e) {
              setMsg(errorMessage(e));
            }
          }}>Translate</Button>
        </div>
      )}
      {can('translations.create') && pairs && !targets.length && <p className="text-[12px] text-ink-2">No translation pair from this language is switched on yet.</p>}
      {msg && <p className="text-[12px]">{msg}</p>}
      <p className="text-[11.5px] text-ink-2">Translations go on the website only after an editor reviews and approves them.</p>
    </div>
  );
}

interface Track { id: string; language: string; label: string; source: string; status: string; cues: { start: number; end: number; text: string }[] }
const SUB_STATUS: Record<string, { label: string; tone: 'neutral' | 'gold' | 'success' | 'red' | 'navy' }> = { DRAFT: { label: 'Draft', tone: 'neutral' }, TRANSLATING: { label: 'Translating', tone: 'navy' }, NEEDS_REVIEW: { label: 'Needs review', tone: 'gold' }, APPROVED: { label: 'On the video', tone: 'success' }, FAILED: { label: 'Failed', tone: 'red' } };
const t2 = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** Subtitle tracks of an uploaded video: upload SRT/VTT, build from the approved transcript, translate, edit, approve. */
export function SubtitlesPanel({ videoId, language, uploaded }: { videoId: string; language: string; uploaded: boolean }) {
  const { can } = useAuth();
  const { data: tracks, reload } = useApi<Track[]>(`/videos/${videoId}/subtitles`);
  const { data: langs } = useApi<Lang[]>(can('translations.read') ? '/translation/languages' : '/translation/languages');
  const { data: pairs } = useApi<Pair[]>(can('translations.read') ? '/translation/pairs' : null);
  const [lang, setLang] = useState(language);
  const [editing, setEditing] = useState<Track | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const name = (c: string) => langs?.find((l) => l.code === c)?.name ?? c;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      await reload();
      setMsg({ tone: 'success', text: ok });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  if (!uploaded) return <p className="text-[13px] text-ink-2">Subtitles can be added to uploaded videos (YouTube and Vimeo use their own players).</p>;
  return (
    <div className="space-y-3 text-[13px]" data-testid="subtitles-panel">
      {tracks?.length ? (
        <ul className="space-y-2">
          {tracks.map((t) => {
            const into = (pairs ?? []).filter((p) => p.source === t.language && p.enabled && p.verified && !tracks.some((x) => x.language === p.target)).map((p) => p.target);
            return (
              <li key={t.id} className="border border-border p-2">
                <p className="flex flex-wrap items-center justify-between gap-2"><strong>{t.label}</strong><Badge tone={SUB_STATUS[t.status]?.tone ?? 'neutral'}>{SUB_STATUS[t.status]?.label ?? t.status}</Badge></p>
                <p className="text-[12px] text-ink-2">{t.cues.length} lines · {t.source === 'UPLOAD' ? 'uploaded file' : t.source === 'TRANSCRIPT' ? 'from the transcript' : t.source === 'TRANSLATION' ? 'machine translation' : 'typed'}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {can('videos.update') && t.status !== 'TRANSLATING' && <Button size="sm" variant="secondary" onClick={() => setEditing(t)}>Edit</Button>}
                  {can('videos.publish') && t.status === 'NEEDS_REVIEW' && <Button size="sm" onClick={() => void run(() => api(`/videos/${videoId}/subtitles/${t.id}/approve`, { method: 'POST' }), 'Approved: viewers can now choose this subtitle.')}>Approve</Button>}
                  <a className="inline-flex h-8 items-center border border-border px-2 text-[12px]" href={`data:text/vtt;charset=utf-8,${encodeURIComponent('WEBVTT\n\n' + t.cues.map((c, i) => `${i + 1}\n${new Date(c.start * 1000).toISOString().slice(11, 23)} --> ${new Date(c.end * 1000).toISOString().slice(11, 23)}\n${c.text}`).join('\n\n'))}`} download={`${t.language}.vtt`}>Download .vtt</a>
                  {can('videos.update') && can('translations.create') && into.length > 0 && t.status === 'APPROVED' && (
                    <select className="h-8 border border-border px-1 text-[12px]" defaultValue="" onChange={(e) => e.target.value && void run(() => api(`/videos/${videoId}/subtitles/${t.id}/translate`, { method: 'POST', body: JSON.stringify({ targets: [e.target.value] }) }), 'Translation started.')} aria-label="Translate subtitles into">
                      <option value="">Translate into…</option>
                      {into.map((x) => <option key={x} value={x}>{name(x)}</option>)}
                    </select>
                  )}
                  {can('videos.update') && <Button size="sm" variant="ghost" onClick={() => window.confirm(`Delete the ${t.label} subtitles?`) && void run(() => api(`/videos/${videoId}/subtitles/${t.id}`, { method: 'DELETE' }), 'Deleted.')}>Delete</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-ink-2">No subtitles yet.</p>}
      {can('videos.update') && (
        <div className="space-y-2 border-t border-border pt-2">
          <label className="flex items-center gap-2">Language
            <select value={lang} onChange={(e) => setLang(e.target.value)} className="h-8 border border-border px-1">{langs?.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
          </label>
          <label className="inline-flex h-8 cursor-pointer items-center border border-navy px-3 font-semibold text-navy hover:bg-warm">
            Upload .srt / .vtt
            <input type="file" accept=".srt,.vtt,text/vtt" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const text = await f.text(); await run(() => api(`/videos/${videoId}/subtitles`, { method: 'POST', body: JSON.stringify({ language: lang, text }) }), 'Subtitles uploaded. Check and approve them.'); e.target.value = ''; }} />
          </label>
          <Button size="sm" variant="secondary" onClick={() => void run(() => api(`/videos/${videoId}/subtitles/from-transcript`, { method: 'POST' }), 'Subtitles made from the approved transcript. Check and approve them.')}>From the approved transcript</Button>
        </div>
      )}
      {msg && <p className={msg.tone === 'error' ? 'text-danger' : 'text-success'}>{msg.text}</p>}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-shade/40 p-6" role="dialog" aria-label={`Edit ${editing.label}`}>
          <div className="w-full max-w-2xl bg-paper p-4">
            <h2 className="mb-2 font-semibold">{editing.label}</h2>
            <ol className="max-h-[60vh] space-y-1 overflow-y-auto" dir={langs?.find((l) => l.code === editing.language)?.direction ?? 'ltr'}>
              {editing.cues.map((c, i) => (
                <li key={i} className="flex gap-2">
                  <span className="w-28 shrink-0 font-mono text-[11.5px] text-ink-2" dir="ltr">{t2(c.start)}–{t2(c.end)}</span>
                  <input value={c.text} onChange={(e) => setEditing({ ...editing, cues: editing.cues.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} lang={editing.language} className="h-8 flex-1 border border-border px-2" aria-label={`Line ${i + 1}`} />
                </li>
              ))}
            </ol>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => void run(async () => { await api(`/videos/${videoId}/subtitles/${editing.id}`, { method: 'PATCH', body: JSON.stringify({ cues: editing.cues }) }); setEditing(null); }, 'Saved. The track needs approving again.')}>Save</Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
