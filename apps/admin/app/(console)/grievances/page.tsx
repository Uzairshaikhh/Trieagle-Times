'use client';

import { Fragment, useState } from 'react';
import { GRIEVANCE_CATEGORY_LABEL, type GrievanceCategory } from '@trieagle/shared';
import { Button } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, Select, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';

interface G { id: string; ticketNumber: string; name: string; email: string; phone: string | null; subject: string; details: string; relatedUrl: string | null; category?: string; status: string; response: string | null; dueBy: string | null; createdAt: string; acknowledgedAt: string | null; respondedAt: string | null; overdue: boolean; assignedTo: { id: string; displayName: string } | null }
const STATUS: Record<string, string> = { RECEIVED: 'Received', ACKNOWLEDGED: 'Acknowledged', IN_PROGRESS: 'In progress', RESOLVED: 'Resolved', REJECTED: 'Rejected' };

/** Reader grievances for the Grievance Officer: deadlines, acknowledgement, decision. */
export default function GrievancesPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState('');
  const { data, reload, error } = useApi<G[]>(`/grievances${status ? `?status=${status}` : ''}`);
  const [open, setOpen] = useState<string | null>(null);
  const [resp, setResp] = useState('');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const update = async (g: G, body: Record<string, unknown>, ok: string) => {
    try {
      await api(`/grievances/${g.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      await reload();
      setMsg({ tone: 'success', text: ok });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  return (
    <>
      <PageHeader kicker="Governance" title="Grievances" description="Complaints readers send through the website's grievance form. Each has a ticket number and a response deadline (default 15 days — confirm the timelines that apply to you with counsel). Acknowledge promptly, record the decision, and the history is audit-logged." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {error && <Notice>{error}</Notice>}
      <div className="mb-4">
        <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </div>
      {data && !data.length && <p className="text-ink-2">No grievances.</p>}
      {data && data.length > 0 && (
        <table className="w-full border-collapse">
          <thead><tr><th className={th}>Ticket</th><th className={th}>Type · subject</th><th className={th}>From</th><th className={th}>Status</th><th className={th}>Due</th></tr></thead>
          <tbody>
            {data.map((g) => (
              <Fragment key={g.id}>
                <tr className="cursor-pointer hover:bg-warm" onClick={() => { setOpen(open === g.id ? null : g.id); setResp(g.response ?? ''); }}>
                  <td className={td}><span className="font-mono">{g.ticketNumber}</span></td>
                  <td className={td}><span className="text-[11px] font-semibold uppercase tracking-wide text-ink-2">{GRIEVANCE_CATEGORY_LABEL[(g.category ?? 'COMPLAINT') as GrievanceCategory]?.en ?? g.category}</span><div>{g.subject}</div></td>
                  <td className={td}>{g.name}<div className="text-[12px] text-ink-2">{g.email}</div></td>
                  <td className={td}>{STATUS[g.status] ?? g.status}{g.assignedTo ? ` · ${g.assignedTo.displayName}` : ''}</td>
                  <td className={`${td} ${g.overdue ? 'font-semibold text-danger' : ''}`}>{g.dueBy ? new Date(g.dueBy).toLocaleDateString('en-IN') : '—'}{g.overdue ? ' · overdue' : ''}</td>
                </tr>
                {open === g.id && (
                  <tr>
                    <td colSpan={5} className="border-b border-border bg-warm p-4 text-[13.5px]">
                      <p className="whitespace-pre-wrap">{g.details}</p>
                      {g.relatedUrl && <p className="mt-1">Related: <a className="underline" href={g.relatedUrl} target="_blank" rel="noreferrer">{g.relatedUrl}</a></p>}
                      <p className="mt-1 text-[12px] text-ink-2">Received {new Date(g.createdAt).toLocaleString('en-IN')}{g.acknowledgedAt ? ` · acknowledged ${new Date(g.acknowledgedAt).toLocaleString('en-IN')}` : ''}{g.respondedAt ? ` · decided ${new Date(g.respondedAt).toLocaleString('en-IN')}` : ''}</p>
                      {can('grievances.respond') && (
                        <div className="mt-3 space-y-2">
                          <textarea value={resp} onChange={(e) => setResp(e.target.value)} rows={4} placeholder="Decision / response to the complainant" aria-label="Response" className="w-full border border-border p-2" />
                          <div className="flex flex-wrap gap-2">
                            {g.status === 'RECEIVED' && <Button size="sm" variant="secondary" onClick={() => update(g, { status: 'ACKNOWLEDGED' }, 'Acknowledged')}>Acknowledge</Button>}
                            {['RECEIVED', 'ACKNOWLEDGED'].includes(g.status) && <Button size="sm" variant="secondary" onClick={() => update(g, { status: 'IN_PROGRESS' }, 'Marked in progress')}>In progress</Button>}
                            <Button size="sm" onClick={() => update(g, { status: 'RESOLVED', response: resp }, 'Resolved')}>Resolve with this response</Button>
                            <Button size="sm" variant="ghost" onClick={() => update(g, { status: 'REJECTED', response: resp }, 'Rejected with reasons')}>Reject with reasons</Button>
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
