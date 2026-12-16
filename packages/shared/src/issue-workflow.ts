import type { Permission } from './permissions.js';

/**
 * Newspaper issue workflow — two levels (publisher's rule, 2026-11-28):
 *
 *   Draft / In design ──submit──▶ Pending Super Admin approval
 *        ▲                              │
 *        │            ┌─────────────────┼──────────────────┐
 *        │   request_corrections      reject         approve_publish
 *        │            ▼                 ▼                  ▼
 *        └──edit── Revision requested  Rejected ──allow_resubmission──▶ In design (new version)
 *                                                          Published ──archive──▶ Archived
 *
 * Admins create, design and SUBMIT. Only holders of the final-authority permissions
 * (`issues.approve`, `issues.publish`, `issues.export_print` — the Super Admin) review,
 * edit a submitted issue, approve & publish, and download final files.
 * Every submission and publication stores an immutable snapshot; the version number
 * increases when a rejected issue is reopened.
 */
export const ISSUE_STATUSES = ['DRAFT', 'IN_DESIGN', 'PENDING_APPROVAL', 'REVISION_REQUESTED', 'REJECTED', 'PUBLISHED', 'ARCHIVED', 'EDITORIAL_REVIEW', 'DESIGN_REVIEW', 'COMPLIANCE_REVIEW', 'APPROVED', 'READY_FOR_PRINT'] as const;
export type IssueStatusKey = (typeof ISSUE_STATUSES)[number];

/** The Super Admin's final-authority permissions over newspaper issues. */
export const ISSUE_FINAL_AUTHORITY: readonly Permission[] = ['issues.approve', 'issues.publish', 'issues.export_print'];

export interface IssueTransition {
  from: readonly IssueStatusKey[];
  to: IssueStatusKey;
  permissions: readonly Permission[];
  label: string;
  commentRequired?: boolean;
  /** Store an immutable snapshot after the move. */
  snapshot?: boolean;
  newVersion?: boolean;
  /** Server-side gates run before the move. */
  gate?: 'submit' | 'publish';
}

export const ISSUE_TRANSITIONS = {
  submit: { from: ['DRAFT', 'IN_DESIGN', 'REVISION_REQUESTED'], to: 'PENDING_APPROVAL', permissions: ['issues.submit'], label: 'Submit to Super Admin for approval', snapshot: true, gate: 'submit' },
  request_corrections: { from: ['PENDING_APPROVAL'], to: 'REVISION_REQUESTED', permissions: ['issues.approve'], label: 'Request corrections', commentRequired: true },
  reject: { from: ['PENDING_APPROVAL'], to: 'REJECTED', permissions: ['issues.approve'], label: 'Reject', commentRequired: true },
  // The Super Admin may also publish an issue they prepared themselves, without submitting it to
  // themselves first; the submission checks then run before the publication checks.
  approve_publish: { from: ['PENDING_APPROVAL', 'DRAFT', 'IN_DESIGN', 'REVISION_REQUESTED'], to: 'PUBLISHED', permissions: ['issues.approve', 'issues.publish', 'issues.export_print'], label: 'Approve and publish', snapshot: true, gate: 'publish' },
  allow_resubmission: { from: ['REJECTED'], to: 'IN_DESIGN', permissions: ['issues.approve'], label: 'Allow a corrected resubmission', commentRequired: true, newVersion: true },
  archive: { from: ['PUBLISHED'], to: 'ARCHIVED', permissions: ['issues.archive'], label: 'Archive' },
  // Super Admin only: open a published issue for changes (new version). Readers keep seeing the
  // published e-paper until it is published again; then the print PDF and e-paper are replaced.
  reopen: { from: ['PUBLISHED'], to: 'IN_DESIGN', permissions: ['issues.approve', 'issues.publish'], label: 'Reopen for changes', commentRequired: true, newVersion: true },
} as const satisfies Record<string, IssueTransition>;
export type IssueAction = keyof typeof ISSUE_TRANSITIONS;

export const ISSUE_STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  IN_DESIGN: 'In design',
  PENDING_APPROVAL: 'Pending Super Admin approval',
  REVISION_REQUESTED: 'Revision requested',
  REJECTED: 'Rejected',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
};

/**
 * Who may edit an issue's pages in a given status: admins while it is being prepared or
 * after corrections were requested; only the final authority while it awaits approval;
 * nobody once it is rejected, published or archived (versions are never overwritten).
 */
export function canEditIssue(status: string, permissions: ReadonlySet<string> | readonly string[]): boolean {
  const has = (p: string) => (permissions instanceof Set ? permissions.has(p) : (permissions as readonly string[]).includes(p));
  if (['DRAFT', 'IN_DESIGN', 'REVISION_REQUESTED'].includes(status)) return true;
  if (status === 'PENDING_APPROVAL') return ISSUE_FINAL_AUTHORITY.every(has);
  return false;
}

export function issueActionsFor(status: IssueStatusKey, permissions: ReadonlySet<string> | readonly string[]): IssueAction[] {
  const has = (p: string) => (permissions instanceof Set ? permissions.has(p) : (permissions as readonly string[]).includes(p));
  return (Object.keys(ISSUE_TRANSITIONS) as IssueAction[]).filter((a) => {
    const t: IssueTransition = ISSUE_TRANSITIONS[a];
    return t.from.includes(status) && t.permissions.every(has);
  });
}

export type IssueTransitionCheck = { ok: true; transition: IssueTransition } | { ok: false; code: 'INVALID_TRANSITION' | 'FORBIDDEN' | 'COMMENT_REQUIRED'; message: string };

export function checkIssueTransition(action: string, status: IssueStatusKey, permissions: ReadonlySet<string>, comment?: string | null): IssueTransitionCheck {
  const t = (ISSUE_TRANSITIONS as Record<string, IssueTransition>)[action];
  if (!t || !t.from.includes(status)) return { ok: false, code: 'INVALID_TRANSITION', message: `“${action}” is not possible while the issue is ${(ISSUE_STATUS_LABEL[status] ?? status).toLowerCase()}` };
  if (!t.permissions.every((p) => permissions.has(p))) return { ok: false, code: 'FORBIDDEN', message: 'Only the Super Admin can do this' };
  if (t.commentRequired && !comment?.trim()) return { ok: false, code: 'COMMENT_REQUIRED', message: 'Please give a reason or instructions' };
  return { ok: true, transition: t };
}

/**
 * Largest issue the platform builds. A genuine limit, not a design rule: every page is rendered to
 * PDF and to e-paper images by a headless browser, which needs time and memory per page. 96 pages
 * covers the largest special editions; raise it only on a server with more memory.
 */
export const ISSUE_MAX_PAGES = 96;

/** Suggested page purposes (free text is allowed too). Auto-fill uses them to choose stories. */
export const PAGE_PURPOSES = [
  'Front Page', 'National News', 'International News', 'Maharashtra News', 'Mumbai News', 'Politics', 'Business', 'Legal',
  'Investigation', 'Technology', 'Sports', 'Entertainment', 'Lifestyle', 'Opinion', 'Special Reports', 'Advertisements', 'Editorial and Imprint',
] as const;

/** The e-newspaper exists ONLY in English and Hindi (publisher's rule). Website languages are separate. */
export const EPAPER_LANGUAGES = ['en', 'hi'] as const;
