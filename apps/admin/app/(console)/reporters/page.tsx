'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Select, TextArea, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { DeleteButton } from '@/components/DeleteButton';

interface Reporter {
  id: string;
  slug: string;
  displayNameEn: string;
  displayNameHi: string | null;
  designation: string | null;
  beat: string | null;
  profileType?: string;
  regions?: string[];
  bioEn: string | null;
  bioHi: string | null;
  isActive: boolean;
  userId: string | null;
  user: { id: string; displayName: string; email: string } | null;
  _count: { articles: number };
}

export default function ReportersPage() {
  const { can } = useAuth();
  const { data, reload } = useApi<Reporter[]>('/reporters?includeInactive=true');
  const { data: users } = useApi<{ items: { id: string; displayName: string; email: string }[] }>(can('users.read') ? '/users?pageSize=100&status=ACTIVE' : null);
  const [edit, setEdit] = useState<Reporter | 'new' | null>(null);
  const [hist, setHist] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const r = edit && edit !== 'new' ? edit : null;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = Object.fromEntries(['displayNameEn', 'displayNameHi', 'designation', 'beat', 'bioEn', 'bioHi'].map((k) => [k, f.get(k) || null]));
    body['userId'] = f.get('userId') || null;
    body['profileType'] = f.get('profileType') || 'REPORTER';
    body['regions'] = String(f.get('regions') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (r) body['isActive'] = f.get('isActive') === 'on';
    try {
      await api(r ? `/reporters/${r.id}` : '/reporters', { method: r ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      setEdit(null);
      setMsg(null);
      await reload();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  return (
    <>
      <PageHeader kicker="Editorial" title="Reporters" description="Bylines shown on stories, in English and Hindi. Link a byline to a staff login, or leave it unlinked for contributors." actions={can('reporters.create') && <Button onClick={() => setEdit('new')}>New reporter</Button>} />
      <Notice>{msg}</Notice>
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>Byline</th>
            <th className={th}>Beat</th>
            <th className={th}>Staff login</th>
            <th className={th}>Stories</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {data?.map((x) => (
            <tr key={x.id}>
              <td className={td}>
                <p className="font-medium">
                  {x.displayNameEn} {!x.isActive && <Badge tone="red">inactive</Badge>}
                </p>
                {x.displayNameHi && <p lang="hi" className="text-ink-2">{x.displayNameHi}</p>}
                <p className="text-[12px] text-ink-2">{x.designation}</p>
              </td>
              <td className={td}>
                {x.beat ?? '—'}
                {x.profileType && x.profileType !== 'REPORTER' && <p className="text-[12px] text-ink-2">{x.profileType.toLowerCase()}</p>}
                {x.regions?.length ? <p className="text-[12px] text-ink-2">{x.regions.join(', ')}</p> : null}
              </td>
              <td className={td}>{x.user ? x.user.email : <span className="text-ink-2">Contributor</span>}</td>
              <td className={`${td} tabular-nums`}>{x._count.articles}</td>
              <td className={`${td} text-right`}>
                <button className="mr-3 text-[13px] text-navy hover:underline" onClick={() => setHist(x.id)}>History</button>
                {can('reporters.update') && (
                  <button className="text-[13px] text-navy hover:underline" onClick={() => setEdit(x)}>
                    Edit
                  </button>
                )}
                {can('reporters.delete') && <DeleteButton type="reporter" id={x.id} name={x.displayNameEn} onDeleted={() => void reload()} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Drawer open={Boolean(edit)} title={r ? `Edit ${r.displayNameEn}` : 'New reporter'} onClose={() => setEdit(null)}>
        <form key={r?.id ?? 'new'} onSubmit={save} className="space-y-4">
          <Field label="Byline (English)" name="displayNameEn" defaultValue={r?.displayNameEn} required minLength={2} />
          <div lang="hi">
            <Field label="Byline (Hindi)" name="displayNameHi" defaultValue={r?.displayNameHi ?? ''} />
          </div>
          <Field label="Designation" name="designation" defaultValue={r?.designation ?? ''} placeholder="Senior Correspondent" />
          <Field label="Beat" name="beat" defaultValue={r?.beat ?? ''} placeholder="Courts, Infrastructure…" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Profile" name="profileType" defaultValue={r?.profileType ?? 'REPORTER'}>
              <option value="REPORTER">Reporter</option>
              <option value="EDITOR">Editor</option>
              <option value="PHOTOGRAPHER">Photographer</option>
              <option value="VIDEOGRAPHER">Videographer</option>
              <option value="CONTRIBUTOR">Contributor</option>
            </Select>
            <Field label="Regions covered (comma separated)" name="regions" defaultValue={(r?.regions ?? []).join(', ')} placeholder="Mumbai, Thane" />
          </div>
          <TextArea label="Bio (English)" name="bioEn" defaultValue={r?.bioEn ?? ''} />
          <div lang="hi">
            <TextArea label="Bio (Hindi)" name="bioHi" defaultValue={r?.bioHi ?? ''} />
          </div>
          {users && (
            <Select label="Staff login" name="userId" defaultValue={r?.userId ?? ''}>
              <option value="">None (external contributor)</option>
              {users.items.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName} — {u.email}
                </option>
              ))}
            </Select>
          )}
          {r && (
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" name="isActive" defaultChecked={r.isActive} /> Active byline
            </label>
          )}
          <Button type="submit">Save</Button>
        </form>
      </Drawer>
      <History id={hist} onClose={() => setHist(null)} />
    </>
  );
}

interface Hist {
  reporter: { name: string; beat: string | null; profileType: string; regions: string[] };
  stories: Record<string, number>;
  assignments: Record<string, number>;
  filedOnTime: { onTime: number; total: number } | null;
  recent: { id: string; headline: string; status: string; language: string; updatedAt: string; publishedAt: string | null }[];
}
/** A person's record: stories by status, assignments, deadlines met and latest work. */
function History({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data } = useApi<Hist>(id ? `/reporters/${id}/history` : null);
  const chips = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => <span key={k} className="mr-2 inline-block border border-border px-2 py-0.5 text-[12px]">{k.toLowerCase().replace(/_/g, ' ')}: <strong>{v}</strong></span>);
  return (
    <Drawer open={Boolean(id)} title={data ? `${data.reporter.name} — record` : 'Record'} onClose={onClose} width={620}>
      {data && (
        <div className="space-y-5 text-[13.5px]" data-testid="reporter-history">
          <p className="text-ink-2">{[data.reporter.profileType.toLowerCase(), data.reporter.beat, data.reporter.regions.join(', ')].filter(Boolean).join(' · ')}</p>
          <section><h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider">Stories</h3>{Object.keys(data.stories).length ? chips(data.stories) : <span className="text-ink-2">None yet.</span>}</section>
          <section><h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider">Assignments</h3>{Object.keys(data.assignments).length ? chips(data.assignments) : <span className="text-ink-2">None yet.</span>}
            {data.filedOnTime && <p className="mt-1.5">Filed on time: <strong>{data.filedOnTime.onTime} of {data.filedOnTime.total}</strong></p>}
          </section>
          <section>
            <h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider">Latest work</h3>
            <ul className="divide-y divide-border border border-border">
              {data.recent.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <a href={`/articles/${a.id}`} className="min-w-0 truncate text-navy hover:underline" lang={a.language}>{a.headline}</a>
                  <span className="shrink-0 text-[12px] text-ink-2">{a.status.toLowerCase().replace(/_/g, ' ')}</span>
                </li>
              ))}
              {data.recent.length === 0 && <li className="px-3 py-2 text-ink-2">No stories yet.</li>}
            </ul>
          </section>
        </div>
      )}
    </Drawer>
  );
}
