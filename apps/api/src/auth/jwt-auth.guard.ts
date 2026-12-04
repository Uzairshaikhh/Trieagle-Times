import { Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RbacService } from '../rbac/rbac.service.js';
import { TokenService } from './token.service.js';
import type { AuthenticatedUser } from './auth.types.js';

const UNAUTH = (code: string, message = 'Authentication required') => new UnauthorizedException({ message, code });

/**
 * Global guard. Verifies the bearer access token AND that its session is still live,
 * so logout, "sign out everywhere" and reuse-detection revocations take effect
 * immediately rather than when the access token expires.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
    private readonly rbac: RbacService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw UNAUTH('NO_TOKEN');

    let claims;
    try {
      claims = this.tokens.verifyAccessToken(header.slice(7));
    } catch {
      throw UNAUTH('TOKEN_INVALID', 'Session expired. Please refresh.');
    }

    // The family must still have a live (un-revoked, unexpired) session. Rotation keeps the
    // family alive; logout, "sign out everywhere" and reuse detection revoke it, which
    // immediately invalidates every access token minted in that family.
    const session = await this.prisma.userSession.findFirst({
      where: { familyId: claims.fam, userId: claims.sub, revokedAt: null, absoluteExpiresAt: { gt: new Date() } },
      select: { user: { select: { id: true, email: true, displayName: true, status: true, mfaEnabled: true, mustChangePassword: true } } },
    });
    if (!session) throw UNAUTH('SESSION_REVOKED', 'Your session has ended. Please sign in again.');
    if (session.user.status !== 'ACTIVE') throw UNAUTH('ACCOUNT_INACTIVE', 'This account is not active.');

    const authz = await this.rbac.getAuthorization(session.user.id);
    req.user = {
      id: session.user.id,
      email: session.user.email,
      displayName: session.user.displayName,
      sessionId: claims.sid,
      mfaVerified: claims.mfa,
      mfaEnabled: session.user.mfaEnabled,
      requiresMfa: authz.requiresMfa,
      mustChangePassword: session.user.mustChangePassword,
      roles: authz.roles,
      permissions: authz.permissions,
    };
    return true;
  }
}
