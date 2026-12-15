'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge, Button } from '@trieagle/ui';
import { Notice } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';

interface Status {
  building: boolean;
  hindi: { id: string; status: string; autoState: string | null; autoNote: string | null; issueNumber: number; pageCount: number; updatedAt: string } | null;
  message?: string;
}

/**
 * English issue: its automatic Hindi edition (made and published by itself after the English
 * issue is published). Hindi edition: where it came from.
 */
export function HindiEditionPanel({ issueId, language, status, autoSourceId }: { issueId: string; language: string; status: string; autoSourceId?: string | null }) {
  const { can } = useAuth();
  const { data, reload } = useApi<Status>(language === 'en' ? `/newspapers/${issueId}/hindi-edition` : null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const busy = Boolean(data?.building) || data?.hindi?.autoState === 'BUILDING' || data?.hindi?.autoState === 'LAYOUT';
  // While it is being made, check again every 10 seconds.
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(() => void reload(), 10_000);
    return () => window.clearInterval(t);
  }, [busy, reload]);

  if (language === 'hi') {
    if (!autoSourceId) return null;
    return (
      <section aria-label="Hindi edition" className="mb-6 rounded border border-border p-3 text-[13.5px]" data-testid="hindi-edition">
        Automatic Hindi edition of the <Link className="font-semibold text-navy underline" href={`/issues/${autoSourceId}`}>English issue</Link>. Changes made here are kept.
      </section>
    );
  }
  if (status !== 'PUBLISHED' && !data?.hindi) return null;
  const h = data?.hindi ?? null;
  const tone = h?.autoState === 'PUBLISHED' || h?.status === 'PUBLISHED' ? 'success' : h?.autoState === 'NEEDS_ATTENTION' ? 'red' : 'navy';
  const label = h?.status === 'PUBLISHED' ? 'published' : busy ? 'being made…' : h?.autoState === 'NEEDS_ATTENTION' ? 'needs attention' : h ? h.status.toLowerCase().replace('_', ' ') : 'not made yet';

  async function make() {
    setMsg(null);
    try {
      const r = await api<Status>(`/newspapers/${issueId}/hindi-edition`, { method: 'POST' });
      setMsg({ tone: 'info', text: r.message ?? 'Making the Hindi edition…' });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }

  return (
    <section aria-label="Hindi edition" className="mb-6 rounded border border-border p-3 text-[13.5px]" data-testid="hindi-edition">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">Hindi edition:</span>
        <Badge tone={tone as never}>{label}</Badge>
        {h && (
          <Link className="font-semibold text-navy underline" href={`/issues/${h.id}`}>
            Open Hindi issue No. {h.issueNumber} ({h.pageCount} pages)
          </Link>
        )}
        {can('issues.approve') && status === 'PUBLISHED' && h?.status !== 'PUBLISHED' && !busy && (
          <Button size="sm" variant="secondary" onClick={() => void make()} data-testid="make-hindi">
            {h ? 'Make the Hindi edition again' : 'Make Hindi edition now'}
          </Button>
        )}
      </div>
      {h?.autoNote && <p className="mt-1 text-ink-2">{h.autoNote}</p>}
      {!h && <p className="mt-1 text-ink-2">Made by itself a few minutes after the English issue is published (automatic Hindi must be on in Hindi translation settings).</p>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </section>
  );
}
