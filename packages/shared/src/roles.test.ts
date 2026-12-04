import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, SYSTEM_ROLES, SYSTEM_ROLE_KEYS, isPermission, isValidPageCount, effectivePpi } from './index.js';

describe('permission catalogue', () => {
  it('has unique permission keys', () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
  });
  it('defines every system role exactly once', () => {
    expect(SYSTEM_ROLES.map((r) => r.key).sort()).toEqual([...SYSTEM_ROLE_KEYS].sort());
  });
  it('only references catalogued permissions', () => {
    for (const role of SYSTEM_ROLES) for (const perm of role.permissions) expect(isPermission(perm), `${role.key}:${perm}`).toBe(true);
  });
});

describe('role policy', () => {
  const role = (k: string) => SYSTEM_ROLES.find((r) => r.key === k)!;
  it('reporters cannot publish, approve or review', () => {
    const perms = role('REPORTER').permissions;
    for (const forbidden of ['articles.publish', 'articles.approve', 'articles.review', 'articles.update', 'articles.read'])
      expect(perms).not.toContain(forbidden);
  });
  it('only Super Admin can manage roles', () => {
    for (const r of SYSTEM_ROLES) expect(r.permissions.includes('roles.manage')).toBe(r.key === 'SUPER_ADMIN');
  });
  it('compliance overrides are limited to Super Admin and Editor-in-Chief', () => {
    const holders = SYSTEM_ROLES.filter((r) => r.permissions.includes('compliance.override')).map((r) => r.key);
    expect(holders.sort()).toEqual(['EDITOR_IN_CHIEF', 'SUPER_ADMIN']);
  });
  it('roles that handle money, applicant PII or publishing require MFA', () => {
    for (const k of ['SUPER_ADMIN', 'ADMINISTRATOR', 'EDITOR_IN_CHIEF', 'EDITOR', 'HR_MANAGER', 'ADVERTISING_MANAGER'])
      expect(role(k).requiresMfa).toBe(true);
  });
  it('has no duplicate permissions inside a role', () => {
    for (const r of SYSTEM_ROLES) expect(new Set(r.permissions).size, r.key).toBe(r.permissions.length);
  });
});

describe('print helpers', () => {
  it('accepts only multiples of four pages', () => {
    expect([4, 8, 12].every(isValidPageCount)).toBe(true);
    expect([0, 2, 6, 5.5].some(isValidPageCount)).toBe(false);
  });
  it('computes effective ppi', () => {
    expect(Math.round(effectivePpi(3000, 254))).toBe(300);
  });
});
