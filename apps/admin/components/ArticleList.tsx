'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, cx } from '@trieagle/ui';
import { PageHeader } from './PageHeader';
import { LangBadge, Notice, Pagination, STATUS_LABEL, StatusBadge, td, th } from './Kit';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface Row {
  id: string;
  language: 'en' | 'hi';
  status: string;
  headline: string;
  wordCount: number;
  isBreaking: boolean;
  isSponsored: boolean;
  updatedAt: string;
  publishedAt: string | null;
  scheduledFor: string | null;
  category: { slug: string; translations: { language: string; name: string }[] };
  author: { id: string; displayName: string };
  reporter: { displayNameEn: string; displayNameHi: string | null } | null;
}
interface ListResponse {
  items: Row[];
  total: number;
  page: number;
  pageSize: number;
  statusCounts: Record<string, number>;
}
interface Cat {
  id: string;
  slug: string;
  name: { en?: string };
}

const TABS = ['ALL', 'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED_FOR_REVISION', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'REJECTED', 'ARCHIVED'];

export function ArticleList({ mine = false }: { mine?: boolean }) {
  const { can } = useAuth();
  const [status, setStatus] = useState('ALL');
  const [language, setLanguage] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [q, setQ] = useState('');
  const [dateField, setDateField] = useState<'published' | 'created' | 'updated'>('published');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: '25' });
  if (status !== 'ALL') params.set('status', status);
  if (language) params.set('language', language);
  if (categoryId) params.set('categoryId', categoryId);
  if (q) params.set('q', q);
  if (mine) params.set('mine', 'true');
  if (from || to) {
    params.set('dateField', dateField);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
  }
  const { data, error, loading, reload } = useApi<ListResponse>(`/articles?${params}`);
  const superAdmin = can('roles.manage');
  // Drafts and rejected stories (never published) can be deleted by editors with the right; the Super Admin may delete any story.
  const deletable = (a: Row) => superAdmin || (can('articles.delete') && ['DRAFT', 'REJECTED'].includes(a.status) && !a.publishedAt);
  const [delErr, setDelErr] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const removeRow = async (a: Row) => {
    const draft = ['DRAFT', 'REJECTED'].includes(a.status);
    if (!window.confirm(`Delete ${draft ? 'the draft' : 'the story'} “${a.headline}” permanently?${a.status === 'PUBLISHED' ? '\n\nIt disappears from the website at once (with its automatic Hindi version).' : ''}\n\nThis cannot be undone.`)) return;
    setDeleting(a.id);
    setDelErr(null);
    try {
      await api(`/articles/${a.id}`, { method: 'DELETE' });
      await reload();
    } catch (e) {
      setDelErr(`“${a.headline}”: ${errorMessage(e)}`);
    } finally {
      setDeleting(null);
    }
  };
  const { data: cats } = useApi<Cat[]>(can('categories.read') ? '/categories' : null);
  const total = data ? Object.values(data.statusCounts).reduce((a, b) => a + b, 0) : 0;
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <>
      <PageHeader
        kicker="Editorial"
        title={mine ? 'My stories' : 'Articles'}
        description={mine ? 'Stories you have written, at every stage.' : 'Every English and Hindi story in the newsroom, by workflow stage.'}
        actions={
          can('articles.create') && (
            <Link href="/articles/new">
              <Button>New story</Button>
            </Link>
          )
        }
      />
      <div className="mb-4 flex flex-wrap gap-1 border-b border-border" role="tablist" aria-label="Status">
        {TABS.map((t) => {
          const n = t === 'ALL' ? total : (data?.statusCounts[t] ?? 0);
          if (t !== 'ALL' && !n && status !== t) return null;
          return (
            <button
              key={t}
              role="tab"
              aria-selected={status === t}
              onClick={() => reset(() => setStatus(t))}
              className={cx('-mb-px border-b-2 px-3 py-2 text-[13px]', status === t ? 'border-navy font-semibold text-ink' : 'border-transparent text-ink-2 hover:text-ink')}
            >
              {t === 'ALL' ? 'All' : STATUS_LABEL[t]} <span className="tabular-nums text-ink-2">{n}</span>
            </button>
          );
        })}
      </div>
      <div className="mb-4 flex flex-wrap gap-3">
        <input
          type="search"
          aria-label="Search headlines"
          placeholder="Search headlines…"
          value={q}
          onChange={(e) => reset(() => setQ(e.target.value))}
          className="h-9 w-72 rounded-sm border border-border bg-paper px-3 text-sm focus:border-navy focus:outline-none"
        />
        <fieldset className="flex flex-wrap items-center gap-2 text-sm" aria-label="Date">
          <select aria-label="Which date" value={dateField} onChange={(e) => reset(() => setDateField(e.target.value as 'published' | 'created' | 'updated'))} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
            <option value="published">Published</option>
            <option value="created">Created</option>
            <option value="updated">Last edited</option>
          </select>
          <label className="flex items-center gap-1">from <input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => reset(() => setFrom(e.target.value))} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm" /></label>
          <label className="flex items-center gap-1">to <input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => reset(() => setTo(e.target.value))} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm" /></label>
          {(from || to) && <button type="button" onClick={() => reset(() => { setFrom(''); setTo(''); })} className="text-[13px] text-navy underline">clear dates</button>}
        </fieldset>
        <select aria-label="Language" value={language} onChange={(e) => reset(() => setLanguage(e.target.value))} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
          <option value="">All languages</option>
          <option value="en">English</option>
          <option value="hi">Hindi</option>
        </select>
        {cats && (
          <select aria-label="Category" value={categoryId} onChange={(e) => reset(() => setCategoryId(e.target.value))} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
            <option value="">All categories</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name.en}
              </option>
            ))}
          </select>
        )}
      </div>
      <Notice>{error ?? delErr}</Notice>
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>Headline</th>
            <th className={th}>Status</th>
            <th className={th}>Section</th>
            <th className={th}>{mine ? 'Words' : 'Author'}</th>
            <th className={th}>Updated</th>
            <th className={th}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody className={cx(loading && 'opacity-60')}>
          {data?.items.map((a) => (
            <tr key={a.id} className="hover:bg-warm">
              <td className={td}>
                <div className="flex items-start gap-2">
                  <LangBadge lang={a.language} />
                  <div className="min-w-0">
                    <Link href={`/articles/${a.id}`} lang={a.language} className="font-serif text-[15.5px] font-semibold leading-snug hover:underline">
                      {a.headline}
                    </Link>
                    <p className="mt-0.5 space-x-2 text-[11.5px] text-ink-2">
                      {a.isBreaking && <span className="font-bold text-brand-red-fg">BREAKING</span>}
                      {a.isSponsored && <span className="font-bold text-gold">SPONSORED</span>}
                      {a.status === 'SCHEDULED' && a.scheduledFor && <span>Publishes {fmtDateTime(a.scheduledFor)}</span>}
                      {a.status === 'PUBLISHED' && a.publishedAt && <span>Published {fmtDateTime(a.publishedAt)}</span>}
                    </p>
                  </div>
                </div>
              </td>
              <td className={td}>
                <StatusBadge status={a.status} />
              </td>
              <td className={td}>{a.category.translations.find((t) => t.language === 'en')?.name ?? a.category.slug}</td>
              <td className={cx(td, 'text-ink-2')}>{mine ? a.wordCount : a.author.displayName}</td>
              <td className={cx(td, 'whitespace-nowrap text-ink-2 tabular-nums')}>{fmtDateTime(a.updatedAt)}</td>
              <td className={cx(td, 'whitespace-nowrap text-right')}>
                {deletable(a) && (
                  <Button size="sm" variant="ghost" className="text-danger" disabled={deleting === a.id} onClick={() => void removeRow(a)} data-testid={`delete-article-${a.id}`} aria-label={`Delete “${a.headline}”`}>
                    {deleting === a.id ? 'Deleting…' : ['DRAFT', 'REJECTED'].includes(a.status) ? 'Delete draft' : 'Delete'}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && data.items.length === 0 && <p className="border-b border-border bg-paper px-3 py-8 text-center text-[13px] text-ink-2">No stories match these filters.</p>}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </>
  );
}
