'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * "Listen to this story": read aloud by the reader's own device voice (Android, iPhone, Windows
 * and Mac all have English and Hindi voices). Free, nothing runs on our server; hidden where the
 * browser has no voice for the language. Read sentence by sentence (long texts stop early in some
 * browsers otherwise).
 */
export function ListenButton({ lang, parts }: { lang: 'en' | 'hi'; parts: string[] }) {
  const [state, setState] = useState<'hidden' | 'idle' | 'playing' | 'paused'>('hidden');
  const [rate, setRate] = useState(1);
  const queue = useRef<string[]>([]);
  const voice = useRef<SpeechSynthesisVoice | null>(null);
  const hi = lang === 'hi';

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const pick = () => {
      const vs = window.speechSynthesis.getVoices();
      const want = hi ? ['hi-IN', 'hi'] : ['en-IN', 'en-GB', 'en-US', 'en'];
      voice.current = want.map((w) => vs.find((v) => v.lang.replace('_', '-').toLowerCase().startsWith(w.toLowerCase()))).find(Boolean) ?? null;
      setState((s) => (s === 'hidden' && voice.current ? 'idle' : s));
    };
    pick();
    window.speechSynthesis.addEventListener('voiceschanged', pick);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', pick);
      window.speechSynthesis.cancel();
    };
  }, [hi]);

  const next = (r: number) => {
    const text = queue.current.shift();
    if (!text) return setState('idle');
    const u = new SpeechSynthesisUtterance(text);
    if (voice.current) u.voice = voice.current;
    u.lang = voice.current?.lang ?? (hi ? 'hi-IN' : 'en-IN');
    u.rate = r;
    u.onend = () => next(r);
    u.onerror = () => setState('idle');
    window.speechSynthesis.speak(u);
  };

  function play(r = rate) {
    window.speechSynthesis.cancel();
    queue.current = parts.flatMap((p) => p.match(/[^.!?।]+[.!?।]+["'”’]?|[^.!?।]+$/g) ?? [p]).map((x) => x.trim()).filter(Boolean);
    setState('playing');
    next(r);
  }

  if (state === 'hidden') return null;
  const btn = 'inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-[13px] font-semibold text-ink hover:border-brand-red hover:text-brand-red-fg';
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="listen">
      {state === 'idle' && (
        <button type="button" className={btn} onClick={() => play()}>
          <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z" /></svg>
          {hi ? 'ख़बर सुनें' : 'Listen to this story'}
        </button>
      )}
      {state === 'playing' && (
        <button type="button" className={btn} onClick={() => { window.speechSynthesis.pause(); setState('paused'); }}>❚❚ {hi ? 'रोकें' : 'Pause'}</button>
      )}
      {state === 'paused' && (
        <button type="button" className={btn} onClick={() => { window.speechSynthesis.resume(); setState('playing'); }}>▶ {hi ? 'जारी रखें' : 'Resume'}</button>
      )}
      {state !== 'idle' && (
        <>
          <button type="button" className={btn} onClick={() => { queue.current = []; window.speechSynthesis.cancel(); setState('idle'); }}>■ {hi ? 'बंद करें' : 'Stop'}</button>
          <label className="text-[12.5px] text-ink-2">
            {hi ? 'गति' : 'Speed'}{' '}
            <select value={rate} onChange={(e) => { const r = Number(e.target.value); setRate(r); play(r); }} className="border border-border bg-paper px-1 py-0.5">
              {[0.8, 1, 1.2, 1.5].map((r) => <option key={r} value={r}>{r}×</option>)}
            </select>
          </label>
        </>
      )}
    </div>
  );
}
