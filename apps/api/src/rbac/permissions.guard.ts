import { ForbiddenException, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Permission } from '@trieagle/shared';
import { ALLOW_WITHOUT_MFA, ANY_PERMISSIONS, IS_PUBLIC, REQUIRED_PERMISSIONS } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';

/**
 * Global guard (runs after JwtAuthGuard).
 *  1. Privileged roles must have a two-factor-verified session for everything except
 *     the enrolment/sign-out endpoints marked @AllowWithoutMfa().
 *  2. Users holding an admin-issued temporary password must change it first.
 *  3. Routes declare @RequirePermissions(...) (all-of) and/or @RequireAnyPermission(...) (any-of).
 *  3. Authenticated routes without a permission declaration are limited to
 *     @AllowWithoutMfa() self-service endpoints — anything else is denied by default.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const user = ctx.switchToHttp().getRequest<{ user?: AuthenticatedUser }>().user;
    if (!user) throw new ForbiddenException({ message: 'Forbidden', code: 'NO_USER' });

    const allowWithoutMfa = this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_MFA, targets) ?? false;
    if (user.requiresMfa && !user.mfaVerified && !allowWithoutMfa)
      throw new ForbiddenException({
        message: user.mfaEnabled ? 'Two-factor verification required' : 'Set up two-factor authentication to continue',
        code: user.mfaEnabled ? 'MFA_REQUIRED' : 'MFA_ENROLLMENT_REQUIRED',
      });

    if (user.mustChangePassword && !allowWithoutMfa)
      throw new ForbiddenException({ message: 'Choose a new password to continue', code: 'PASSWORD_CHANGE_REQUIRED' });

    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(REQUIRED_PERMISSIONS, targets);
    const any = this.reflector.getAllAndOverride<Permission[] | undefined>(ANY_PERMISSIONS, targets);
    if (!required && !any) {
      if (allowWithoutMfa) return true;
      throw new ForbiddenException({ message: 'Route has no permission policy', code: 'NO_POLICY' });
    }
    const missing = (required ?? []).filter((p) => !user.permissions.has(p));
    if (missing.length) throw new ForbiddenException({ message: 'You do not have permission for this action', code: 'PERMISSION_DENIED', missing });
    if (any && !any.some((p) => user.permissions.has(p)))
      throw new ForbiddenException({ message: 'You do not have permission for this action', code: 'PERMISSION_DENIED', missing: any });
    return true;
  }
}
