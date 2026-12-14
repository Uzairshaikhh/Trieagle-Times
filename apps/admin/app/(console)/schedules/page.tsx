'use client';

import { useState, type FormEvent } from 'react';
import { Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, Select, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';
import { DeleteButton } from '@/components/DeleteButton';

interface Schedule { id: string; daysOfWeek: number[]; halfMonthly?: boolean; deadlineTime: string; effectiveFrom: string; effectiveTo: string | null; isActive: boolean; publication: { name: string; language: string }; edition: { name: string } | null; template: { familyKey: string; name: string } | null }
interface Pub { id: string; name: string; language: 'en' | 'hi'; frequency: string; editions: { id: string; name: string; isActive: boolean }[] }
interface Tpl { id: string; familyKey: string; name: string; variants: { language: string }[] }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function SchedulesPage() {
  const { can } = useAuth();
  const manage = can('schedules.manage');
  const { data, reload } = useApi<Schedule[]>('/schedules');
  const { data: pubs } = useApi<Pub[]>(manage ? '/publications' : null);
  const { data: tpls } = useApi<Tpl[]>(manage ? '/templates' : null);
  const [pubId, setPubId] = useState('');
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 7]);
  // Trieagle Times is published twice a month (1–15 and 16–end), so that is the default.
  const [half, setHalf] = useState(true);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const pub = pubs?.find((p) => p.id === pubId);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api('/schedules', { method: 'POST', body: JSON.stringify({ publicationId: pubId, editionId: f.get('editionId'), templateId: f.get('templateId'), daysOfWeek: half ? [] : days, halfMonthly: half, deadlineTime: f.get('deadlineTime'), effectiveFrom: f.get('effectiveFrom'), effectiveTo: f.get('effectiveTo') || null }) });
      setMsg({ tone: 'success', text: 'Schedule saved. Issues are created automatically every morning for the next seven publishing days.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  async function generate() {
    try {
      const r = await api<{ created: string[] }>('/schedules/generate', { method: 'POST', body: JSON.stringify({ days: 16 }) });
      setMsg({ tone: 'success', text: r.created.length ? `${r.created.length} issue(s) created for the coming two weeks.` : 'All scheduled issues for the coming two weeks already exist.' });
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  return (
    <>
      <PageHeader kicker="Newspaper" title="Publication schedules" description="Which editions publish when (twice a month: 1–15 and 16–end, or on chosen weekdays), with which template and page deadline. Draft issues are created automatically a week ahead." actions={manage && can('issues.create') && <Button variant="secondary" onClick={() => void generate()}>Create the coming issues now</Button>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {manage && (
        <form onSubmit={create} className="mb-8 grid max-w-3xl gap-4 border border-border bg-warm p-5 md:grid-cols-2">
          <Select label="Publication" value={pubId} onChange={(e) => setPubId(e.target.value)} required>
            <option value="">Choose…</option>
            {pubs?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select label="Edition" name="editionId" required disabled={!pub}>
            <option value="">Choose…</option>
            {pub?.editions.filter((e) => e.isActive).map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </Select>
          <Select label="Template" name="templateId" required disabled={!pub}>
            <option value="">Choose…</option>
            {tpls?.filter((t) => !pub || t.variants.some((v) => v.language === pub.language)).map((t) => (
              <option key={t.id} value={t.id}>
                {t.familyKey} · {t.name}
              </option>
            ))}
          </Select>
          <Field label="Page deadline (evening before, IST)" name="deadlineTime" type="time" defaultValue="22:30" required />
          <Field label="Starts" name="effectiveFrom" type="date" required />
          <Field label="Ends (optional)" name="effectiveTo" type="date" />
          <fieldset className="md:col-span-2">
            <legend className="mb-1 text-[13px] font-medium">How often</legend>
            <div className="mb-2 flex flex-wrap gap-4 text-[13px]">
              <label className="flex items-center gap-1.5"><input type="radio" name="cadence" checked={half} onChange={() => setHalf(true)} data-testid="cadence-half" /> Twice a month: 1–15 and 16–end of the month</label>
              <label className="flex items-center gap-1.5"><input type="radio" name="cadence" checked={!half} onChange={() => setHalf(false)} /> On chosen days of the week</label>
            </div>
            {!half && <div className="flex flex-wrap gap-3 text-[13px]">
              {DAYS.map((d, i) => (
                <label key={d} className="flex items-center gap-1">
                  <input type="checkbox" checked={days.includes(i + 1)} onChange={(e) => setDays((cur) => (e.target.checked ? [...cur, i + 1] : cur.filter((x) => x !== i + 1)))} /> {d}
                </label>
              ))}
            </div>}
          </fieldset>
          <div className="md:col-span-2">
            <Button type="submit" disabled={!pubId || (!half && !days.length)}>
              Save schedule
            </Button>
          </div>
        </form>
      )}
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Publication</th>
            <th className={th}>Edition</th>
            <th className={th}>Days</th>
            <th className={th}>Deadline</th>
            <th className={th}>Template</th>
            <th className={th}>From</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {data?.map((s) => (
            <tr key={s.id}>
              <td className={td}>{s.publication.name}</td>
              <td className={td}>{s.edition?.name ?? '—'}</td>
              <td className={td}>{s.halfMonthly ? 'Twice a month (1–15, 16–end)' : s.daysOfWeek.map((d) => DAYS[d - 1]).join(', ')}</td>
              <td className={td}>{s.deadlineTime}</td>
              <td className={td}>{s.template ? `${s.template.familyKey} ${s.template.name}` : '—'}</td>
              <td className={td}>
                {s.effectiveFrom.slice(0, 10)}
                {s.effectiveTo ? ` → ${s.effectiveTo.slice(0, 10)}` : ''}
              </td>
              <td className={td}>{can('schedules.manage') && <DeleteButton type="schedule" id={s.id} name={`${s.publication.name} ${s.edition?.name ?? ''}`.trim()} warn="Issues already created stay." onDeleted={() => void reload()} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && data.length === 0 && <p className="mt-4 text-[14px] text-ink-2">No schedules yet.</p>}
    </>
  );
}
