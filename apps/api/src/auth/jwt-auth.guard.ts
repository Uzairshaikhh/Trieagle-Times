import { Inject, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Permission } from '@trieagle/shared';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RbacService } from '../rbac/rbac.service.js';
import { TokenService } from './token.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import { ENV, type Env } from '../config/env.js';
import { layoutRouteAllowed, verifyLayoutToken } from '../common/layout-token.js';

/** What the server's layout run may do on the automatic Hindi issue (never more than the actor has). */
const LAYOUT_PERMISSIONS: Permission[] = ['issues.read', 'issues.update', 'designer.use'];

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
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const header = req.headers.authorization;
    const layout = req.headers['x-tt-layout'];
    if (!header && typeof layout === 'string') {
      req.user = await this.layoutUser(layout, req.method, req.originalUrl ?? req.url);
      return true;
    }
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

  /**
   * The server's own layout run for an automatic Hindi issue: only that issue, only its page
   * routes, only while it is unpublished, and only with page-design permissions the acting
   * person (who published the English issue) actually holds.
   */
  private async layoutUser(token: string, method: string, url: string): Promise<AuthenticatedUser> {
    const c = verifyLayoutToken(this.env.FIELD_ENCRYPTION_KEY, token);
    if (!c) throw UNAUTH('TOKEN_INVALID', 'Layout token invalid or expired');
    if (!layoutRouteAllowed(method, url, c.i)) throw UNAUTH('TOKEN_SCOPE', 'Layout token not valid for this request');
    const n = await this.prisma.newspaper.findUnique({ where: { id: c.i }, select: { autoSourceId: true, status: true } });
    if (!n?.autoSourceId || n.status === 'PUBLISHED' || n.status === 'ARCHIVED') throw UNAUTH('TOKEN_SCOPE', 'Layout token not valid for this issue');
    const user = await this.prisma.user.findUnique({ where: { id: c.a }, select: { id: true, email: true, displayName: true, status: true, mfaEnabled: true } });
    if (!user || user.status !== 'ACTIVE') throw UNAUTH('ACCOUNT_INACTIVE', 'This account is not active.');
    const authz = await this.rbac.getAuthorization(user.id);
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      sessionId: 'layout',
      mfaVerified: true,
      mfaEnabled: user.mfaEnabled,
      requiresMfa: false,
      mustChangePassword: false,
      roles: authz.roles,
      permissions: new Set(LAYOUT_PERMISSIONS.filter((p) => authz.permissions.has(p))),
    };
  }
}
