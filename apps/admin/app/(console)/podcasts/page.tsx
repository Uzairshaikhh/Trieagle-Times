'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, LangBadge, Notice, Select, TextArea } from '@/components/Kit';
import { MediaPicker } from '@/components/MediaPicker';
import { TranscriptPanel } from '@/components/TranscriptPanel';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { DeleteButton } from '@/components/DeleteButton';

interface Episode {
  id: string;
  language: 'en' | 'hi';
  slug: string;
  show: string;
  title: string;
  description: string | null;
  audioMediaId: string;
  coverMediaId: string | null;
  durationSec: number | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  publishedAt: string | null;
  playCount: number;
  createdAt: string;
}
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const TONE = { DRAFT: 'neutral', PUBLISHED: 'success', ARCHIVED: 'warning' } as const;
const mmss = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '—');

/** Audio episodes: upload the audio to the Media Library, then publish it here. Plays are counted without tracking readers. */
export default function PodcastsPage() {
  const { can } = useAuth();
  const { data, reload } = useApi<Episode[]>('/podcasts');
  const [edit, setEdit] = useState<Partial<Episode> | null>(null);
  const [audio, setAudio] = useState<{ id: string; name: string } | null>(null);
  const [cover, setCover] = useState<{ id: string; thumb: string | null } | null>(null);
  const [pick, setPick] = useState<'audio' | 'cover' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const shows = [...new Set((data ?? []).map((e) => e.show))];

  const openEditor = (e: Partial<Episode> | null) => {
    setEdit(e ?? { language: 'en' });
    setAudio(e?.audioMediaId ? { id: e.audioMediaId, name: 'Current audio' } : null);
    setCover(e?.coverMediaId ? { id: e.coverMediaId, thumb: null } : null);
  };
  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.currentTarget)) as Record<string, string>;
    const [m = 0, s = 0] = (f.duration || '').split(':').map((x) => parseInt(x, 10) || 0);
    const durationSec = f.duration ? m * 60 + s : null;
    const body = { language: f.language, show: f.show, title: f.title, description: f.description || null, audioMediaId: audio?.id, coverMediaId: cover?.id ?? null, durationSec: durationSec && durationSec > 0 ? durationSec : null };
    setMsg(null);
    try {
      if (edit?.id) await api(`/podcasts/${edit.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      else await api('/podcasts', { method: 'POST', body: JSON.stringify(body) });
      setEdit(null);
      setMsg({ tone: 'success', text: edit?.id ? 'Episode saved.' : 'Episode created as a draft. Publish it when ready.' });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }
  const status = async (e: Episode, s: Episode['status']) => {
    try {
      await api(`/podcasts/${e.id}/status`, { method: 'POST', body: JSON.stringify({ status: s }) });
      setMsg({ tone: 'success', text: s === 'PUBLISHED' ? 'Published on the website.' : s === 'DRAFT' ? 'Taken off the website.' : 'Archived.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  };

  return (
    <>
      <PageHeader kicker="Editorial" title="Podcasts & audio" description="Upload audio (MP3, M4A, AAC, WAV or OGG) to the Media Library, then add it here as an episode of a show. Published episodes appear at /en/podcasts or /hi/podcasts." actions={can('podcasts.create') && <Button onClick={() => openEditor(null)}>New episode</Button>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <ul className="space-y-3" data-testid="episode-list">
        {data?.map((e) => (
          <li key={e.id} className="border border-border bg-paper p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2"><LangBadge lang={e.language} /><Badge tone={TONE[e.status]}>{e.status === 'PUBLISHED' ? 'Published' : e.status === 'DRAFT' ? 'Draft' : 'Archived'}</Badge><span className="text-[12px] font-semibold uppercase tracking-wider text-ink-2">{e.show}</span></p>
                <h2 className="mt-1.5 font-serif text-[17px] font-semibold" lang={e.language}>{e.title}</h2>
                <p className="mt-1 text-[12.5px] text-ink-2">
                  {mmss(e.durationSec)} · {e.playCount} play{e.playCount === 1 ? '' : 's'} · {e.publishedAt ? `published ${fmtDateTime(e.publishedAt)}` : `created ${fmtDateTime(e.createdAt)}`}
                  {e.status === 'PUBLISHED' && <> · <a className="font-semibold text-navy hover:underline" href={`${SITE}/${e.language}/podcasts/${encodeURIComponent(e.slug)}`} target="_blank" rel="noreferrer">view ↗</a></>}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {can('podcasts.update') && <Button size="sm" variant="secondary" onClick={() => openEditor(e)}>Edit</Button>}
                {can('podcasts.publish') && e.status !== 'PUBLISHED' && <Button size="sm" onClick={() => void status(e, 'PUBLISHED')}>Publish</Button>}
                {can('podcasts.publish') && e.status === 'PUBLISHED' && <Button size="sm" variant="ghost" onClick={() => void status(e, 'DRAFT')}>Unpublish</Button>}
                {can('podcasts.publish') && e.status !== 'ARCHIVED' && <Button size="sm" variant="ghost" onClick={() => void status(e, 'ARCHIVED')}>Archive</Button>}
                {(can('podcasts.update') || can('podcasts.publish')) && <DeleteButton type="podcast" id={e.id} name={e.title} onDeleted={() => void reload()} />}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {data && data.length === 0 && <p className="py-10 text-center text-[14px] text-ink-2">No episodes yet.</p>}

      <Drawer open={!!edit} title={edit?.id ? 'Edit episode' : 'New episode'} onClose={() => setEdit(null)} width={560}>
        {edit && (
          <form key={edit.id ?? 'new'} onSubmit={save} className="space-y-4">
            <Select label="Language" name="language" defaultValue={edit.language} disabled={!!edit.id}>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </Select>
            <Field label="Show" name="show" defaultValue={edit.show} required minLength={2} maxLength={120} list="tt-shows" hint="Episodes of the same show are listed together." />
            <datalist id="tt-shows">{shows.map((s) => <option key={s} value={s} />)}</datalist>
            <Field label="Episode title" name="title" defaultValue={edit.title} required minLength={3} maxLength={200} />
            <TextArea label="Description" name="description" defaultValue={edit.description ?? ''} rows={4} maxLength={4000} />
            <Field label="Duration (mm:ss, optional)" name="duration" defaultValue={edit.durationSec ? mmss(edit.durationSec) : ''} pattern="\d{1,3}(:\d{2})?" />
            <div className="flex flex-wrap items-center gap-3 border border-border p-3">
              <span className="text-[13px] font-medium">Audio</span>
              <span className="text-[13px] text-ink-2">{audio ? audio.name : 'None chosen'}</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => setPick('audio')}>{audio ? 'Change' : 'Choose audio'}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 border border-border p-3">
              <span className="text-[13px] font-medium">Cover image</span>
              {cover?.thumb && <img src={cover.thumb} alt="" className="h-12 w-12 object-cover" />}
              <span className="text-[13px] text-ink-2">{cover ? (cover.thumb ? '' : 'Chosen') : 'Optional'}</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => setPick('cover')}>{cover ? 'Change' : 'Choose image'}</Button>
              {cover && <Button type="button" size="sm" variant="ghost" onClick={() => setCover(null)}>Remove</Button>}
            </div>
            <Button type="submit" disabled={!audio}>{edit.id ? 'Save' : 'Create draft'}</Button>
          </form>
        )}
        {edit?.id && (
          <section className="mt-6 border-t border-border pt-4" aria-label="Transcript">
            <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider">Transcript</h2>
            <TranscriptPanel kind="podcasts" id={edit.id} language={edit.language ?? 'en'} />
          </section>
        )}
      </Drawer>
      <MediaPicker open={pick === 'audio'} kind="AUDIO" onClose={() => setPick(null)} onPick={(m) => { setPick(null); setAudio({ id: m.id, name: m.originalName ?? 'Audio file' }); }} />
      <MediaPicker open={pick === 'cover'} onClose={() => setPick(null)} onPick={(m) => { setPick(null); setCover({ id: m.id, thumb: m.urls.thumb }); }} />
    </>
  );
}
