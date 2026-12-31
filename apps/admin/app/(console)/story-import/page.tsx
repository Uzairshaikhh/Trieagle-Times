'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { SimilarList, type SimilarHit } from '@/components/SimilarStories';

/** One prepared story (newsroom-feed file). Everything is filed as a DRAFT for the desk to review. */
interface Prepared {
  code?: string;
  category: string;
  headline: string;
  subheadline?: string | null;
  summary?: string | null;
  body: { type: 'doc'; content: unknown[] };
  slug?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  tags?: string[];
  isFeatured?: boolean;
  isBreaking?: boolean;
  incidentDate?: string | null;
  editorialNotes?: string | null;
}
type RowState = { state: 'waiting' | 'working' | 'done' | 'skipped' | 'failed'; text?: string; id?: string };

/** Plain text of a story body (ProseMirror JSON), for the repeat check. */
const plain = (n: unknown): string => {
  const x = n as { text?: string; content?: unknown[] } | null;
  return x ? (x.text ?? '') + (x.content ?? []).map(plain).join(' ') : '';
};

/** This page's own checks (plain errors) keep their message; server errors use the shared wording. */
const why = (e: unknown) => (e instanceof Error && e.constructor === Error ? e.message : errorMessage(e));

function validate(raw: unknown): Prepared[] {
  if (!Array.isArray(raw)) throw new Error('The file must contain a list of stories.');
  return raw.map((r, i) => {
    const x = r as Prepared;
    if (!x || typeof x.headline !== 'string' || typeof x.category !== 'string' || x.body?.type !== 'doc') throw new Error(`Story ${i + 1} is missing its headline, section or text.`);
    return x;
  });
}

/**
 * Import prepared stories (e.g. a newsroom-feed batch) as DRAFTS under the signed-in user. Nothing
 * is published: each story then goes through the normal desk review, photos and approval.
 * Stories whose headline already exists are skipped, so importing the same file twice is safe.
 */
export default function StoryImportPage() {
  const { can } = useAuth();
  const [items, setItems] = useState<Prepared[] | null>(null);
  const [rows, setRows] = useState<RowState[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Possible repeats per story; stories that are likely already covered are left out unless ticked.
  const [similar, setSimilar] = useState<SimilarHit[][]>([]);
  const [anyway, setAnyway] = useState<Set<number>>(new Set());
  const set = (i: number, s: RowState) => setRows((cur) => cur.map((r, k) => (k === i ? s : r)));

  async function load(file: File) {
    setErr(null);
    try {
      const list = validate(JSON.parse(await file.text()));
      setItems(list);
      setRows(list.map(() => ({ state: 'waiting' })));
      setAnyway(new Set());
      setSimilar([]);
      api<SimilarHit[][]>('/articles/similar', { method: 'POST', body: JSON.stringify({ language: 'en', items: list.map((x) => ({ headline: x.headline.slice(0, 300), text: [x.subheadline, x.summary, plain(x.body)].filter(Boolean).join('\n').slice(0, 3000) })) }) })
        .then(setSimilar)
        .catch(() => setSimilar([]));
    } catch (e) {
      setItems(null);
      setErr(e instanceof SyntaxError ? 'This is not a valid story file (JSON).' : why(e));
    }
  }

  async function run() {
    if (!items) return;
    setBusy(true);
    setErr(null);
    try {
      const cats = Object.fromEntries((await api<{ slug: string; id: string }[]>('/categories')).map((c) => [c.slug, c.id]));
      const tagCache = new Map<string, string>();
      const tagId = async (name: string) => {
        const key = name.toLowerCase();
        if (tagCache.has(key)) return tagCache.get(key)!;
        const found = (await api<{ items: { id: string; name: string }[] }>(`/tags?language=en&pageSize=50&q=${encodeURIComponent(name)}`)).items.find((t) => t.name.toLowerCase() === key);
        const id = found?.id ?? (await api<{ id: string }>('/tags', { method: 'POST', body: JSON.stringify({ language: 'en', name }) })).id;
        tagCache.set(key, id);
        return id;
      };
      for (const [i, s] of items.entries()) {
        if (similar[i]?.some((h) => h.level === 'likely') && !anyway.has(i)) {
          set(i, { state: 'skipped', text: 'Left out: likely already covered (tick “Import anyway” to add it)' });
          continue;
        }
        set(i, { state: 'working' });
        try {
          const categoryId = cats[s.category];
          if (!categoryId) throw new Error(`No section called “${s.category}”`);
          const same = (await api<{ items: { id: string; headline: string }[] }>(`/articles?language=en&q=${encodeURIComponent(s.headline.slice(0, 100))}`)).items.find((a) => a.headline.trim().toLowerCase() === s.headline.trim().toLowerCase());
          if (same) {
            set(i, { state: 'skipped', text: 'Already in the newsroom', id: same.id });
            continue;
          }
          const tagIds: string[] = [];
          for (const t of (s.tags ?? []).slice(0, 20)) tagIds.push(await tagId(t.slice(0, 60)));
          const a = await api<{ id: string; version: number }>('/articles', { method: 'POST', body: JSON.stringify({ language: 'en', headline: s.headline, categoryId }) });
          await api(`/articles/${a.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              expectedVersion: a.version,
              subheadline: s.subheadline ?? null,
              summary: s.summary ?? null,
              body: s.body,
              ...(s.slug ? { slug: s.slug } : {}),
              seoTitle: s.seoTitle ?? null,
              seoDescription: s.seoDescription ?? null,
              editorialNotes: s.editorialNotes ?? null,
              isFeatured: Boolean(s.isFeatured),
              isBreaking: Boolean(s.isBreaking),
              isSponsored: false,
              incidentDate: s.incidentDate ?? null,
              tagIds,
              changeSummary: 'Imported as a draft for editorial review',
            }),
          });
          set(i, { state: 'done', text: 'Draft created', id: a.id });
        } catch (e) {
          set(i, { state: 'failed', text: why(e) });
        }
      }
    } catch (e) {
      setErr(why(e));
    } finally {
      setBusy(false);
    }
  }

  if (!can('articles.create')) return <Notice>You do not have permission to create stories.</Notice>;
  const done = rows.filter((r) => r.state === 'done').length;
  const finished = rows.length > 0 && rows.every((r) => r.state !== 'waiting' && r.state !== 'working');
  return (
    <>
      <PageHeader kicker="Editorial" title="Import stories" description="Load a prepared story file (for example a newsroom-feed batch). Every story is created as a DRAFT in its section, with its summary, sub-heading, tags, SEO fields, incident date and internal editorial notes. Nothing is published: add photos, review and approve as usual." />
      {err && <Notice>{err}</Notice>}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 border border-border bg-white px-3 py-2 text-[13.5px] font-medium hover:border-navy">
          Choose story file (.json)
          <input type="file" accept="application/json,.json" className="sr-only" data-testid="import-file" onChange={(e) => e.target.files?.[0] && void load(e.target.files[0])} disabled={busy} />
        </label>
        {items && !finished && (
          <Button onClick={() => void run()} disabled={busy} data-testid="import-run">
            {busy ? 'Creating drafts…' : `Create ${items.length} draft${items.length === 1 ? '' : 's'}`}
          </Button>
        )}
        {finished && <span className="text-[13.5px]" data-testid="import-summary">{done} draft(s) created. Skipped stories were already in the newsroom or likely already covered.</span>}
      </div>
      {items && (
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={th}>Section</th>
              <th className={th}>Headline</th>
              <th className={th}>Incident date</th>
              <th className={th}>Already covered?</th>
              <th className={th}>Result</th>
            </tr>
          </thead>
          <tbody>
            {items.map((s, i) => {
              const r = rows[i] ?? { state: 'waiting' };
              return (
                <tr key={i} data-testid="import-row">
                  <td className={td}>{s.category}</td>
                  <td className={td}>{s.headline}</td>
                  <td className={td}>{s.incidentDate ?? '—'}</td>
                  <td className={cx(td, 'min-w-[280px] text-[12.5px]')} data-testid="import-similar">
                    {similar[i]?.length ? (
                      <>
                        <SimilarList hits={similar[i]!} compact />
                        {similar[i]!.some((h) => h.level === 'likely') && r.state === 'waiting' && (
                          <label className="mt-1 flex items-center gap-1.5 text-[12px]">
                            <input type="checkbox" checked={anyway.has(i)} onChange={(e) => setAnyway((cur) => { const n = new Set(cur); if (e.target.checked) n.add(i); else n.delete(i); return n; })} data-testid="import-anyway" />
                            Import anyway
                          </label>
                        )}
                      </>
                    ) : similar.length ? <span className="text-ink-2">No</span> : '…'}
                  </td>
                  <td className={cx(td, r.state === 'failed' && 'text-danger', r.state === 'done' && 'text-success')}>
                    {r.state === 'waiting' ? 'Ready' : r.state === 'working' ? 'Working…' : r.text}
                    {r.id && (
                      <>
                        {' · '}
                        <Link className="text-navy underline" href={`/articles/${r.id}`}>Open</Link>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
