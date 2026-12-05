import { describe, expect, it } from 'vitest';
import { availableActions, canEditArticle, checkTransition, SYSTEM_ROLES, type WorkflowActor } from './index.js';

const actor = (role: string, id = role): WorkflowActor => ({ id, permissions: new Set(SYSTEM_ROLES.find((r) => r.key === role)!.permissions) });
const reporter = actor('REPORTER', 'rep');
const editor = actor('EDITOR', 'ed');
const eic = actor('EDITOR_IN_CHIEF', 'eic');
const strict = { allowSelfApproval: false };

describe('article workflow', () => {
  it('runs the full happy path', () => {
    let a = { status: 'DRAFT' as const, authorId: 'rep' } as { status: any; authorId: string };
    for (const [action, who, to] of [
      ['submit', reporter, 'SUBMITTED'],
      ['start_review', editor, 'UNDER_REVIEW'],
      ['approve', editor, 'APPROVED'],
      ['schedule', editor, 'SCHEDULED'],
      ['publish', editor, 'PUBLISHED'],
      ['archive', eic, 'ARCHIVED'],
    ] as const) {
      const r = checkTransition(action, a, who, strict);
      expect(r, `${action}`).toEqual({ ok: true, to });
      a = { ...a, status: to };
    }
  });
  it('reporters can never review, approve or publish', () => {
    for (const status of ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] as const)
      for (const action of ['start_review', 'approve', 'publish', 'reject'] as const)
        expect(checkTransition(action, { status, authorId: 'rep' }, reporter, strict).ok).toBe(false);
  });
  it('reporters cannot submit someone else’s draft', () => {
    expect(checkTransition('submit', { status: 'DRAFT', authorId: 'other' }, reporter, strict)).toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
  });
  it('enforces separation of duties unless policy allows self-approval', () => {
    const own = { status: 'UNDER_REVIEW' as const, authorId: 'ed' };
    expect(checkTransition('approve', own, editor, strict)).toMatchObject({ ok: false, code: 'SELF_APPROVAL' });
    expect(checkTransition('approve', own, editor, { allowSelfApproval: true }).ok).toBe(true);
    expect(checkTransition('publish', { status: 'APPROVED', authorId: 'ed' }, editor, strict)).toMatchObject({ code: 'SELF_APPROVAL' });
  });
  it('requires a comment to return, reject or unpublish', () => {
    expect(checkTransition('return', { status: 'UNDER_REVIEW', authorId: 'rep' }, editor, strict)).toMatchObject({ code: 'COMMENT_REQUIRED' });
    expect(checkTransition('return', { status: 'UNDER_REVIEW', authorId: 'rep' }, editor, strict, 'Needs a second source').ok).toBe(true);
    expect(checkTransition('reject', { status: 'SUBMITTED', authorId: 'rep' }, editor, strict, '  ')).toMatchObject({ code: 'COMMENT_REQUIRED' });
  });
  it('rejects impossible transitions', () => {
    expect(checkTransition('publish', { status: 'DRAFT', authorId: 'rep' }, eic, strict)).toMatchObject({ code: 'INVALID_TRANSITION' });
    expect(checkTransition('approve', { status: 'SUBMITTED', authorId: 'rep' }, eic, strict)).toMatchObject({ code: 'INVALID_TRANSITION' });
  });
  it('only the author may reopen a rejected story via update_own', () => {
    expect(checkTransition('reopen', { status: 'REJECTED', authorId: 'rep' }, reporter, strict).ok).toBe(true);
    expect(checkTransition('reopen', { status: 'REJECTED', authorId: 'x' }, reporter, strict).ok).toBe(false);
  });
  it('lists available actions', () => {
    expect(availableActions({ status: 'SUBMITTED', authorId: 'rep' }, editor, strict).sort()).toEqual(['reject', 'return', 'start_review']);
    expect(availableActions({ status: 'DRAFT', authorId: 'rep' }, reporter, strict)).toEqual(['submit']);
  });
  it('edit rights: reporters only own drafts/returned; editors through publication', () => {
    expect(canEditArticle({ status: 'DRAFT', authorId: 'rep' }, reporter)).toBe(true);
    expect(canEditArticle({ status: 'SUBMITTED', authorId: 'rep' }, reporter)).toBe(false);
    expect(canEditArticle({ status: 'DRAFT', authorId: 'x' }, reporter)).toBe(false);
    expect(canEditArticle({ status: 'PUBLISHED', authorId: 'x' }, editor)).toBe(true);
    expect(canEditArticle({ status: 'ARCHIVED', authorId: 'x' }, editor)).toBe(false);
  });
  it('the Super Admin publishes directly, own stories included; others keep the review path', () => {
    const sa = actor('SUPER_ADMIN', 'sa');
    for (const status of ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED_FOR_REVISION', 'APPROVED'] as const) {
      expect(checkTransition('publish', { status, authorId: 'sa' }, sa, strict)).toEqual({ ok: true, to: 'PUBLISHED' });
    }
    expect(checkTransition('publish', { status: 'PUBLISHED', authorId: 'sa' }, sa, strict).ok).toBe(false);
    // An admin's story: publishable once submitted, not while still a draft.
    expect(checkTransition('publish', { status: 'SUBMITTED', authorId: 'adm' }, sa, strict).ok).toBe(true);
    expect(checkTransition('publish', { status: 'DRAFT', authorId: 'adm' }, sa, strict).ok).toBe(false);
    const admin = actor('ADMINISTRATOR', 'adm');
    expect(checkTransition('publish', { status: 'DRAFT', authorId: 'adm' }, admin, strict).ok).toBe(false);
    expect(checkTransition('approve', { status: 'UNDER_REVIEW', authorId: 'adm' }, admin, strict)).toMatchObject({ ok: false, code: 'SELF_APPROVAL' });
  });
});
