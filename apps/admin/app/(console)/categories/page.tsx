'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

interface Sub {
  id: string;
  slug: string;
  isActive: boolean;
  articleCount: number;
  name: { en?: string; hi?: string };
}
interface Cat extends Omit<Sub, 'name'> {
  sortOrder: number;
  name: { en?: string; hi?: string };
  description: { en?: string | null; hi?: string | null };
  subcategories: Sub[];
}

export default function CategoriesPage() {
  const { can } = useAuth();
  const { data, error, reload } = useApi<Cat[]>('/categories');
  const [edit, setEdit] = useState<Cat | 'new' | null>(null);
  const [subFor, setSubFor] = useState<Cat | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setMsg(null);
    try {
      await fn();
      await reload();
      return true;
    } catch (e) {
      setMsg(errorMessage(e));
      return false;
    }
  };

  async function saveCat(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      name: { en: f.get('nameEn'), hi: f.get('nameHi') },
      description: { en: f.get('descEn') || undefined, hi: f.get('descHi') || undefined },
      sortOrder: Number(f.get('sortOrder') || 0),
    };
    const ok = await run(() =>
      edit === 'new'
        ? api('/categories', { method: 'POST', body: JSON.stringify({ ...body, slug: f.get('slug') }) })
        : api(`/categories/${(edit as Cat).id}`, { method: 'PATCH', body: JSON.stringify({ ...body, isActive: f.get('isActive') === 'on' }) }),
    );
    if (ok) setEdit(null);
  }

  async function addSub(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!subFor) return;
    const f = new FormData(e.currentTarget);
    if (await run(() => api(`/categories/${subFor.id}/subcategories`, { method: 'POST', body: JSON.stringify({ slug: f.get('slug'), name: { en: f.get('nameEn'), hi: f.get('nameHi') } }) })))
      setSubFor(null);
  }

  const c = edit && edit !== 'new' ? edit : null;
  return (
    <>
      <PageHeader kicker="Editorial" title="Categories" description="Sections and subsections, named in English and Hindi. Sections in use can be deactivated but not deleted." actions={can('categories.create') && <Button onClick={() => setEdit('new')}>New section</Button>} />
      <Notice>{error ?? msg}</Notice>
      <ul className="divide-y divide-border border-y border-border bg-paper">
        {data?.map((cat) => (
          <li key={cat.id} className="px-4 py-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-serif text-[17px] font-semibold">
                  {cat.name.en} <span lang="hi" className="font-normal text-ink-2">· {cat.name.hi}</span> {!cat.isActive && <Badge tone="red">inactive</Badge>}
                </p>
                <p className="text-[12px] text-ink-2">
                  /{cat.slug} · {cat.articleCount} articles
                </p>
                {cat.subcategories.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {cat.subcategories.map((s) => (
                      <li key={s.id} className="inline-flex items-center gap-1.5 border border-border px-2 py-0.5 text-[12.5px]">
                        {s.name.en} <span lang="hi" className="text-ink-2">{s.name.hi}</span>
                        {can('categories.update') && (
                          <button
                            className="text-[11px] text-ink-2 hover:text-ink"
                            onClick={() => void run(() => api(`/subcategories/${s.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !s.isActive }) }))}
                          >
                            {s.isActive ? 'disable' : 'enable'}
                          </button>
                        )}
                        {can('categories.delete') && s.articleCount === 0 && (
                          <button aria-label={`Delete ${s.name.en}`} className="text-[11px] text-danger" onClick={() => window.confirm(`Delete subsection ${s.name.en}?`) && void run(() => api(`/subcategories/${s.id}`, { method: 'DELETE' }))}>
                            ×
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex shrink-0 gap-3 text-[13px]">
                {can('categories.create') && (
                  <button className="text-navy hover:underline" onClick={() => setSubFor(cat)}>
                    Add subsection
                  </button>
                )}
                {can('categories.update') && (
                  <button className="text-navy hover:underline" onClick={() => setEdit(cat)}>
                    Edit
                  </button>
                )}
                {can('categories.delete') && cat.articleCount === 0 && (
                  <button className="text-danger hover:underline" onClick={() => window.confirm(`Delete section ${cat.name.en}?`) && void run(() => api(`/categories/${cat.id}`, { method: 'DELETE' }))}>
                    Delete
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>

      <Drawer open={Boolean(edit)} title={edit === 'new' ? 'New section' : `Edit ${c?.name.en ?? ''}`} onClose={() => setEdit(null)}>
        <form key={c?.id ?? 'new'} onSubmit={saveCat} className="space-y-4">
          {edit === 'new' && <Field label="Slug (URL)" name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" hint="Lower-case letters, numbers and hyphens, e.g. education" />}
          <Field label="Name (English)" name="nameEn" defaultValue={c?.name.en} required />
          <div lang="hi">
            <Field label="Name (Hindi)" name="nameHi" defaultValue={c?.name.hi} required />
          </div>
          <Field label="Description (English)" name="descEn" defaultValue={c?.description.en ?? ''} />
          <div lang="hi">
            <Field label="Description (Hindi)" name="descHi" defaultValue={c?.description.hi ?? ''} />
          </div>
          <Field label="Sort order" name="sortOrder" type="number" min={0} defaultValue={c?.sortOrder ?? 0} />
          {c && (
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" name="isActive" defaultChecked={c.isActive} /> Active (available for new stories)
            </label>
          )}
          <Button type="submit">Save</Button>
        </form>
      </Drawer>

      <Drawer open={Boolean(subFor)} title={`New subsection in ${subFor?.name.en ?? ''}`} onClose={() => setSubFor(null)}>
        <form onSubmit={addSub} className="space-y-4">
          <Field label="Slug (URL)" name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" />
          <Field label="Name (English)" name="nameEn" required />
          <div lang="hi">
            <Field label="Name (Hindi)" name="nameHi" required />
          </div>
          <Button type="submit">Add subsection</Button>
        </form>
      </Drawer>
    </>
  );
}
