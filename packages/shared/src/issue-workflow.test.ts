import { describe, expect, it } from 'vitest';
import { canEditIssue, checkIssueTransition, issueActionsFor } from './issue-workflow.js';
import { SYSTEM_ROLES } from './roles.js';

const perms = (key: string) => new Set(SYSTEM_ROLES.find((r) => r.key === key)!.permissions as string[]);

describe('two-level issue workflow', () => {
  it('only the Super Admin holds final authority among system roles', () => {
    for (const r of SYSTEM_ROLES) {
      const p = new Set(r.permissions as string[]);
      const final = p.has('issues.approve') && p.has('issues.publish') && p.has('issues.export_print');
      expect([r.key, final]).toEqual([r.key, r.key === 'SUPER_ADMIN']);
    }
  });
  it('admins and designers submit; they cannot approve, publish or reject', () => {
    for (const role of ['NEWSPAPER_DESIGNER', 'EDITOR', 'EDITOR_IN_CHIEF', 'ADMINISTRATOR']) {
      const p = perms(role);
      if (p.has('issues.submit')) expect(issueActionsFor('IN_DESIGN', p)).toContain('submit');
      expect(issueActionsFor('PENDING_APPROVAL', p)).not.toContain('approve_publish');
    }
    expect(checkIssueTransition('approve_publish', 'PENDING_APPROVAL', perms('NEWSPAPER_DESIGNER'))).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });
  it('the Super Admin approves and publishes, requests corrections or rejects (with a reason)', () => {
    const sa = perms('SUPER_ADMIN');
    expect(issueActionsFor('PENDING_APPROVAL', sa).sort()).toEqual(['approve_publish', 'reject', 'request_corrections']);
    expect(checkIssueTransition('reject', 'PENDING_APPROVAL', sa)).toMatchObject({ code: 'COMMENT_REQUIRED' });
    expect(checkIssueTransition('request_corrections', 'PENDING_APPROVAL', sa, 'Fix p.2 caption').ok).toBe(true);
  });
  it('only the Super Admin publishes straight from design (their own issues; admins must submit)', () => {
    // Since 2026-12-05 the Super Admin may publish an issue they prepared without the approval queue
    // (the service checks it is their own); every publishing gate (preflight, compliance) still applies.
    expect(checkIssueTransition('approve_publish', 'IN_DESIGN', perms('SUPER_ADMIN')).ok).toBe(true);
    expect(checkIssueTransition('approve_publish', 'IN_DESIGN', perms('NEWSPAPER_DESIGNER'))).toMatchObject({ ok: false });
    expect(checkIssueTransition('approve_publish', 'PUBLISHED', perms('SUPER_ADMIN'))).toMatchObject({ code: 'INVALID_TRANSITION' });
  });
  it('corrections reopen the issue for the admin; a submitted issue is editable only by the Super Admin', () => {
    expect(issueActionsFor('REVISION_REQUESTED', perms('NEWSPAPER_DESIGNER'))).toEqual(['submit']);
    expect(canEditIssue('REVISION_REQUESTED', perms('NEWSPAPER_DESIGNER'))).toBe(true);
    expect(canEditIssue('PENDING_APPROVAL', perms('NEWSPAPER_DESIGNER'))).toBe(false);
    expect(canEditIssue('PENDING_APPROVAL', perms('SUPER_ADMIN'))).toBe(true);
    for (const s of ['PUBLISHED', 'REJECTED', 'ARCHIVED']) expect(canEditIssue(s, perms('SUPER_ADMIN'))).toBe(false);
  });
});
