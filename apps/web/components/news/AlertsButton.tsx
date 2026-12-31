'use client';

import { useEffect, useState } from 'react';

type State = 'hidden' | 'off' | 'on' | 'busy' | 'blocked';

const b64 = (s: string) => {
  const p = (s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
};

/**
 * "Breaking news alerts" bell. One tap + the browser's Allow = the reader gets a pop-up when the
 * desk sends a big story (in this page's language). Tap again to stop. No account, no email.
 * Hidden where the browser can't do it (e.g. iPhone Safari outside a home-screen app).
 */
export function AlertsButton({ lang }: { lang: 'en' | 'hi' }) {
  const [state, setState] = useState<State>('hidden');
  const [key, setKey] = useState<string | null>(null);
  const hi = lang === 'hi';

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
    fetch('/api/v1/public/push/key')
      .then((r) => (r.ok ? r.json() : null))
      .then(async (j: { publicKey?: string } | null) => {
        if (!j?.publicKey) return;
        setKey(j.publicKey);
        if (Notification.permission === 'denied') return setState('blocked');
        const reg = await navigator.serviceWorker.getRegistration('/');
        const sub = await reg?.pushManager.getSubscription();
        setState(sub ? 'on' : 'off');
      })
      .catch(() => {});
  }, []);

  async function toggle() {
    if (!key) return;
    const was = state;
    setState('busy');
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (was === 'on' && existing) {
        await fetch('/api/v1/public/push/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: existing.endpoint }) }).catch(() => {});
        await existing.unsubscribe();
        return setState('off');
      }
      if ((await Notification.requestPermission()) !== 'granted') return setState(Notification.permission === 'denied' ? 'blocked' : 'off');
      const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }));
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const r = await fetch('/api/v1/public/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys, language: lang }) });
      setState(r.ok ? 'on' : 'off');
    } catch {
      setState(was === 'on' ? 'on' : 'off');
    }
  }

  if (state === 'hidden') return null;
  const label =
    state === 'on' ? (hi ? 'अलर्ट चालू' : 'Alerts on') : state === 'blocked' ? (hi ? 'अलर्ट ब्राउज़र में बंद हैं' : 'Alerts blocked in browser') : hi ? 'ब्रेकिंग न्यूज़ अलर्ट' : 'Breaking news alerts';
  const title =
    state === 'on'
      ? hi ? 'बड़ी खबरों के अलर्ट चालू हैं। बंद करने के लिए टैप करें।' : 'You get alerts for big stories. Tap to turn them off.'
      : state === 'blocked'
        ? hi ? 'अलर्ट के लिए ब्राउज़र सेटिंग में इस साइट की नोटिफ़िकेशन अनुमति दें।' : 'To get alerts, allow notifications for this site in your browser settings.'
        : hi ? 'बड़ी खबर आने पर सूचना पाएँ' : 'Get a pop-up when a big story breaks';
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={state === 'busy' || state === 'blocked'}
      title={title}
      aria-pressed={state === 'on'}
      className={`inline-flex items-center gap-1.5 font-semibold hover:text-brand-red-fg disabled:opacity-60 ${state === 'on' ? 'text-brand-red-fg' : 'text-ink'} ${hi ? '' : ''}`}
      data-testid="alerts-button"
    >
      <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill={state === 'on' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2"><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0" /></svg>
      <span className="max-[639px]:sr-only">{label}</span>
    </button>
  );
}
