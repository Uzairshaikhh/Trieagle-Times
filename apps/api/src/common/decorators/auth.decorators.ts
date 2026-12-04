import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Permission } from '@trieagle/shared';
import type { AuthenticatedUser } from '../../auth/auth.types.js';

export const IS_PUBLIC = 'tt:isPublic';
export const REQUIRED_PERMISSIONS = 'tt:requiredPermissions';
export const ALLOW_WITHOUT_MFA = 'tt:allowWithoutMfa';
export const ANY_PERMISSIONS = 'tt:anyPermissions';

/** Route needs no authentication (public website endpoints, login). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Caller must hold ALL listed permissions. */
export const RequirePermissions = (...permissions: Permission[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);

/** Caller must hold AT LEAST ONE listed permission (e.g. articles.read OR articles.read_own); services then scope the data. */
export const RequireAnyPermission = (...permissions: Permission[]) => SetMetadata(ANY_PERMISSIONS, permissions);

/** Reachable by a privileged user who has not yet completed two-factor enrolment. */
export const AllowWithoutMfa = () => SetMetadata(ALLOW_WITHOUT_MFA, true);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
  return ctx.switchToHttp().getRequest().user as AuthenticatedUser;
});
