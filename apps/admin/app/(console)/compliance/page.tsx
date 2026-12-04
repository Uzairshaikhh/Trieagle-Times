'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, Select, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';

interface Rule { id: string; ruleKey: string; title: string; description: string; category: string; legalReference: string | null; sourceUrl: string | null; reviewStatus: string; version: number; severity: string; obligation: string; subject: string; remediation: string; requiresHumanReview: boolean; isActive: boolean; lastReviewedAt: string | null }
interface ReportRow { id: string; subject: string; subjectId: string; passed: boolean; blockerCount: number; errorCount: number; warningCount: number; createdAt: string }
interface IssueRow { id: string; issueNumber: number; issueDate: string; status: string; edition: { name: string } }

/** Compliance centre: the rule library (with legal-review status), running checks, and reports. */
export default function CompliancePage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'rules' | 'reports'>('rules');
  const { data: rules, reload: reloadRules } = useApi<Rule[]>('/compliance/rules');
  const { data: reports, reload: reloadReports } = useApi<ReportRow[]>(tab === 'reports' ? '/compliance/reports' : null);
  const { data: issues } = useApi<IssueRow[]>(can('compliance.run') ? '/newspapers' : null);
  const [issueId, setIssueId] = useState('');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function run() {
    try {
      const r = await api<{ id: string }>(`/compliance/issues/${issueId}/run`, { method: 'POST' });
      window.location.href = `/compliance/reports/${r.id}`;
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }
  async function review(r: Rule, status: 'VERIFIED' | 'PENDING_LEGAL_REVIEW') {
    const note = window.prompt(status === 'VERIFIED' ? `Who reviewed “${r.title}” and on what basis (e.g. counsel’s opinion dated …)?` : 'Why is this rule going back to pending review?');
    if (!note?.trim()) return;
    try {
      await api(`/compliance/rules/${r.id}/review`, { method: 'PUT', body: JSON.stringify({ status, note }) });
      await reloadRules();
      setMsg({ tone: 'success', text: 'Rule updated (new version kept).' });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  }

  const pending = rules?.filter((r) => r.reviewStatus !== 'VERIFIED').length ?? 0;
  return (
    <>
      <PageHeader
        kicker="Governance"
        title="Compliance centre"
        description="Checks every issue and story against the platform's rule library before approval: imprint and registration particulars, masthead, protected zones, advertisement labelling, sponsored content, print requirements, and editorial-risk prompts. The rules are working rules supplied with the platform; they become 'legally reviewed' only when the publisher's counsel confirms them. Nothing here is, or claims to be, government approval."
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {pending > 0 && <Notice tone="info">{pending} of {rules?.length} rules are still pending legal review by the publisher's counsel.</Notice>}
      {can('compliance.run') && (
        <div className="mb-6 flex flex-wrap items-end gap-3 border border-border bg-warm p-4">
          <Select label="Check an issue" value={issueId} onChange={(e) => setIssueId(e.target.value)}>
            <option value="">Choose…</option>
            {issues?.slice(0, 60).map((i) => (
              <option key={i.id} value={i.id}>
                {i.edition.name} — No. {i.issueNumber} ({i.issueDate.slice(0, 10)}, {i.status.toLowerCase()})
              </option>
            ))}
          </Select>
          <Button disabled={!issueId} onClick={run}>Run compliance check</Button>
          <span className="text-[12.5px] text-ink-2">Print rules use the issue's latest preflight. Checks also run automatically on submit and on approval.</span>
        </div>
      )}
      <div className="mb-4 flex border-b border-border text-[14px]" role="tablist">
        {(['rules', 'reports'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); if (t === 'reports') void reloadReports(); }} className={cx('px-4 py-2', tab === t ? 'border-b-2 border-navy font-semibold' : 'text-ink-2')}>
            {t === 'rules' ? 'Rule library' : 'Reports'}
          </button>
        ))}
      </div>
      {tab === 'rules' && (
        <table className="w-full border-collapse">
          <thead>
            <tr><th className={th}>Rule</th><th className={th}>Applies to</th><th className={th}>Severity</th><th className={th}>Legal status</th><th className={th} /></tr>
          </thead>
          <tbody>
            {rules?.map((r) => (
              <tr key={r.id} className={r.isActive ? '' : 'opacity-50'}>
                <td className={td}>
                  <div className="font-semibold">{r.title}</div>
                  <div className="text-[12px] text-ink-2">{r.description}</div>
                  {r.legalReference && <div className="text-[12px]">Reference: {r.legalReference}{r.sourceUrl && <> · <a className="underline" href={r.sourceUrl} target="_blank" rel="noreferrer">source</a></>}</div>}
                  <div className="font-mono text-[11px] text-ink-2">{r.ruleKey} v{r.version}</div>
                </td>
                <td className={td}>{r.subject.toLowerCase()}</td>
                <td className={td}>{r.severity.toLowerCase()} · {r.obligation.toLowerCase()}{r.requiresHumanReview ? ' · human review' : ''}</td>
                <td className={td}>{r.reviewStatus === 'VERIFIED' ? <span className="text-[#1e6b3a]">Legally reviewed{r.lastReviewedAt ? ` ${new Date(r.lastReviewedAt).toLocaleDateString('en-IN')}` : ''}</span> : <span className="text-[#7a5a2a]">Pending legal review</span>}</td>
                <td className={td}>
                  {can('compliance.manage_rules') && (r.reviewStatus === 'VERIFIED' ? <Button size="sm" variant="ghost" onClick={() => review(r, 'PENDING_LEGAL_REVIEW')}>Re-open</Button> : <Button size="sm" variant="secondary" onClick={() => review(r, 'VERIFIED')}>Mark legally reviewed</Button>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === 'reports' && (
        <table className="w-full border-collapse">
          <thead>
            <tr><th className={th}>When</th><th className={th}>Subject</th><th className={th}>Result</th><th className={th} /></tr>
          </thead>
          <tbody>
            {reports?.map((r) => (
              <tr key={r.id}>
                <td className={td}>{new Date(r.createdAt).toLocaleString('en-IN')}</td>
                <td className={td}>{r.subject === 'ISSUE' ? <Link className="underline" href={`/issues/${r.subjectId}`}>Issue</Link> : <Link className="underline" href={`/articles/${r.subjectId}`}>Story</Link>}</td>
                <td className={td}>{r.passed ? 'No mandatory problems' : `${r.blockerCount + r.errorCount} mandatory problem(s)`}{r.warningCount ? ` · ${r.warningCount} to review` : ''}</td>
                <td className={td}><Link className="underline" href={`/compliance/reports/${r.id}`}>Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
