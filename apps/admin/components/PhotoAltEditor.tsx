'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@trieagle/ui';
import { api } from '@/lib/api-client';
import { errorMessage } from '@/lib/use-api';

interface Media { id: string; altTextEn: string | null; altTextHi: string | null }

/**
 * Photo descriptions (alt text) edited right in the story editor: saved to the photo itself, on
 * their own, so the story being written is never touched or lost. Every story using the photo
 * gets the description.
 */
export function PhotoAltEditor({ mediaId, editable }: { mediaId: string; editable: boolean }) {
  const [en, setEn] = useState('');
  const [hi, setHi] = useState('');
  const [saved, setSaved] = useState<{ en: string; hi: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // What the editor typed before the saved description arrived is never overwritten.
  const touched = useRef({ en: false, hi: false });
  useEffect(() => {
    let alive = true;
    touched.current = { en: false, hi: false };
    setMsg(null);
    void api<Media>(`/media/${mediaId}`)
      .then((m) => {
        if (!alive) return;
        if (!touched.current.en) setEn(m.altTextEn ?? '');
        if (!touched.current.hi) setHi(m.altTextHi ?? '');
        setSaved({ en: m.altTextEn ?? '', hi: m.altTextHi ?? '' });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [mediaId]);
  const changed = saved && (en !== saved.en || hi !== saved.hi);
  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const m = await api<Media>(`/media/${mediaId}`, { method: 'PATCH', body: JSON.stringify({ altTextEn: en.trim() || null, altTextHi: hi.trim() || null }) });
      setSaved({ en: m.altTextEn ?? '', hi: m.altTextHi ?? '' });
      setMsg({ ok: true, text: 'Photo description saved (your story is unchanged).' });
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }
  const box = 'w-full rounded-sm border border-border bg-paper px-2 py-1.5 text-[13.5px] focus:border-navy focus:outline-none';
  return (
    <div className="space-y-2 border-l-[3px] border-navy/40 pl-3" data-testid="photo-alt-editor">
      <p className="text-[12.5px] text-ink-2">Photo description (alt text) — what the photo shows, for blind readers and search engines. Required to publish.</p>
      <label className="block text-[12.5px] font-semibold">
        English
        <textarea aria-label="Photo description in English" rows={2} value={en} onChange={(e) => {
            touched.current.en = true;
            setEn(e.target.value);
          }} readOnly={!editable} maxLength={500} className={box} placeholder="e.g. Commuters boarding a bus at Andheri station in the morning rush" />
      </label>
      <label className="block text-[12.5px] font-semibold" lang="hi">
        Hindi (filled automatically for automatic Hindi versions if left empty)
        <textarea aria-label="Photo description in Hindi" rows={2} value={hi} onChange={(e) => {
            touched.current.hi = true;
            setHi(e.target.value);
          }} readOnly={!editable} maxLength={500} className={box} />
      </label>
      {editable && (
        <Button size="sm" variant="secondary" disabled={busy || !changed} onClick={() => void save()}>
          Save photo description
        </Button>
      )}
      {msg && <p role="status" className={`text-[12.5px] ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p>}
    </div>
  );
}
