import { ConflictException, Inject, Injectable, forwardRef } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { IssuesService } from '../newspapers/issues.service.js';
import { PrintService } from './print.service.js';
import { ComplianceService } from '../compliance/compliance.service.js';
import { HindiIssueService } from './hindi-issue.service.js';

/**
 * Coordinates the two-level newspaper workflow:
 *  • submit — issue checks + automatic preflight (overflow, image resolution, page
 *    geometry, fonts, statutory particulars) must pass; the review preview (proof) is
 *    kept; the exact submitted version is snapshotted with a reference number; the issue
 *    lands in the Super Admin approval queue and the Super Admin is notified.
 *  • approve_publish — final checks + a fresh preflight must pass and the final print PDF
 *    is produced BEFORE the status changes, so a published issue always has its file.
 *  • request_corrections / reject / allow_resubmission / archive — reason recorded.
 */
@Injectable()
export class IssueWorkflowService {
  constructor(
    private readonly issues: IssuesService,
    private readonly print: PrintService,
    private readonly compliance: ComplianceService,
    @Inject(forwardRef(() => HindiIssueService)) private readonly hindi: HindiIssueService,
  ) {}

  /** Issues with a submit/publish in progress (checks + PDFs take up to a minute). */
  private readonly busy = new Set<string>();

  /**
   * One workflow move per issue at a time. A second click while publishing used to pass the status
   * check (still "in design"), rebuild the e-paper and so hide the e-paper the first click had just
   * released (31 Dec 2026, issue No. 3).
   */
  async transition(id: string, action: string, comment: string | undefined, pages: number[], u: AuthenticatedUser) {
    if (this.busy.has(id)) throw new ConflictException({ message: 'This issue is already being submitted or published. Please wait a minute and reload the page.', code: 'IN_PROGRESS' });
    this.busy.add(id);
    try {
      return await this.run(id, action, comment, pages, u);
    } finally {
      this.busy.delete(id);
    }
  }

  private async run(id: string, action: string, comment: string | undefined, pages: number[], u: AuthenticatedUser) {
    const { n, t } = await this.issues.checkMove(id, action, comment, u);
    // Super Admin publishing directly (not submitted first): the submission checks apply too.
    if (action === 'approve_publish' && n.status !== 'PENDING_APPROVAL') {
      await this.issues.assertChecks(id, 'complete');
      const sub = await this.print.preflight(id, u, 'complete');
      if (!sub.passed) {
        const items = ((sub.results as { items?: { level: string; message: string; page?: number }[] }).items ?? []).filter((i) => i.level === 'error');
        throw new ConflictException({ message: `Preflight found ${sub.errorCount} problem${sub.errorCount === 1 ? '' : 's'} to fix before publishing.`, code: 'PREFLIGHT_FAILED', details: items, preflightReportId: sub.id });
      }
    }
    let preflight: { id: string; passed: boolean; errorCount: number; warningCount: number } | null = null;
    let finalExportId: string | null = null;
    let archiveId: string | null = null;
    let compliance: Awaited<ReturnType<ComplianceService['runIssue']>> | null = null;
    if (t.gate === 'submit' || t.gate === 'publish') {
      await this.issues.assertChecks(id, t.gate === 'publish' ? 'compliance' : 'complete');
      const rep = await this.print.preflight(id, u, t.gate === 'publish' ? 'compliance' : 'complete');
      preflight = { id: rep.id, passed: rep.passed, errorCount: rep.errorCount, warningCount: rep.warningCount };
      if (!rep.passed) {
        const items = ((rep.results as { items?: { level: string; message: string; page?: number }[] }).items ?? []).filter((i) => i.level === 'error');
        throw new ConflictException({ message: `Preflight found ${rep.errorCount} problem${rep.errorCount === 1 ? '' : 's'} to fix before ${t.gate === 'submit' ? 'submitting' : 'publishing'}.`, code: 'PREFLIGHT_FAILED', details: items, preflightReportId: rep.id });
      }
      // Compliance engine: report kept with the issue; at publication an open mandatory failure blocks
      // unless the Super Admin recorded an audited override. Editorial-risk flags never block.
      compliance = await this.compliance.runIssue(id, u);
      if (t.gate === 'publish' && !compliance.passedWithOverrides) {
        const open = compliance.results.filter((r) => r.outcome === 'FAIL' && r.obligation === 'MANDATORY' && ['BLOCKER', 'ERROR'].includes(r.severity) && !r.overridden);
        throw new ConflictException({ message: `Compliance check found ${open.length} problem${open.length === 1 ? '' : 's'} to resolve before publishing.`, code: 'COMPLIANCE_FAILED', details: open.map((r) => ({ ruleKey: r.ruleKey, message: `${r.title}: ${r.message}` })), complianceReportId: compliance.id });
      }
      if (t.gate === 'publish') {
        finalExportId = await this.print.finalPdf(id, rep.id, u);
        // E-paper assets are prepared before publication and released right after it.
        archiveId = await this.print.epaperAssets(id, u);
      }
    }
    const { reference } = await this.issues.applyTransition(id, action, comment, pages, u);
    if (archiveId) await this.print.releaseEpaper(archiveId, u);
    // A published English issue gets its automatic Hindi edition (in the background).
    // (English issues only: the Hindi edition service checks the language itself.)
    if (t.gate === 'publish') this.hindi.start(id);
    return { ...(await this.issues.summary(id, u)), reference, preflight, finalExportId, epaperArchiveId: archiveId, compliance: compliance ? { id: compliance.id, passed: compliance.passedWithOverrides, warnings: compliance.warningCount } : null };
  }
}
