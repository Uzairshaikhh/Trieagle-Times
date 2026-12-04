import { describe, expect, it } from 'vitest';
import { randomInt } from 'node:crypto';
import { SYSTEM_ROLES } from '@trieagle/shared';
import { canGrant, dominates, missingFrom, temporaryPassword } from './escalation.js';

const perms = (k: string) => new Set<string>(SYSTEM_ROLES.find((r) => r.key === k)!.permissions);

describe('privilege escalation guards', () => {
  it('Administrator cannot grant Super Admin or manage a Super Admin', () => {
    expect(canGrant(perms('ADMINISTRATOR'), perms('SUPER_ADMIN'))).toBe(false);
    expect(dominates(perms('ADMINISTRATOR'), perms('SUPER_ADMIN'))).toBe(false);
    expect(missingFrom(perms('ADMINISTRATOR'), perms('SUPER_ADMIN'))).toContain('roles.manage');
  });
  it('Administrator can grant Reporter and Editor', () => {
    expect(canGrant(perms('ADMINISTRATOR'), perms('REPORTER'))).toBe(true);
    expect(canGrant(perms('ADMINISTRATOR'), perms('EDITOR'))).toBe(true);
  });
  it('Administrator cannot grant Editor-in-Chief (compliance override)', () => {
    expect(canGrant(perms('ADMINISTRATOR'), perms('EDITOR_IN_CHIEF'))).toBe(false);
  });
  it('Super Admin dominates everyone', () => {
    for (const r of SYSTEM_ROLES) expect(dominates(perms('SUPER_ADMIN'), r.permissions)).toBe(true);
  });
  it('temporary passwords are well-formed and pass the policy length', () => {
    const p = temporaryPassword(randomInt);
    expect(p).toMatch(/^([A-HJ-NP-Za-km-np-z2-9]{5}-){3}[A-HJ-NP-Za-km-np-z2-9]{5}$/);
    expect(p.length).toBeGreaterThanOrEqual(12);
  });
});
