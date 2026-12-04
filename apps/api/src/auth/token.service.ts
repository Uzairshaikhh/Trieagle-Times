import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'node:crypto';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { sha256 } from '../common/crypto/field-encryption.js';
import type { RequestMeta } from '../common/http/request-context.js';
import type { AccessTokenClaims, IssuedTokens } from './auth.types.js';

const DAY = 86_400_000;

/**
 * Session & token lifecycle.
 *
 *  • Access token: short-lived HS256 JWT bound to a session id (`sid`).
 *  • Refresh token: 256-bit opaque random value; only its SHA-256 is stored.
 *  • Rotation: every refresh atomically retires the presented token and issues a new
 *    one in the same family. Presenting a retired token = theft signal → the whole
 *    family is revoked and the event is audit-logged.
 *  • Sessions also have an absolute lifetime that rotation cannot extend.
 */
/** Window in which a just-rotated refresh token is treated as a concurrent refresh, not reuse. */
export const ROTATION_GRACE_MS = 20_000;
type SessionRow = NonNullable<Awaited<ReturnType<PrismaService['userSession']['findUnique']>>>;

@Injectable()
export class TokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private newRefreshToken() {
    return randomBytes(32).toString('base64url');
  }

  signAccessToken(userId: string, sessionId: string, familyId: string, mfa: boolean): string {
    const claims: AccessTokenClaims = { sub: userId, sid: sessionId, fam: familyId, mfa, typ: 'access' };
    return this.jwt.sign(claims, { secret: this.env.JWT_ACCESS_SECRET, expiresIn: this.env.JWT_ACCESS_TTL_SECONDS, algorithm: 'HS256' });
  }

  verifyAccessToken(token: string): AccessTokenClaims {
    const claims = this.jwt.verify<AccessTokenClaims>(token, { secret: this.env.JWT_ACCESS_SECRET, algorithms: ['HS256'] });
    if (claims.typ !== 'access') throw new UnauthorizedException('Invalid token type');
    return claims;
  }

  async issueSession(userId: string, mfaVerified: boolean, meta: Partial<RequestMeta>): Promise<IssuedTokens> {
    const now = Date.now();
    const refreshToken = this.newRefreshToken();
    const absoluteExpiresAt = new Date(now + this.env.SESSION_ABSOLUTE_TTL_DAYS * DAY);
    const expiresAt = new Date(Math.min(now + this.env.REFRESH_TOKEN_TTL_DAYS * DAY, absoluteExpiresAt.getTime()));
    const session = await this.prisma.userSession.create({
      data: {
        userId,
        familyId: randomUUID(),
        refreshTokenHash: sha256(refreshToken),
        mfaVerified,
        expiresAt,
        absoluteExpiresAt,
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    return this.tokens(userId, session.id, session.familyId, mfaVerified, refreshToken, expiresAt);
  }

  async rotate(presented: string, meta: Partial<RequestMeta>): Promise<IssuedTokens & { userId: string }> {
    const found = await this.prisma.userSession.findUnique({ where: { refreshTokenHash: sha256(presented) } });
    if (!found) throw new UnauthorizedException({ message: 'Session not found', code: 'SESSION_INVALID' });
    return this.rotateRow(found, meta, 0);
  }

  /**
   * A token rotated moments ago is still presented when a page reloads or a second tab refreshes
   * while the first refresh is in flight. Within ROTATION_GRACE_MS that is a race, not theft:
   * continue from the family's live successor. Later reuse revokes the whole family.
   */
  private async liveSuccessor(row: SessionRow, now: Date): Promise<SessionRow | null> {
    let cur: SessionRow | null = row;
    for (let hop = 0; cur && hop < 5; hop++) {
      if (!cur.revokedAt) return cur;
      if (cur.revokedReason !== 'rotated' || !cur.rotatedAt || now.getTime() - cur.rotatedAt.getTime() > ROTATION_GRACE_MS || !cur.replacedById) return null;
      cur = await this.prisma.userSession.findUnique({ where: { id: cur.replacedById } });
    }
    return null;
  }

  private async rotateRow(found: SessionRow, meta: Partial<RequestMeta>, depth: number): Promise<IssuedTokens & { userId: string }> {
    const now = new Date();
    let session = found;
    if (session.revokedAt) {
      const live = depth < 3 ? await this.liveSuccessor(session, now) : null;
      if (live) session = live;
      else {
        if (session.revokedReason === 'rotated') await this.handleReuse(session.familyId, session.userId, meta);
        throw new UnauthorizedException({ message: 'Session is no longer valid', code: 'SESSION_REVOKED' });
      }
    }
    if (session.expiresAt <= now || session.absoluteExpiresAt <= now)
      throw new UnauthorizedException({ message: 'Session expired', code: 'SESSION_EXPIRED' });

    const user = await this.prisma.user.findUnique({ where: { id: session.userId }, select: { status: true } });
    if (user?.status !== 'ACTIVE') {
      await this.revokeFamily(session.familyId, 'user_inactive');
      throw new UnauthorizedException({ message: 'Account is not active', code: 'ACCOUNT_INACTIVE' });
    }

    const refreshToken = this.newRefreshToken();
    const expiresAt = new Date(Math.min(now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * DAY, session.absoluteExpiresAt.getTime()));

    const next = await this.prisma.$transaction(async (tx) => {
      // Atomic claim: only one concurrent request can retire this token.
      const claimed = await tx.userSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'rotated', rotatedAt: now, lastUsedAt: now },
      });
      if (claimed.count !== 1) return null;
      const created = await tx.userSession.create({
        data: {
          userId: session.userId,
          familyId: session.familyId,
          refreshTokenHash: sha256(refreshToken),
          mfaVerified: session.mfaVerified,
          expiresAt,
          absoluteExpiresAt: session.absoluteExpiresAt,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
      await tx.userSession.update({ where: { id: session.id }, data: { replacedById: created.id } });
      return created;
    });

    if (!next) {
      // Lost a race with a concurrent refresh of the same token: continue from its successor.
      const again = depth < 3 ? await this.prisma.userSession.findUnique({ where: { id: session.id } }) : null;
      if (again) return this.rotateRow(again, meta, depth + 1);
      await this.handleReuse(session.familyId, session.userId, meta);
      throw new UnauthorizedException({ message: 'Session is no longer valid', code: 'SESSION_REVOKED' });
    }
    return { ...this.tokens(session.userId, next.id, next.familyId, next.mfaVerified, refreshToken, expiresAt), userId: session.userId };
  }

  private async handleReuse(familyId: string, userId: string, meta: Partial<RequestMeta>) {
    await this.revokeFamily(familyId, 'reuse_detected');
    await this.audit.log({ action: 'auth.refresh.reuse_detected', actorId: userId, entityType: 'UserSession', entityId: familyId, meta });
  }

  async revokeByRefreshToken(presented: string, reason = 'logout'): Promise<string | null> {
    const session = await this.prisma.userSession.findUnique({ where: { refreshTokenHash: sha256(presented) } });
    if (!session) return null;
    await this.revokeFamily(session.familyId, reason);
    return session.userId;
  }

  async revokeSession(sessionId: string, reason: string) {
    const s = await this.prisma.userSession.findUnique({ where: { id: sessionId }, select: { familyId: true } });
    if (s) await this.revokeFamily(s.familyId, reason);
  }

  async revokeFamily(familyId: string, reason: string) {
    await this.prisma.userSession.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
  }

  async revokeAllForUser(userId: string, reason: string) {
    await this.prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
  }

  private tokens(userId: string, sessionId: string, familyId: string, mfa: boolean, refreshToken: string, refreshTokenExpiresAt: Date): IssuedTokens {
    return {
      accessToken: this.signAccessToken(userId, sessionId, familyId, mfa),
      accessTokenExpiresIn: this.env.JWT_ACCESS_TTL_SECONDS,
      refreshToken,
      refreshTokenExpiresAt,
      sessionId,
    };
  }
}
