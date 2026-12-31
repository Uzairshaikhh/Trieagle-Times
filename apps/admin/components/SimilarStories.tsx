'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api-client';

export interface SimilarHit { id: string; headline: string; status: string; publishedAt: string | null; url: string | null; score: number; level: 'likely' | 'similar'; shared: string[] }

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://trieagletimes.com';
const STATUS: Record<string, string> = { PUBLISHED: 'Published', DRAFT: 'Draft', SUBMITTED: 'Submitted', UNDER_REVIEW: 'In review', RETURNED_FOR_REVISION: 'Returned', APPROVED: 'Approved', SCHEDULED: 'Scheduled', ARCHIVED: 'Archived' };
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

/** The list of possible repeats for one story (shared by the editor, new-story and import pages). */
export function SimilarList({ hits, compact }: { hits: SimilarHit[]; compact?: boolean }) {
  return (
    <ul className="space-y-1.5" data-testid="similar-list">
      {hits.map((h) => (
        <li key={h.id} className="leading-snug">
          <span className={h.level === 'likely' ? 'mr-1.5 rounded-sm bg-danger px-1.5 py-0.5 text-[11px] font-semibold text-white' : 'mr-1.5 rounded-sm bg-warning/20 px-1.5 py-0.5 text-[11px] font-semibold text-ink'}>
            {h.level === 'likely' ? 'Likely the same story' : 'Similar'}
          </span>
          <Link href={`/articles/${h.id}`} className="font-medium text-navy underline" target="_blank">{h.headline}</Link>
          <span className="text-ink-2"> · {STATUS[h.status] ?? h.status}{h.publishedAt ? ` ${day(h.publishedAt)}` : ''}</span>
          {h.url && <> · <a href={`${SITE}${h.url}`} target="_blank" rel="noreferrer" className="text-ink-2 underline">on the site</a></>}
          {!compact && h.shared.length > 0 && <span className="block text-[12px] text-ink-2">In common: {h.shared.join(', ')}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * "Already written?" box: checks the headline (and text, if any) against every story in the
 * newsroom as you type. Shown only when something matches.
 */
export function SimilarStories({ headline, text, language = 'en', excludeId }: { headline: string; text?: string; language?: 'en' | 'hi'; excludeId?: string }) {
  const [hits, setHits] = useState<SimilarHit[]>([]);
  useEffect(() => {
    if (headline.trim().length < 12) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => {
      api<SimilarHit[][]>('/articles/similar', { method: 'POST', body: JSON.stringify({ language, items: [{ headline, text: (text ?? '').slice(0, 3000), excludeId }] }) })
        .then((r) => setHits(r[0] ?? []))
        .catch(() => setHits([]));
    }, 900);
    return () => clearTimeout(t);
  }, [headline, text, language, excludeId]);
  if (!hits.length) return null;
  const likely = hits.some((h) => h.level === 'likely');
  return (
    <div className={`mt-3 border p-3 text-[13px] ${likely ? 'border-danger/60 bg-danger/5' : 'border-warning/60 bg-warning/5'}`} data-testid="similar-stories">
      <p className="mb-2 font-semibold">{likely ? 'This may already be covered — check before writing:' : 'Similar stories already in the newsroom:'}</p>
      <SimilarList hits={hits} />
    </div>
  );
}
