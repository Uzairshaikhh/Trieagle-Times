'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@trieagle/ui';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

interface Status {
  enabled: boolean;
  endpoint: string;
  model: string;
  visionModel: string;
  reachable: boolean;
  models: string[];
  transcription: { enabled: boolean; endpoint: string; model: string };
  transcriptionReachable: boolean;
}
const input = 'h-9 border border-border px-3';

/** Super Admin: optional local AI (free, open-source, on this computer or office network only). */
export function AiSettings({ canEdit }: { canEdit: boolean }) {
  const { data, reload } = useApi<Status>('/settings/ai');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!data) return null;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api('/settings/ai', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: f.get('enabled') === 'on',
          endpoint: String(f.get('endpoint')),
          model: String(f.get('model')),
          visionModel: String(f.get('visionModel')),
          transcription: { enabled: f.get('trEnabled') === 'on', endpoint: String(f.get('trEndpoint')), model: String(f.get('trModel')) },
        }),
      });
      await reload();
      setMsg({ ok: true, text: 'Saved' });
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    }
  }
  return (
    <section className="mt-10 max-w-3xl border-t-2 border-ink pt-5" aria-labelledby="ai-h">
      <h2 id="ai-h" className="font-serif text-[22px] font-bold">AI assistance — free and local only</h2>
      <p className="mt-2 text-[14px] text-ink-2">
        <strong>Always on, no AI service:</strong> duplicate-story check, tag and section suggestions, grammar and style checks (English and Hindi), summaries built from the story’s own sentences, SEO checks, newspaper auto-fill and automatic photo editing.
      </p>
      <p className="mt-2 text-[14px] text-ink-2">
        <strong>Optional, free local models</strong> on your own computer or office network: headline ideas, Hindi ↔ English translation drafts and photo-caption ideas (Ollama), and audio/video transcription (a Whisper server). Paid or external AI services cannot be configured here. AI only suggests: an editor checks and approves everything, and everything works without it.
      </p>
      <form onSubmit={save} className="mt-4 grid gap-3 text-[14px] md:grid-cols-2">
        <h3 className="mt-2 font-semibold md:col-span-2">Text and photo model (Ollama)</h3>
        <label className="flex items-center gap-2 md:col-span-2">
          <input type="checkbox" name="enabled" defaultChecked={data.enabled} disabled={!canEdit} /> Use a local model for headline ideas, translation drafts and caption ideas
        </label>
        <label className="flex flex-col gap-1">
          Model server (this computer or office network)
          <input name="endpoint" defaultValue={data.endpoint} disabled={!canEdit} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          Text model (e.g. <code>qwen2.5:7b</code>, <code>llama3.2:3b</code>)
          <input name="model" defaultValue={data.model} disabled={!canEdit} list="ai-models" className={input} />
        </label>
        <label className="flex flex-col gap-1">
          Photo model for captions (e.g. <code>llava:7b</code>, <code>qwen2.5vl:3b</code>)
          <input name="visionModel" defaultValue={data.visionModel} disabled={!canEdit} list="ai-models" className={input} />
        </label>
        <datalist id="ai-models">{data.models.map((m) => <option key={m} value={m} />)}</datalist>
        <p className="text-[13px] md:col-span-2">
          Status: {data.enabled ? (data.reachable ? `connected (${data.models.length} model${data.models.length === 1 ? '' : 's'} installed${data.models.length ? `: ${data.models.slice(0, 5).join(', ')}` : ''})` : 'switched on, but the model server is not reachable. Editors simply won’t see AI ideas.') : 'switched off'}
        </p>

        <h3 className="mt-4 font-semibold md:col-span-2">Transcription (Whisper)</h3>
        <label className="flex items-center gap-2 md:col-span-2">
          <input type="checkbox" name="trEnabled" defaultChecked={data.transcription.enabled} disabled={!canEdit} /> Transcribe uploaded videos and podcast episodes
        </label>
        <label className="flex flex-col gap-1">
          Speech-to-text server (OpenAI-compatible, e.g. faster-whisper-server)
          <input name="trEndpoint" defaultValue={data.transcription.endpoint} disabled={!canEdit} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          Whisper model (e.g. <code>Systran/faster-whisper-small</code>)
          <input name="trModel" defaultValue={data.transcription.model} disabled={!canEdit} className={input} />
        </label>
        <p className="text-[13px] md:col-span-2">
          Status: {data.transcription.enabled ? (data.transcriptionReachable ? 'connected' : 'switched on, but the speech-to-text server is not reachable. Requests wait in the queue.') : 'switched off'}
        </p>
        {canEdit && (
          <div className="md:col-span-2">
            <Button type="submit">Save AI settings</Button>
            {msg && <span className={`ml-3 ${msg.ok ? 'text-[#1e6b3a]' : 'text-danger'}`}>{msg.text}</span>}
          </div>
        )}
      </form>
    </section>
  );
}
