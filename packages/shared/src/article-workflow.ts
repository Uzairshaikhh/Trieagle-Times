import type { Permission } from './permissions.js';

/**
 * Editorial workflow state machine — the single source of truth used by the API (to
 * enforce) and the admin (to show only the actions a user may take).
 *
 * Draft → Submitted → Under review → Approved → Scheduled → Published, with
 * Returned for revision, Rejected and Archived. Corrections are separate records; a
 * corrected article remains Published.
 */
export const ARTICLE_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'RETURNED_FOR_REVISION',
  'APPROVED',
  'SCHEDULED',
  'PUBLISHED',
  'REJECTED',
  'ARCHIVED',
] as const;
export type ArticleStatusKey = (typeof ARTICLE_STATUSES)[number];

export const ARTICLE_ACTIONS = ['submit', 'start_review', 'return', 'approve', 'reject', 'schedule', 'unschedule', 'publish', 'unpublish', 'archive', 'restore', 'reopen'] as const;
export type ArticleAction = (typeof ARTICLE_ACTIONS)[number];

interface TransitionRule {
  from: readonly ArticleStatusKey[];
  to: ArticleStatusKey;
  /** Any one of these permissions suffices. `*_own` permissions also require authorship. */
  permissions: readonly Permission[];
  ownOnly?: Permission[];
  commentRequired?: boolean;
  label: string;
}

export const TRANSITIONS: Record<ArticleAction, TransitionRule> = {
  submit: { from: ['DRAFT', 'RETURNED_FOR_REVISION'], to: 'SUBMITTED', permissions: ['articles.submit'], label: 'Submit for review' },
  start_review: { from: ['SUBMITTED'], to: 'UNDER_REVIEW', permissions: ['articles.review'], label: 'Start review' },
  return: { from: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'], to: 'RETURNED_FOR_REVISION', permissions: ['articles.review'], commentRequired: true, label: 'Return for revision' },
  approve: { from: ['UNDER_REVIEW'], to: 'APPROVED', permissions: ['articles.approve'], label: 'Approve' },
  reject: { from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'REJECTED', permissions: ['articles.reject'], commentRequired: true, label: 'Reject' },
  schedule: { from: ['APPROVED'], to: 'SCHEDULED', permissions: ['articles.publish'], label: 'Schedule' },
  unschedule: { from: ['SCHEDULED'], to: 'APPROVED', permissions: ['articles.publish'], label: 'Unschedule' },
  publish: { from: ['APPROVED', 'SCHEDULED'], to: 'PUBLISHED', permissions: ['articles.publish'], label: 'Publish now' },
  unpublish: { from: ['PUBLISHED'], to: 'APPROVED', permissions: ['articles.publish'], commentRequired: true, label: 'Unpublish' },
  archive: { from: ['PUBLISHED', 'APPROVED', 'REJECTED'], to: 'ARCHIVED', permissions: ['articles.archive'], label: 'Archive' },
  restore: { from: ['ARCHIVED'], to: 'APPROVED', permissions: ['articles.archive'], label: 'Restore' },
  reopen: { from: ['REJECTED'], to: 'DRAFT', permissions: ['articles.update', 'articles.update_own'], ownOnly: ['articles.update_own'], label: 'Reopen as draft' },
};

/** Statuses in which the body/metadata may be edited, by edit scope. */
export const EDITABLE_BY_AUTHOR: readonly ArticleStatusKey[] = ['DRAFT', 'RETURNED_FOR_REVISION'];
export const EDITABLE_BY_EDITOR: readonly ArticleStatusKey[] = ['DRAFT', 'RETURNED_FOR_REVISION', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED'];

export interface WorkflowActor {
  id: string;
  permissions: ReadonlySet<string>;
}
export interface WorkflowArticle {
  status: ArticleStatusKey;
  authorId: string;
}
export interface WorkflowPolicy {
  /** When false (default), nobody may approve or publish an article they wrote. */
  allowSelfApproval: boolean;
}

export type TransitionCheck = { ok: true; to: ArticleStatusKey } | { ok: false; reason: string; code: string };

/** Stages from which the Super Admin may publish or schedule directly (no review steps, no second person). */
export const SUPER_ADMIN_DIRECT_FROM: readonly ArticleStatusKey[] = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED_FOR_REVISION', 'APPROVED'];
/** The Super Admin is the platform's final authority (the only role holding roles.manage). */
export const isSuperAdmin = (actor: WorkflowActor) => actor.permissions.has('roles.manage');

export function checkTransition(action: ArticleAction, article: WorkflowArticle, actor: WorkflowActor, policy: WorkflowPolicy, comment?: string): TransitionCheck {
  const rule = TRANSITIONS[action];
  if (!rule) return { ok: false, code: 'UNKNOWN_ACTION', reason: 'Unknown action' };
  // Super Admin: publish or schedule straight away, own stories included. An admin's story must have
  // been submitted first (drafts still being written are not published over the writer's head).
  if ((action === 'publish' || action === 'schedule') && isSuperAdmin(actor) && actor.permissions.has('articles.publish') && SUPER_ADMIN_DIRECT_FROM.includes(article.status)) {
    const unsubmitted = article.status === 'DRAFT' || article.status === 'RETURNED_FOR_REVISION';
    if (!unsubmitted || article.authorId === actor.id) return { ok: true, to: rule.to };
  }
  if (!rule.from.includes(article.status))
    return { ok: false, code: 'INVALID_TRANSITION', reason: `Cannot ${rule.label.toLowerCase()} an article that is ${article.status.replace(/_/g, ' ').toLowerCase()}` };
  const isAuthor = article.authorId === actor.id;
  const allowed = rule.permissions.some((p) => actor.permissions.has(p) && (!rule.ownOnly?.includes(p) || isAuthor));
  if (!allowed) return { ok: false, code: 'PERMISSION_DENIED', reason: 'You do not have permission for this action' };
  if (action === 'submit' && !isAuthor && !actor.permissions.has('articles.update'))
    return { ok: false, code: 'PERMISSION_DENIED', reason: 'Only the author or an editor can submit this article' };
  if ((action === 'approve' || action === 'publish' || action === 'schedule') && isAuthor && !policy.allowSelfApproval)
    return { ok: false, code: 'SELF_APPROVAL', reason: 'Separation of duties: another editor must approve or publish your own article' };
  if (rule.commentRequired && !comment?.trim()) return { ok: false, code: 'COMMENT_REQUIRED', reason: 'A comment is required for this action' };
  return { ok: true, to: rule.to };
}

export function availableActions(article: WorkflowArticle, actor: WorkflowActor, policy: WorkflowPolicy): ArticleAction[] {
  return ARTICLE_ACTIONS.filter((a) => {
    const r = checkTransition(a, article, actor, policy, 'x');
    return r.ok;
  });
}

export function canEditArticle(article: WorkflowArticle, actor: WorkflowActor): boolean {
  if (actor.permissions.has('articles.update') && EDITABLE_BY_EDITOR.includes(article.status)) return true;
  return actor.permissions.has('articles.update_own') && article.authorId === actor.id && EDITABLE_BY_AUTHOR.includes(article.status);
}

export function canReadArticle(article: WorkflowArticle, actor: WorkflowActor): boolean {
  return actor.permissions.has('articles.read') || (actor.permissions.has('articles.read_own') && article.authorId === actor.id);
}
