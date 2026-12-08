'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Select, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { DeleteButton } from '@/components/DeleteButton';

interface Edition { id: string; slug: string; name: string; type: string; city: string | null; region: string | null; state: string | null; isActive: boolean; sortOrder: number }
interface Pub { id: string; slug: string; name: string; language: 'en' | 'hi'; frequency: string; editions: Edition[] }

export default function EditionsPage() {
  const { can } = useAuth();
  const { data, reload } = useApi<Pub[]>('/publications');
  const [edit, setEdit] = useState<{ pub: Pub; e?: Edition } | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!edit) return;
    const f = new FormData(ev.currentTarget);
    const body: Record<string, unknown> = { name: f.get('name'), type: f.get('type'), city: f.get('city'), region: f.get('region'), state: f.get('state'), sortOrder: Number(f.get('sortOrder') || 0) };
    try {
      if (edit.e) await api(`/editions/${edit.e.id}`, { method: 'PATCH', body: JSON.stringify({ ...body, isActive: f.get('isActive') === 'on' }) });
      else await api('/editions', { method: 'POST', body: JSON.stringify({ ...body, publicationId: edit.pub.id, slug: f.get('slug') }) });
      setEdit(null);
      setMsg({ tone: 'success', text: 'Edition saved.' });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }

  return (
    <>
      <PageHeader kicker="Newspaper" title="Editions" description="City and regional editions of each publication. Hindi and English publications have their own editions." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="space-y-10">
        {data?.map((p) => (
          <section key={p.id}>
            <div className="mb-3 flex items-end justify-between border-b-2 border-ink pb-2">
              <h2 className="font-serif text-[20px] font-semibold">{p.name}</h2>
              {can('editions.create') && (
                <Button size="sm" variant="secondary" onClick={() => setEdit({ pub: p })}>
                  Add edition
                </Button>
              )}
            </div>
            {p.editions.length === 0 ? (
              <p className="text-[13px] text-ink-2">No editions yet.</p>
            ) : (
              <table className="w-full border-collapse bg-paper">
                <thead>
                  <tr>
                    <th className={th}>Edition</th>
                    <th className={th}>Type</th>
                    <th className={th}>Area</th>
                    <th className={th} />
                  </tr>
                </thead>
                <tbody>
                  {p.editions.map((e) => (
                    <tr key={e.id}>
                      <td className={td} lang={p.language}>
                        <span className="font-medium">{e.name}</span> <span className="text-[12px] text-ink-2">/{e.slug}</span> {!e.isActive && <Badge tone="red">inactive</Badge>}
                      </td>
                      <td className={td}>{e.type.toLowerCase()}</td>
                      <td className={td}>{[e.city, e.region, e.state].filter(Boolean).join(', ') || '—'}</td>
                      <td className={`${td} text-right`}>
                        {can('editions.update') && (
                          <button className="text-[13px] text-navy hover:underline" onClick={() => setEdit({ pub: p, e })}>
                            Edit
                          </button>
                        )}
                        {can('editions.delete') && <DeleteButton type="edition" id={e.id} name={e.name} onDeleted={() => void reload()} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        ))}
      </div>
      <Drawer open={Boolean(edit)} title={edit?.e ? `Edit ${edit.e.name}` : `New edition — ${edit?.pub.name ?? ''}`} onClose={() => setEdit(null)}>
        {edit && (
          <form key={edit.e?.id ?? edit.pub.id} onSubmit={save} className="space-y-4" lang={edit.pub.language}>
            {!edit.e && <Field label="Slug (URL)" name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" hint="e.g. mumbai, pune, marathwada" />}
            <Field label="Name" name="name" defaultValue={edit.e?.name} required />
            <Select label="Type" name="type" defaultValue={edit.e?.type ?? 'CITY'}>
              <option value="CITY">City</option>
              <option value="REGIONAL">Regional</option>
              <option value="NATIONAL">National</option>
              <option value="SPECIAL">Special</option>
            </Select>
            <div className="grid grid-cols-3 gap-3">
              <Field label="City" name="city" defaultValue={edit.e?.city ?? ''} />
              <Field label="Region" name="region" defaultValue={edit.e?.region ?? ''} />
              <Field label="State" name="state" defaultValue={edit.e?.state ?? ''} />
            </div>
            <Field label="Sort order" name="sortOrder" type="number" min={0} defaultValue={edit.e?.sortOrder ?? 0} />
            {edit.e && (
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" name="isActive" defaultChecked={edit.e.isActive} /> Active
              </label>
            )}
            <Button type="submit">Save</Button>
          </form>
        )}
      </Drawer>
    </>
  );
}
