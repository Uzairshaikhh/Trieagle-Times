'use client';

import { useEffect, useState } from 'react';
import { Badge, Button } from '@trieagle/ui';
import { Notice, Select, TextArea } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Transcript { status: 'NONE' | 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED' | 'APPROVED'; language?: 'en' | 'hi'; text?: string | null; error?: string | null; model?: string | null; edited?: boolean; approvedAt?: string | null; updatedAt?: string }
const LABEL: Record<Transcript['status'], [string, 'neutral' | 'gold' | 'navy' | 'success' | 'red']> = {
  NONE: ['No transcript', 'neutral'],
  QUEUED: ['Waiting for the speech-to-text server', 'gold'],
  PROCESSING: ['Transcribing…', 'navy'],
  READY: ['Draft — needs checking and approval', 'gold'],
  FAILED: ['Failed', 'red'],
  APPROVED: ['Approved — shown to readers', 'success'],
};

/**
 * Transcript of an uploaded video or podcast episode, made by the publisher's LOCAL Whisper server
 * (free; switched on under Settings → AI assistance). Editors correct it; an approver publishes it.
 */
export function TranscriptPanel({ kind, id, language, uploaded = true }: { kind: 'videos' | 'podcasts'; id: string; language: 'en' | 'hi'; uploaded?: boolean }) {
  const { can } = useAuth();
  const { data: ai } = useApi<{ transcription?: { enabled: boolean; model: string }; transcriptionReachable?: boolean }>('/settings/ai');
  const [t, setT] = useState<Transcript | null>(null);
  const [text, setText] = useState('');
  const [lang, setLang] = useState(language);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const base = `/${kind}/${id}/transcript`;
  const load = async () => {
    const r = await api<Transcript>(base).catch(() => null);
    setT(r);
    if (r?.text) setText(r.text);
    return r;
  };
  useEffect(() => {
    void load();
  }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!t || !['QUEUED', 'PROCESSING'].includes(t.status)) return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [t?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      await load();
      setMsg({ tone: 'success', text: ok });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  const update = kind === 'videos' ? 'videos.update' : 'podcasts.update';
  const publish = kind === 'videos' ? 'videos.publish' : 'podcasts.publish';
  const status = t?.status ?? 'NONE';
  const off = !ai?.transcription?.enabled;
  return (
    <div className="space-y-3 text-[13px]" data-testid="transcript-panel">
      <p className="flex flex-wrap items-center gap-2"><Badge tone={LABEL[status][1]}>{LABEL[status][0]}</Badge>{t?.model && <span className="text-ink-2">{t.model}</span>}{t?.edited && <span className="text-ink-2">· edited</span>}</p>
      {!uploaded ? (
        <p className="text-ink-2">Only uploaded videos can be transcribed; YouTube and Vimeo links have no file here.</p>
      ) : off && status === 'NONE' ? (
        <p className="text-ink-2">Transcription is switched off. A Super Admin can turn it on under Settings → AI assistance once a free local Whisper server is running.</p>
      ) : null}
      {status === 'FAILED' && t?.error && <p className="text-danger">{t.error}</p>}
      {uploaded && !off && can(update) && ['NONE', 'FAILED', 'READY', 'APPROVED'].includes(status) && (
        <div className="flex flex-wrap items-end gap-2">
          <Select label="Spoken language" value={lang} onChange={(e) => setLang(e.target.value as 'en' | 'hi')} className="w-40">
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </Select>
          <Button size="sm" variant="secondary" onClick={() => void run(() => api(base, { method: 'POST', body: JSON.stringify({ language: lang }) }), 'Queued. The media worker will transcribe it.')}>
            {status === 'NONE' ? 'Transcribe' : 'Transcribe again'}
          </Button>
        </div>
      )}
      {['READY', 'APPROVED'].includes(status) && (
        <>
          <TextArea label="Transcript (correct names, numbers and mishearings before approving)" name={`transcript-${id}`} rows={10} value={text} onChange={(e) => setText(e.target.value)} readOnly={!can(update)} />
          <div className="flex flex-wrap gap-2">
            {can(update) && text.trim() !== (t?.text ?? '').trim() && <Button size="sm" variant="secondary" onClick={() => void run(() => api(base, { method: 'PATCH', body: JSON.stringify({ text }) }), 'Saved. Approve it again to show the new version.')}>Save corrections</Button>}
            {can(publish) && status === 'READY' && text.trim() === (t?.text ?? '').trim() && <Button size="sm" onClick={() => void run(() => api(`${base}/approve`, { method: 'POST' }), 'Approved. Readers now see the transcript.')}>Approve for readers</Button>}
          </div>
          {t?.approvedAt && <p className="text-[11.5px] text-ink-2">Approved {fmtDateTime(t.approvedAt)}</p>}
          <p className="text-[11.5px] text-[#7a5a2a]">Automatic transcripts mishear names and numbers. Listen and check before approving.</p>
        </>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </div>
  );
}
