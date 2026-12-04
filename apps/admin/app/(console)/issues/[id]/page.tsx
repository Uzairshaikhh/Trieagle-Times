'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { PrintPanel } from '@/components/PrintPanel';
import { IssueWorkflowPanel, type Workflow } from '@/components/IssueWorkflowPanel';
import { PageDesignPanel } from '@/components/PageDesignPanel';
import { Notice, Select, StatusBadge } from '@/components/Kit';
import { PageCanvas, pageProblems, usePageLayout } from '@/components/designer/PageCanvas';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { DPage } from '@/lib/designer';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Issue { id: string; editionId?: string; language: string; issueDate: string; issueNumber: number; status: string; editable: boolean; pageCount: number; edition: { name: string }; publication: { name: string }; templateVersion: { version: number; template: { familyKey: string; name: string } } | null; pages: { pageNumber: number; role: string; revision: number }[] }
interface Ads { bookings: { id: string; bookingNumber: string; advertiser: string; pageNumber: number | null; placement: string | null; widthColumns: number | null; heightCm: number | null; status: string; hasApprovedCreative: boolean; placedIn: string | null }[]; zones: { id: string; name: string; pageNumber: number; widthMm: number; heightMm: number; placement: string; bookingId: string | null }[] }
interface UserLite { id: string; displayName: string; status: string; roles: { key: string }[] }

const ROLE: Record<string, string> = { FRONT: 'Front page', NATIONAL_STATE: 'National & State', CITY_REGIONAL: 'City & Region', BACK: 'Back page', INSIDE: 'Inside page' };

function Thumb({ issueId, n, role }: { issueId: string; n: number; role: string }) {
  const { data } = useApi<DPage>(`/newspapers/${issueId}/pages/${n}`);
  const { layout } = usePageLayout(data);
  const problems = data ? pageProblems(data, layout) : [];
  const errors = problems.filter((p) => p.level === 'error').length;
  return (
    <Link href={`/issues/${issueId}/pages/${n}`} className="group block">
      <div className="overflow-hidden border border-border bg-[#e9e7e1] transition-shadow group-hover:shadow-md">{data ? <PageCanvas data={data} layout={layout} zoom={0.2} guides={false} /> : <div className="h-[340px]" />}</div>
      <p className="mt-2 text-[13.5px] font-semibold">
        {n}. {ROLE[role] ?? role}
      </p>
      <p className={errors ? 'text-[12.5px] text-danger' : 'text-[12.5px] text-ink-2'}>{data ? (errors ? `${errors} layout problem${errors === 1 ? '' : 's'}` : problems.length ? `${problems.length} warning${problems.length === 1 ? '' : 's'}` : 'No layout problems') : 'Loading…'}</p>
    </Link>
  );
}

export default function IssuePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useAuth();
  const { data, error, reload } = useApi<Issue>(`/newspapers/${id}`);
  const { data: wf, reload: reloadWf } = useApi<Workflow>(`/newspapers/${id}/workflow`);
  const { data: ads, reload: reloadAds } = useApi<Ads>(`/newspapers/${id}/print-ads`);
  const { data: users } = useApi<{ items: UserLite[] }>(can('users.read') && can('issues.update') ? '/users?pageSize=100&status=ACTIVE' : null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const editable = Boolean(data?.editable && can('designer.use') && can('issues.update'));

  const run = async (fn: () => Promise<unknown>, ok: string | ((r: unknown) => string)) => {
    setBusy(true);
    try {
      const r = await fn();
      await Promise.all([reload(), reloadWf(), reloadAds()]);
      setTick((t) => t + 1);
      setMsg({ tone: 'success', text: typeof ok === 'function' ? ok(r) : ok });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  if (error) return <Notice>{error}</Notice>;
  if (!data) return null;
  return (
    <>
      <PageHeader
        kicker={`Issue · ${data.language === 'hi' ? 'Hindi' : 'English'} · version ${wf?.currentVersion ?? 1}`}
        title={`${data.edition.name} — No. ${data.issueNumber}`}
        description={
          <span>
            {new Date(data.issueDate).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })} · {data.publication.name} · {data.templateVersion ? `${data.templateVersion.template.familyKey} ${data.templateVersion.template.name} v${data.templateVersion.version}` : 'no template'} · {data.pageCount} pages · <StatusBadge status={data.status} />
            {wf?.deadlineAt && <> · deadline {fmtDateTime(wf.deadlineAt)}</>}
          </span>
        }
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      {/* Workflow */}
      {wf && <IssueWorkflowPanel issue={data} wf={wf} onChanged={async () => { await Promise.all([reload(), reloadWf(), reloadAds()]); setTick((t) => t + 1); }} />}

      {/* Assignment */}
      {can('issues.update') && users && (
        <section aria-label="Assignment" className="mb-8 flex flex-wrap items-end gap-3">
          <Select label="Designer" value={wf?.assignedDesigner?.id ?? ''} onChange={(e) => void run(() => api(`/newspapers/${id}`, { method: 'PATCH', body: JSON.stringify({ assignedDesignerId: e.target.value || null }) }), 'Designer assigned.')}>
            <option value="">Unassigned</option>
            {users.items.filter((u) => u.status === 'ACTIVE' && u.roles.some((r) => ['NEWSPAPER_DESIGNER', 'SUPER_ADMIN', 'EDITOR_IN_CHIEF'].includes(r.key))).map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
              </option>
            ))}
          </Select>
          <Select label="Editor" value={wf?.assignedEditor?.id ?? ''} onChange={(e) => void run(() => api(`/newspapers/${id}`, { method: 'PATCH', body: JSON.stringify({ assignedEditorId: e.target.value || null }) }), 'Editor assigned.')}>
            <option value="">Unassigned</option>
            {users.items.filter((u) => u.status === 'ACTIVE' && u.roles.some((r) => ['EDITOR', 'EDITOR_IN_CHIEF', 'SUPER_ADMIN', 'EDITION_MANAGER'].includes(r.key))).map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
              </option>
            ))}
          </Select>
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            Deadline
            <input type="datetime-local" aria-label="Deadline" className="h-10 border border-border px-2" defaultValue={wf?.deadlineAt ? new Date(new Date(wf.deadlineAt).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''} key={wf?.deadlineAt ?? 'none'} onBlur={(e) => e.target.value && void run(() => api(`/newspapers/${id}`, { method: 'PATCH', body: JSON.stringify({ deadlineAt: new Date(e.target.value).toISOString() }) }), 'Deadline set.')} />
          </label>
        </section>
      )}

      {editable && <PageDesignPanel issueId={id} editionId={data.editionId} pageCount={data.pageCount} busy={busy} canSave={can('templates.create')} run={(fn, ok) => run(fn, ok)} />}

      {/* Pages */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-[12px] font-semibold uppercase tracking-wider">Pages</h2>
        {editable && (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => api<{ placed: unknown[] }>(`/newspapers/${id}/autofill`, { method: 'POST' }), (r) => `Auto-fill placed ${(r as { placed: unknown[] }).placed.length} stories in empty slots. Nothing already placed was changed.`)}>
              Auto-fill empty story slots
            </Button>
            <Button size="sm" variant="secondary" disabled={busy || data.pageCount >= 64} onClick={() => void run(() => api(`/newspapers/${id}/pages`, { method: 'POST', body: JSON.stringify({ count: 4 }) }), 'Four inside pages added before the back page.')}>
              + 4 pages
            </Button>
            {data.pageCount > 4 && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => window.confirm('Remove the last four inside pages and everything on them?') && void run(() => api(`/newspapers/${id}/pages?count=4`, { method: 'DELETE' }), 'Four inside pages removed.')}>
                − 4 pages
              </Button>
            )}
          </>
        )}
      </div>
      {!data.editable && <Notice tone="info">{data.status === 'PENDING_APPROVAL' ? 'This issue is with the Super Admin for approval; its pages are read-only for you.' : 'This issue is no longer editable. Published and rejected issues are kept exactly as they were.'}</Notice>}
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4" key={tick}>
        {data.pages.map((p) => (
          <Thumb key={`${p.pageNumber}-${p.revision}`} issueId={id} n={p.pageNumber} role={p.role} />
        ))}
      </div>

      {/* Print advertisements */}
      <section aria-label="Print advertisements" className="mt-10">
        <h2 className="mb-2 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Booked print advertisements for this edition and date</h2>
        {!ads?.bookings.length ? (
          <p className="text-[13px] text-ink-2">No confirmed print bookings for this edition and date.</p>
        ) : (
          <ul className="divide-y divide-border text-[13.5px]">
            {ads.bookings.map((b) => {
              const zone = ads.zones.find((z) => z.id === b.placedIn);
              const free = ads.zones.filter((z) => !z.bookingId);
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="font-mono text-[12px]">{b.bookingNumber}</span>
                  <span className="font-medium">{b.advertiser}</span>
                  <span className="text-ink-2">
                    {b.pageNumber ? `page ${b.pageNumber}` : 'any page'} · {b.placement ?? 'any position'} {b.widthColumns && b.heightCm ? `· ${b.widthColumns} col × ${b.heightCm} cm` : ''}
                  </span>
                  {!b.hasApprovedCreative && <Badge tone="warning">creative not approved</Badge>}
                  {zone ? (
                    <>
                      <Badge tone="success">placed: p. {zone.pageNumber} {zone.name}</Badge>
                      {editable && (
                        <button className="text-[12.5px] text-danger hover:underline" onClick={() => void run(() => api(`/newspapers/${id}/print-ads/unplace`, { method: 'POST', body: JSON.stringify({ blockId: zone.id }) }), 'Advertisement removed from the page.')}>
                          Remove
                        </button>
                      )}
                    </>
                  ) : (
                    editable &&
                    b.hasApprovedCreative && (
                      <select
                        aria-label={`Place ${b.bookingNumber}`}
                        className="h-8 border border-border px-1 text-[13px]"
                        value=""
                        onChange={(e) =>
                          e.target.value &&
                          void run(
                            () => api<{ warnings: string[] }>(`/newspapers/${id}/print-ads/place`, { method: 'POST', body: JSON.stringify({ blockId: e.target.value, bookingId: b.id }) }),
                            (r) => `Advertisement placed.${(r as { warnings: string[] }).warnings.length ? ' ' + (r as { warnings: string[] }).warnings.join(' ') : ''}`,
                          )
                        }
                      >
                        <option value="">Place in zone…</option>
                        {free.map((z) => (
                          <option key={z.id} value={z.id}>
                            p. {z.pageNumber} · {z.placement || z.name} · {(z.widthMm / 10).toFixed(1)} × {(z.heightMm / 10).toFixed(1)} cm
                          </option>
                        ))}
                      </select>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <PrintPanel key={`${data.status}-${tick}`} issueId={id} status={data.status} currentVersion={wf?.currentVersion ?? 1} onChange={() => void reloadWf()} />
    </>
  );
}
