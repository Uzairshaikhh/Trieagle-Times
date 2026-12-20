'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { PrintPanel } from '@/components/PrintPanel';
import { HindiEditionPanel } from '@/components/HindiEditionPanel';
import { IssueWorkflowPanel, type Workflow } from '@/components/IssueWorkflowPanel';
import { PageDesignPanel } from '@/components/PageDesignPanel';
import { Notice, Select, StatusBadge } from '@/components/Kit';
import { PageCanvas, pageProblems, usePageLayout } from '@/components/designer/PageCanvas';
import { ApiError, api } from '@/lib/api-client';
import { ISSUE_MAX_PAGES, PAGE_PURPOSES, defaultPeriodEnd, periodLabel } from '@trieagle/shared';
import { useAuth } from '@/lib/auth-context';
import type { DPage } from '@/lib/designer';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Issue { id: string; editionId?: string; language: string; autoSourceId?: string | null; issueDate: string; periodEnd?: string | null; issueNumber: number; status: string; editable: boolean; pageCount: number; edition: { name: string }; publication: { name: string }; templateVersion: { version: number; template: { familyKey: string; name: string } } | null; pages: { pageNumber: number; role: string; label?: string | null; revision: number }[] }
interface Ads { bookings: { id: string; bookingNumber: string; advertiser: string; pageNumber: number | null; placement: string | null; widthColumns: number | null; heightCm: number | null; status: string; hasApprovedCreative: boolean; placedIn: string | null }[]; zones: { id: string; name: string; pageNumber: number; widthMm: number; heightMm: number; placement: string; bookingId: string | null }[] }
interface UserLite { id: string; displayName: string; status: string; roles: { key: string }[] }

const ROLE: Record<string, string> = { FRONT: 'Front page', NATIONAL_STATE: 'National & State', CITY_REGIONAL: 'City & Region', BACK: 'Back page', INSIDE: 'Inside page' };

function Thumb({ issueId, n, role, label, total, editable, busy, act, onDragStart, onDrop }: { issueId: string; n: number; role: string; label?: string | null; total: number; editable: boolean; busy: boolean; act: (what: 'duplicate' | 'insert' | 'blank' | 'clear' | 'delete' | 'label', n: number) => void; onDragStart: (n: number) => void; onDrop: (n: number) => void }) {
  const { data } = useApi<DPage>(`/newspapers/${issueId}/pages/${n}`);
  const { layout } = usePageLayout(data);
  const problems = data ? pageProblems(data, layout) : [];
  const errors = problems.filter((p) => p.level === 'error').length;
  const [over, setOver] = useState(false);
  return (
    <div
      data-testid={`page-card-${n}`}
      draggable={editable && n !== 1}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(n)); onDragStart(n); }}
      onDragOver={(e) => { if (editable && n !== 1) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onDrop(n); }}
      className={over ? 'outline outline-2 outline-offset-4 outline-navy' : ''}
    >
      <Link href={`/issues/${issueId}/pages/${n}`} className="group block">
        <div className="overflow-hidden border border-border bg-highlight transition-shadow group-hover:shadow-md">{data ? <PageCanvas data={data} layout={layout} zoom={0.2} guides={false} /> : <div className="h-[340px]" />}</div>
      </Link>
      <p className="mt-2 flex items-center gap-1.5 text-[13.5px] font-semibold">
        {editable && n !== 1 && <span aria-hidden className="cursor-grab text-ink-2" title="Drag to reorder">⠿</span>}
        {n}. {label || (ROLE[role] ?? role)}
        {label && <span className="text-[11.5px] font-normal text-ink-2">({ROLE[role] ?? role})</span>}
      </p>
      <p className={errors ? 'text-[12.5px] text-danger' : 'text-[12.5px] text-ink-2'}>{data ? (errors ? `${errors} layout problem${errors === 1 ? '' : 's'}` : problems.length ? `${problems.length} warning${problems.length === 1 ? '' : 's'}` : 'No layout problems') : 'Loading…'}</p>
      {editable && (
        <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 text-[12px]">
          <button type="button" disabled={busy} className="text-navy hover:underline disabled:opacity-50" onClick={() => act('label', n)}>Purpose</button>
          <button type="button" disabled={busy || total >= ISSUE_MAX_PAGES} className="text-navy hover:underline disabled:opacity-50" onClick={() => act('duplicate', n)}>Duplicate</button>
          <button type="button" disabled={busy || total >= ISSUE_MAX_PAGES} className="text-navy hover:underline disabled:opacity-50" onClick={() => act('insert', n)}>Insert after</button>
          <button type="button" disabled={busy || total >= ISSUE_MAX_PAGES} className="text-navy hover:underline disabled:opacity-50" onClick={() => act('blank', n)} title="A new empty page after this one (page strip kept) to design yourself">Blank after</button>
          <button type="button" disabled={busy} className="text-navy hover:underline disabled:opacity-50" onClick={() => act('clear', n)} data-testid={`blank-page-${n}`} title="Empty this page to design it yourself; the masthead, page strip and imprint stay">Make blank</button>
          {n !== 1 && <button type="button" disabled={busy} className="text-danger hover:underline disabled:opacity-50" onClick={() => act('delete', n)} data-testid={`delete-page-${n}`}>Delete</button>}
        </div>
      )}
    </div>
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
  const [dragFrom, setDragFrom] = useState<number | null>(null);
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
            <IssueDates issue={data} onChanged={reload} /> · {data.publication.name} · {data.templateVersion ? `${data.templateVersion.template.familyKey} ${data.templateVersion.template.name} v${data.templateVersion.version}` : 'no template'} · {data.pageCount} pages · <StatusBadge status={data.status} />
            {wf?.deadlineAt && <> · deadline {fmtDateTime(wf.deadlineAt)}</>}
          </span>
        }
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      {/* Workflow */}
      <HindiEditionPanel issueId={id} language={data.language} status={data.status} autoSourceId={data.autoSourceId} />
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
            <Link href={`/issues/${id}/preview`} className="inline-flex h-8 items-center border border-border px-3 text-[13px] font-semibold hover:bg-warm">Preview whole newspaper</Link>
          </>
        )}
      </div>
      {editable && (
        <form
          className="mb-5 flex flex-wrap items-end gap-3 border border-border bg-paper p-3 text-[13px]"
          data-testid="add-pages"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const count = Number(f.get('count'));
            const where = String(f.get('where'));
            const kind = String(f.get('kind'));
            const after = where === 'end' ? data.pageCount : where === 'beforeBack' ? Math.max(1, data.pageCount - 1) : Number(where);
            void run(() => api(`/newspapers/${id}/pages`, { method: 'POST', body: JSON.stringify({ count, after, kind }) }), `${count} page${count === 1 ? '' : 's'} added. The newspaper now has ${data.pageCount + count} pages.`);
          }}
        >
          <label className="flex flex-col gap-1 font-medium">Add pages<input name="count" type="number" min={1} max={ISSUE_MAX_PAGES - data.pageCount} defaultValue={4} required className="h-9 w-20 border border-border px-2" /></label>
          <label className="flex flex-col gap-1 font-medium">Where
            <select name="where" defaultValue="beforeBack" className="h-9 border border-border px-2">
              <option value="beforeBack">Before the back page</option>
              <option value="end">At the end</option>
              {data.pages.slice(0, -1).map((p) => <option key={p.pageNumber} value={p.pageNumber}>After page {p.pageNumber}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 font-medium">Pages
            <select name="kind" defaultValue="design" className="h-9 border border-border px-2">
              <option value="design">With the template’s inside designs</option>
              <option value="blank">Blank, to design yourself (page strip kept)</option>
            </select>
          </label>
          <Button size="sm" type="submit" disabled={busy || data.pageCount >= ISSUE_MAX_PAGES}>Add</Button>
          <span className="text-ink-2">{data.pageCount} of up to {ISSUE_MAX_PAGES} pages. Printers usually need a multiple of 4; the checks remind you.</span>
        </form>
      )}
      {!data.editable && <Notice tone="info">{data.status === 'PENDING_APPROVAL' ? 'This issue is with the Super Admin for approval; its pages are read-only for you.' : 'This issue is no longer editable. Published and rejected issues are kept exactly as they were.'}</Notice>}
      <datalist id="page-purposes">{PAGE_PURPOSES.map((x) => <option key={x} value={x} />)}</datalist>
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4" key={tick} data-testid="page-grid">
        {data.pages.map((p) => (
          <Thumb
            key={`${p.pageNumber}-${p.revision}`}
            issueId={id}
            n={p.pageNumber}
            role={p.role}
            label={p.label}
            total={data.pageCount}
            editable={editable}
            busy={busy}
            onDragStart={(n) => setDragFrom(n)}
            onDrop={(n) => {
              if (dragFrom && dragFrom !== n) void run(() => api(`/newspapers/${id}/pages-move`, { method: 'POST', body: JSON.stringify({ from: dragFrom, to: n }) }), `Page ${dragFrom} moved to position ${n}.`);
              setDragFrom(null);
            }}
            act={(what, n) => {
              if (what === 'duplicate') void run(() => api(`/newspapers/${id}/pages/${n}/duplicate`, { method: 'POST' }), `Page ${n} duplicated as page ${n + 1} (design only; stories are never placed twice).`);
              if (what === 'insert') void run(() => api(`/newspapers/${id}/pages`, { method: 'POST', body: JSON.stringify({ count: 1, after: n }) }), `New page added after page ${n}.`);
              if (what === 'blank') void run(() => api(`/newspapers/${id}/pages`, { method: 'POST', body: JSON.stringify({ count: 1, after: n, kind: 'blank' }) }), `Blank page added after page ${n}.`);
              if (what === 'clear' && window.confirm(`Make page ${n} blank to design it yourself?\n\nThe masthead, page strip and imprint stay. Everything else on the page is removed; its stories are taken off and stay available to place again. Auto mode is switched off for this page.`))
                void run(async () => {
                  const r = await api<{ removed: number; storiesTakenOff: number; kept: string[] }>(`/newspapers/${id}/pages/${n}/blank`, { method: 'POST' });
                  return r;
                }, `Page ${n} is blank: open it to design it yourself (masthead, page strip and imprint kept; stories taken off stay available).`);
              if (what === 'label') {
                const v = window.prompt(`Purpose of page ${n} (e.g. Sports, Business, Opinion). Leave empty to clear.`, data.pages.find((x) => x.pageNumber === n)?.label ?? '');
                if (v !== null) void run(() => api(`/newspapers/${id}/pages/${n}/meta`, { method: 'PATCH', body: JSON.stringify({ label: v.trim() || null }) }), v.trim() ? `Page ${n}: ${v.trim()}. Auto-fill uses it to choose stories.` : `Purpose of page ${n} cleared.`);
              }
              if (what === 'delete' && window.confirm(`Delete page ${n}? The pages after it move up.`)) {
                void run(async () => {
                  try {
                    return await api(`/newspapers/${id}/pages/${n}`, { method: 'DELETE' });
                  } catch (e) {
                    if (e instanceof ApiError && e.code === 'PAGE_HAS_CONTENT') {
                      if (!window.confirm(`${e.message}\n\nDelete page ${n} anyway?`)) throw new Error('Page kept.');
                      return api(`/newspapers/${id}/pages/${n}?force=true`, { method: 'DELETE' });
                    }
                    throw e;
                  }
                }, `Page ${n} deleted.`);
              }
            }}
          />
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

/** The dates the issue covers (e.g. 1–15 December 2026), with "Change dates" until it is published. */
function IssueDates({ issue, onChanged }: { issue: Issue; onChanged: () => unknown }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(issue.issueDate.slice(0, 10));
  const [to, setTo] = useState((issue.periodEnd ?? issue.issueDate).slice(0, 10));
  const [err, setErr] = useState<string | null>(null);
  const locked = issue.status === 'PUBLISHED' || issue.status === 'ARCHIVED';
  return (
    <span data-testid="issue-dates">
      <strong>{periodLabel(issue.issueDate, issue.periodEnd, 'en')}</strong>
      {!locked && issue.editable && !open && (
        <button type="button" className="ml-2 text-navy underline" onClick={() => setOpen(true)}>Change dates</button>
      )}
      {open && (
        <span className="ml-2 inline-flex flex-wrap items-center gap-2">
          <input type="date" aria-label="Covers from" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value) setTo(defaultPeriodEnd(e.target.value)); }} className="h-8 border border-border px-2" />
          to
          <input type="date" aria-label="Covers to" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-8 border border-border px-2" />
          <Button size="sm" onClick={async () => {
            setErr(null);
            try {
              await api(`/newspapers/${issue.id}/period`, { method: 'PUT', body: JSON.stringify({ issueDate: from, periodEnd: to }) });
              setOpen(false);
              await onChanged();
            } catch (e) {
              setErr(errorMessage(e));
            }
          }}>Save</Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          {err && <span role="alert" className="text-danger">{err}</span>}
        </span>
      )}
    </span>
  );
}
