'use client';

import { useState, type FormEvent } from 'react';
import { Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, Pagination, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

interface Tag {
  id: string;
  language: 'en' | 'hi';
  name: string;
  slug: string;
  articleCount: number;
}

export default function TagsPage() {
  const { can } = useAuth();
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, reload } = useApi<{ items: Tag[]; total: number; page: number; pageSize: number }>(`/tags?language=${language}&page=${page}&pageSize=50${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  const [msg, setMsg] = useState<string | null>(null);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      await api('/tags', { method: 'POST', body: JSON.stringify({ language, name: new FormData(form).get('name') }) });
      form.reset();
      setMsg(null);
      await reload();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  async function rename(t: Tag) {
    const name = window.prompt('Rename tag', t.name);
    if (!name || name === t.name) return;
    try {
      await api(`/tags/${t.id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
      await reload();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  async function remove(t: Tag) {
    if (!window.confirm(`Delete “${t.name}”? It will be removed from ${t.articleCount} stories.`)) return;
    await api(`/tags/${t.id}`, { method: 'DELETE' });
    await reload();
  }

  return (
    <>
      <PageHeader kicker="Editorial" title="Tags" description="Tags are language-specific: Hindi stories use Hindi tags, English stories use English tags." />
      <Notice>{msg}</Notice>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Language" className="flex border border-border">
          {(['en', 'hi'] as const).map((l) => (
            <button key={l} role="tab" aria-selected={language === l} onClick={() => { setLanguage(l); setPage(1); }} className={cx('px-3 py-1.5 text-[13px]', language === l ? 'bg-navy-solid text-white' : 'bg-paper')}>
              {l === 'en' ? 'English' : 'हिन्दी'}
            </button>
          ))}
        </div>
        <input type="search" aria-label="Search tags" placeholder="Search…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="h-9 w-60 rounded-sm border border-border bg-paper px-3 text-sm" lang={language} />
        {can('tags.create') && (
          <form onSubmit={create} className="ml-auto flex gap-2" lang={language}>
            <input name="name" aria-label="New tag name" required maxLength={60} placeholder={language === 'hi' ? 'नया टैग' : 'New tag'} className="h-9 w-56 rounded-sm border border-border bg-paper px-3 text-sm" />
            <Button size="sm" type="submit">
              Add
            </Button>
          </form>
        )}
      </div>
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>Tag</th>
            <th className={th}>Slug</th>
            <th className={th}>Stories</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {data?.items.map((t) => (
            <tr key={t.id}>
              <td className={td} lang={t.language}>
                {t.name}
              </td>
              <td className={cx(td, 'text-ink-2')} lang={t.language}>
                {t.slug}
              </td>
              <td className={cx(td, 'tabular-nums')}>{t.articleCount}</td>
              <td className={cx(td, 'space-x-3 text-right text-[13px]')}>
                {can('tags.update') && <button className="text-navy hover:underline" onClick={() => void rename(t)}>Rename</button>}
                {can('tags.delete') && <button className="text-danger hover:underline" onClick={() => void remove(t)}>Delete</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </>
  );
}
