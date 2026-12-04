import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { Permission } from '@trieagle/shared';
import { ALLOW_WITHOUT_MFA, ANY_PERMISSIONS, IS_PUBLIC, REQUIRED_PERMISSIONS } from '../common/decorators/auth.decorators.js';
import { PermissionsGuard } from './permissions.guard.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';

function ctx(meta: Record<string, unknown>, user?: Partial<AuthenticatedUser>) {
  const handler = () => undefined;
  for (const [k, v] of Object.entries(meta)) Reflect.defineMetadata(k, v, handler);
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as any;
}

const user = (perms: Permission[], o: Partial<AuthenticatedUser> = {}): Partial<AuthenticatedUser> => ({
  id: 'u1',
  permissions: new Set(perms),
  requiresMfa: false,
  mfaVerified: false,
  mfaEnabled: false,
  mustChangePassword: false,
  ...o,
});

const guard = new PermissionsGuard(new Reflector());
const code = (fn: () => unknown) => {
  try {
    fn();
    return 'ALLOWED';
  } catch (e) {
    return ((e as ForbiddenException).getResponse() as { code: string }).code;
  }
};

describe('PermissionsGuard', () => {
  it('allows public routes without a user', () => {
    expect(guard.canActivate(ctx({ [IS_PUBLIC]: true }))).toBe(true);
  });
  it('requires every listed permission', () => {
    const c = ctx({ [REQUIRED_PERMISSIONS]: ['articles.review', 'articles.approve'] }, user(['articles.review']));
    expect(code(() => guard.canActivate(c))).toBe('PERMISSION_DENIED');
    const ok = ctx({ [REQUIRED_PERMISSIONS]: ['articles.review', 'articles.approve'] }, user(['articles.review', 'articles.approve']));
    expect(guard.canActivate(ok)).toBe(true);
  });
  it('denies by default when a route declares no policy', () => {
    expect(code(() => guard.canActivate(ctx({}, user(['articles.read']))))).toBe('NO_POLICY');
  });
  it('blocks privileged users without a two-factor-verified session', () => {
    const c = ctx({ [REQUIRED_PERMISSIONS]: ['dashboard.read'] }, user(['dashboard.read'], { requiresMfa: true }));
    expect(code(() => guard.canActivate(c))).toBe('MFA_ENROLLMENT_REQUIRED');
    const enrolled = ctx({ [REQUIRED_PERMISSIONS]: ['dashboard.read'] }, user(['dashboard.read'], { requiresMfa: true, mfaEnabled: true }));
    expect(code(() => guard.canActivate(enrolled))).toBe('MFA_REQUIRED');
  });
  it('lets privileged users reach enrolment endpoints before 2FA', () => {
    expect(guard.canActivate(ctx({ [ALLOW_WITHOUT_MFA]: true }, user([], { requiresMfa: true })))).toBe(true);
  });
  it('allows privileged users once the session is 2FA-verified', () => {
    const c = ctx({ [REQUIRED_PERMISSIONS]: ['roles.manage'] }, user(['roles.manage'], { requiresMfa: true, mfaVerified: true }));
    expect(guard.canActivate(c)).toBe(true);
  });
  it('any-of policies accept one matching permission', () => {
    expect(guard.canActivate(ctx({ [ANY_PERMISSIONS]: ['articles.read', 'articles.read_own'] }, user(['articles.read_own'])))).toBe(true);
    expect(code(() => guard.canActivate(ctx({ [ANY_PERMISSIONS]: ['articles.read', 'articles.read_own'] }, user(['media.read']))))).toBe('PERMISSION_DENIED');
  });
  it('blocks everything except self-service while a password change is pending', () => {
    const c = ctx({ [REQUIRED_PERMISSIONS]: ['articles.read'] }, user(['articles.read'], { mustChangePassword: true }));
    expect(code(() => guard.canActivate(c))).toBe('PASSWORD_CHANGE_REQUIRED');
    expect(guard.canActivate(ctx({ [ALLOW_WITHOUT_MFA]: true }, user([], { mustChangePassword: true })))).toBe(true);
  });
});
