'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Button, Field } from '@trieagle/ui';
import { ISSUE_MAX_PAGES, defaultPeriodEnd, halfMonthOf, periodLabel } from '@trieagle/shared';
import { PageHeader } from '@/components/PageHeader';
import { LangBadge, Notice, Select, StatusBadge, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';
import { DeleteButton } from '@/components/DeleteButton';

interface Pub { id: string; name: string; language: 'en' | 'hi'; frequency: string; editions: { id: string; name: string; isActive: boolean }[] }
interface Tpl { id: string; familyKey: string; name: string; category: string; description: string; pageCount?: number; page?: { widthMm: number; heightMm: number } | null; variants: { id: string; language: string; version: number }[] }
interface Issue { id: string; language: string; issueDate: string; periodEnd?: string | null; issueNumber: number; status: string; pageCount: number; edition: { name: string }; publication: { name: string }; templateVersion: { version: number; template: { familyKey: string; name: string } } | null; updatedAt: string }

const tomorrow = () => new Date(Date.now() + 86400000 + 330 * 60000).toISOString().slice(0, 10);

export default function IssuesPage() {
  return (
    <Suspense>
      <Issues />
    </Suspense>
  );
}

function Issues() {
  const { can } = useAuth();
  const router = useRouter();
  const preset = useSearchParams().get('template') ?? '';
  const { data: issues, reload: reloadIssues } = useApi<Issue[]>('/newspapers');
  const [tplId, setTplId] = useState('');
  const [special, setSpecial] = useState(false);
  // Each issue covers a range of dates: by default the half-month (1–15 or 16–end) around tomorrow.
  const [from, setFrom] = useState(() => halfMonthOf(tomorrow()).start);
  const [to, setTo] = useState(() => halfMonthOf(tomorrow()).end);
  const { data: pubs, reload: reloadPubs } = useApi<Pub[]>(can('issues.create') ? '/publications' : null);
  const { data: tpls } = useApi<Tpl[]>(can('issues.create') ? '/templates' : null);
  const [creating, setCreating] = useState(Boolean(preset));
  const [pubId, setPubId] = useState('');
  const [editionId, setEditionId] = useState('');
  const [edMsg, setEdMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const pub = pubs?.find((p) => p.id === pubId);
  const noEditions = Boolean(pub && !pub.editions.some((e) => e.isActive));

  /** Adds the first edition without leaving the form, then selects it. */
  async function addEdition(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pub) return;
    const f = new FormData(e.currentTarget);
    setEdMsg(null);
    try {
      const ed = await api<{ id: string }>('/editions', { method: 'POST', body: JSON.stringify({ publicationId: pub.id, slug: f.get('slug'), name: f.get('name'), type: 'CITY', city: f.get('city') || undefined, state: f.get('state') || undefined }) });
      await reloadPubs();
      setEditionId(ed.id);
    } catch (err) {
      setEdMsg(errorMessage(err));
    }
  }
  const usable = tpls?.filter((t) => !pub || t.variants.some((v) => v.language === pub.language)) ?? [];
  const chosen = usable.find((t) => t.id === (tplId || preset));

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setMsg(null);
    try {
      const n = await api<{ id: string }>('/newspapers', {
        method: 'POST',
        body: JSON.stringify({ publicationId: pubId, editionId: f.get('editionId'), issueDate: from, periodEnd: to, templateId: f.get('templateId'), pageCount: Number(f.get('pageCount')) || undefined, isSpecialEdition: f.get('special') === 'on', title: f.get('special') === 'on' ? String(f.get('title') || '') || null : null, ...(f.get('issueNumber') ? { issueNumber: Number(f.get('issueNumber')) } : {}), ...(f.get('volumeNumber') ? { volumeNumber: Number(f.get('volumeNumber')) } : {}) }),
      });
      router.push(`/issues/${n.id}`);
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  return (
    <>
      <PageHeader
        kicker="Newspaper"
        title="Issues"
        description="Each issue is one edition for a range of dates (usually 1–15 or 16–end of the month), built from a template in the publication's language. Open an issue to design its pages."
        actions={can('issues.create') && <Button onClick={() => setCreating((v) => !v)}>{creating ? 'Close' : 'New issue'}</Button>}
      />
      {creating && (
        <form onSubmit={create} className="mb-8 grid max-w-3xl gap-4 border border-border bg-warm p-5 md:grid-cols-2">
          <Select label="Publication" value={pubId} onChange={(e) => { setPubId(e.target.value); setEditionId(''); }} required>
            <option value="">Choose…</option>
            {pubs?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}{p.editions.some((e) => e.isActive) ? '' : ' (no editions yet)'}
              </option>
            ))}
          </Select>
          <Select label="Edition" name="editionId" required disabled={!pub || noEditions} value={editionId} onChange={(e) => setEditionId(e.target.value)}>
            <option value="">{noEditions ? 'No editions yet — add one below' : 'Choose…'}</option>
            {pub?.editions.filter((e) => e.isActive).map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </Select>
          <div className="md:col-span-2" data-testid="issue-period">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Covers from" name="issueDate" type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value) setTo(defaultPeriodEnd(e.target.value)); }} required />
              <Field label="Covers to" name="periodEnd" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
              <span className="text-ink-2">Quick choice:</span>
              {from && [1, 16].map((d) => {
                const start = `${from.slice(0, 8)}${d === 1 ? '01' : '16'}`;
                return (
                  <button key={d} type="button" className="rounded border border-border bg-white px-2 py-1 hover:border-navy" onClick={() => { setFrom(start); setTo(defaultPeriodEnd(start)); }}>
                    {periodLabel(start, defaultPeriodEnd(start), 'en')}
                  </button>
                );
              })}
              {from && to && <span className="ml-auto font-medium">Printed on the paper as: {periodLabel(from, to, 'en')}</span>}
            </div>
          </div>
          <p className="self-end pb-2 text-[13px] md:col-span-2" data-testid="issue-language">
            Language: <strong>{pub ? (pub.language === 'hi' ? 'Hindi (हिंदी)' : 'English') : '—'}</strong> <span className="text-ink-2">· E-newspapers are made in English or Hindi only; each language has its own issues, pages and PDF.</span>
          </p>
          <Select label="Template" name="templateId" required disabled={!pub} defaultValue={preset} key={`${pubId}-${preset}`} onChange={(e) => setTplId(e.target.value)}>
            <option value="">Choose…</option>
            {usable.map((t) => (
              <option key={t.id} value={t.id}>
                {t.familyKey} · {t.name}
              </option>
            ))}
          </Select>
          <Field label="Number of pages" name="pageCount" type="number" min={1} max={ISSUE_MAX_PAGES} key={`pc-${tplId}`} defaultValue={chosen?.pageCount ?? 4} required hint={`Any number up to ${ISSUE_MAX_PAGES}. Front and back pages use the design’s front and back; pages between repeat its inside designs.${chosen?.page ? ` Size: ${chosen.page.widthMm} × ${chosen.page.heightMm} mm (from the design).` : ''}`} />
          <div className="flex flex-col gap-1.5 text-[13px]">
            <label className="flex items-center gap-2 font-medium"><input type="checkbox" name="special" checked={special} onChange={(e) => setSpecial(e.target.checked)} /> Special edition</label>
            {special && <input name="title" placeholder="Special edition name, e.g. Diwali Special" maxLength={120} className="h-10 border border-border px-3" />}
          </div>
          <Field label="Issue number" name="issueNumber" type="number" min={1} hint="Leave empty for the next number in this edition" />
          <Field label="Volume" name="volumeNumber" type="number" min={1} />
          {msg && (
            <div className="md:col-span-2">
              <Notice>{msg}</Notice>
            </div>
          )}
          <div className="md:col-span-2">
            <Button type="submit" disabled={!pubId}>
              Create issue
            </Button>
          </div>
        </form>
      )}
      {creating && noEditions && pub && (
        <div className="-mt-4 mb-8 max-w-3xl border border-t-0 border-border bg-paper p-5" data-testid="quick-edition">
          <p className="text-[14px] font-semibold">“{pub.name}” has no editions yet.</p>
          <p className="mt-1 text-[13px] text-ink-2">An edition is the city or region this newspaper is printed for (for example Mumbai). Add the first one here; more can be added later under Editions.</p>
          {can('editions.create') ? (
            <form onSubmit={addEdition} className="mt-4 grid gap-3 md:grid-cols-4" lang={pub.language}>
              <Field label="Edition name" name="name" required placeholder={pub.language === 'hi' ? 'मुंबई' : 'Mumbai'} />
              <Field label="Web address (slug)" name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="mumbai" hint="small English letters, numbers, hyphens" />
              <Field label="City" name="city" placeholder="Mumbai" />
              <Field label="State" name="state" placeholder="Maharashtra" />
              {edMsg && (
                <div className="md:col-span-4">
                  <Notice>{edMsg}</Notice>
                </div>
              )}
              <div className="md:col-span-4">
                <Button type="submit" variant="secondary">Add edition and use it</Button>
              </div>
            </form>
          ) : (
            <p className="mt-3 text-[13px]">Ask a Super Admin to add an edition under <Link className="text-navy underline" href="/editions">Editions</Link>.</p>
          )}
        </div>
      )}
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Date</th>
            <th className={th}>Edition</th>
            <th className={th}>No.</th>
            <th className={th}>Template</th>
            <th className={th}>Status</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {issues?.map((n) => (
            <tr key={n.id}>
              <td className={td}>{periodLabel(n.issueDate, n.periodEnd, 'en')}</td>
              <td className={td}>
                {n.edition.name} <LangBadge lang={n.language} />
                <div className="text-[12px] text-ink-2">{n.publication.name}</div>
              </td>
              <td className={td}>{n.issueNumber}</td>
              <td className={td}>{n.templateVersion ? `${n.templateVersion.template.familyKey} v${n.templateVersion.version}` : '—'}</td>
              <td className={td}>
                <StatusBadge status={n.status} />
              </td>
              <td className={td}>
                <Link className="font-medium text-navy hover:underline" href={`/issues/${n.id}`}>
                  Open
                </Link>{' '}
                {(can('issues.archive') || can('issues.approve')) && <DeleteButton type="issue" id={n.id} name={`${n.edition.name} — ${periodLabel(n.issueDate, n.periodEnd, 'en')}`} warn="All its pages, versions and PDFs are deleted too." onDeleted={() => void reloadIssues()} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {issues && issues.length === 0 && <p className="mt-6 text-[14px] text-ink-2">No issues yet.</p>}
    </>
  );
}
