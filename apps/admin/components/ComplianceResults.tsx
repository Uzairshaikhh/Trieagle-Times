'use client';

import { useState } from 'react';
import { Button } from '@trieagle/ui';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage } from '@/lib/use-api';

export interface Result { ruleKey: string; title: string; outcome: string; severity: string; obligation: string; legallyReviewed: boolean; message: string; location?: string; remediation: string; overridden?: boolean }
export interface Report { id: string; subject: string; subjectId: string; passed: boolean; passedWithOverrides: boolean; blockerCount: number; errorCount: number; warningCount: number; createdAt: string; results: Result[]; overrides: { ruleKey: string; justification: string; createdAt: string }[] }

const TONE: Record<string, string> = { PASS: 'text-[#1e6b3a]', FAIL: 'text-danger font-semibold', REVIEW: 'text-[#7a5a2a] font-semibold', NOT_APPLICABLE: 'text-ink-3', NOT_RUN: 'text-ink-2' };
const LABEL: Record<string, string> = { PASS: 'Pass', FAIL: 'Fails', REVIEW: 'Needs an editor’s review', NOT_APPLICABLE: 'Not applicable', NOT_RUN: 'Not run' };

/** A compliance report: every rule's outcome, with a justified Super Admin override for failures. */
export function ComplianceResults({ report, onChange }: { report: Report; onChange?: (r: Report) => void }) {
  const { can } = useAuth();
  const [why, setWhy] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const rows = [...report.results].sort((a, b) => ['FAIL', 'REVIEW', 'NOT_RUN', 'PASS', 'NOT_APPLICABLE'].indexOf(a.outcome) - ['FAIL', 'REVIEW', 'NOT_RUN', 'PASS', 'NOT_APPLICABLE'].indexOf(b.outcome));
  return (
    <div className="text-[13.5px]">
      <p className={`mb-3 font-semibold ${report.passedWithOverrides ? 'text-[#1e6b3a]' : 'text-danger'}`} data-testid="compliance-verdict">
        {report.passedWithOverrides ? 'No open mandatory problems' : `${report.blockerCount + report.errorCount} mandatory problem(s) to resolve`}
        {report.warningCount ? ` · ${report.warningCount} item(s) for editorial review` : ''}
      </p>
      <p className="mb-3 text-[12.5px] text-ink-2">Rules marked “pending legal review” are working rules supplied with the platform; they are not legal advice and do not imply any government approval. Flags for editorial review are prompts for a person, never automatic decisions.</p>
      <table className="w-full border-collapse">
        <thead>
          <tr className="text-left text-[12px] uppercase tracking-wider text-ink-2"><th className="py-1">Rule</th><th>Result</th><th>Details</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.ruleKey}-${i}`} className="border-t border-border align-top">
              <td className="py-2 pr-3">
                <div className="font-semibold">{r.title}</div>
                <div className="font-mono text-[11px] text-ink-2">{r.ruleKey} · {r.severity.toLowerCase()} · {r.obligation.toLowerCase()}{r.legallyReviewed ? ' · legally reviewed' : ' · pending legal review'}</div>
              </td>
              <td className={`pr-3 ${TONE[r.outcome] ?? ''}`}>{r.overridden ? 'Overridden' : (LABEL[r.outcome] ?? r.outcome)}</td>
              <td>
                {r.message}
                {r.location && <span className="block text-[12px] text-ink-2">{r.location}</span>}
                {r.outcome !== 'PASS' && r.outcome !== 'NOT_APPLICABLE' && <span className="block text-[12px] text-ink-2">What to do: {r.remediation}</span>}
                {r.outcome === 'FAIL' && !r.overridden && can('compliance.override') && onChange && (
                  <div className="mt-1 flex gap-2">
                    <input value={why[r.ruleKey] ?? ''} onChange={(e) => setWhy({ ...why, [r.ruleKey]: e.target.value })} placeholder="Justification (at least 20 characters)" aria-label={`Override justification for ${r.ruleKey}`} className="h-8 flex-1 border border-border px-2" />
                    <Button size="sm" variant="secondary" onClick={async () => {
                      try {
                        onChange(await api<Report>(`/compliance/reports/${report.id}/overrides`, { method: 'POST', body: JSON.stringify({ ruleKey: r.ruleKey, justification: why[r.ruleKey] ?? '' }) }));
                      } catch (e) {
                        setMsg(errorMessage(e));
                      }
                    }}>Override</Button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {report.overrides.length > 0 && (
        <div className="mt-4">
          <p className="font-semibold">Overrides (audit-logged)</p>
          <ul className="list-disc pl-5">{report.overrides.map((o) => <li key={o.ruleKey}>{o.ruleKey}: {o.justification} — {new Date(o.createdAt).toLocaleString('en-IN')}</li>)}</ul>
        </div>
      )}
      {msg && <p className="mt-2 text-danger">{msg}</p>}
    </div>
  );
}
