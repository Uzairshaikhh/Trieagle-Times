'use client';

import { useState } from 'react';
import { Button } from '@trieagle/ui';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

interface Stats { configured: boolean; readers: { en: number; hi: number } }
interface Alert { id: string; createdAt: string; recipients: number; delivered: number }

/**
 * Breaking-news alert for a published story: a pop-up on the phones and computers of readers who
 * tapped "Breaking news alerts" on the website (same language as the story). Sent only by hand.
 */
export function AlertPanel({ articleId, language, headline }: { articleId: string; language: 'en' | 'hi'; headline: string }) {
  const { data: stats } = useApi<Stats>('/push/stats');
  const { data: sent, reload } = useApi<Alert[]>(`/articles/${articleId}/alerts`);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const readers = stats?.readers[language] ?? 0;
  async function send() {
    if (!window.confirm(`Send this alert to ${readers} ${language === 'hi' ? 'Hindi' : 'English'} reader(s)?\n\n“${headline}”`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ recipients: number; delivered: number; removed: number }>(`/articles/${articleId}/alert`, { method: 'POST' });
      setMsg({ ok: true, text: `Sent: ${r.delivered} of ${r.recipients} delivered${r.removed ? ` (${r.removed} readers had turned alerts off)` : ''}.` });
      await reload();
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }
  if (stats && !stats.configured) return <p className="text-[13px] text-ink-2">Alerts are not set up on the server yet.</p>;
  return (
    <div className="space-y-2 text-[13px]" data-testid="alert-panel">
      <p className="text-ink-2">A pop-up for readers who turned on “Breaking news alerts” on the website. Use it for big stories only — too many alerts and readers switch them off.</p>
      <Button size="sm" onClick={() => void send()} disabled={busy || !stats || readers === 0} data-testid="alert-send">
        {busy ? 'Sending…' : readers ? `Send alert to ${readers} reader${readers === 1 ? '' : 's'}` : 'No readers have turned on alerts yet'}
      </Button>
      {msg && <p className={msg.ok ? 'text-success' : 'text-danger'}>{msg.text}</p>}
      {sent && sent.length > 0 && (
        <ul className="text-[12px] text-ink-2">
          {sent.map((a) => <li key={a.id}>Sent {new Date(a.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}: {a.delivered}/{a.recipients} delivered</li>)}
        </ul>
      )}
    </div>
  );
}
