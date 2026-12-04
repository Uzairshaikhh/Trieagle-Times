import { ForbiddenException, Injectable, UnauthorizedException, BadRequestException, Inject } from '@nestjs/common';
import { passwordSchema } from '@trieagle/validation';
import { JwtService } from '@nestjs/jwt';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { RbacService } from '../rbac/rbac.service.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';
import { MfaService } from './mfa.service.js';
import type { AuthenticatedUser, IssuedTokens, LoginResult, MfaChallengeClaims } from './auth.types.js';

export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MINUTES = 15;
const CHALLENGE_TTL_SECONDS = 300;

const INVALID = () => new UnauthorizedException({ message: 'Invalid email or password', code: 'INVALID_CREDENTIALS' });

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly mfa: MfaService,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async login(email: string, password: string, meta: Partial<RequestMeta>, panel?: 'super-admin' | 'admin'): Promise<LoginResult> {
    const user = await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user) {
      await this.passwords.burn(password);
      await this.audit.log({ action: 'auth.login.unknown_account', metadata: { email }, meta });
      throw INVALID();
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.audit.log({ action: 'auth.login.locked', actorId: user.id, meta });
      throw new UnauthorizedException({ message: 'Account temporarily locked after repeated failures. Try again later.', code: 'ACCOUNT_LOCKED' });
    }

    const ok = await this.passwords.verify(user.passwordHash, password);
    if (!ok) {
      const failed = user.failedLoginCount + 1;
      const lock = failed >= MAX_FAILED_LOGINS;
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : undefined },
      });
      await this.audit.log({ action: lock ? 'auth.login.lockout' : 'auth.login.failure', actorId: user.id, meta });
      throw INVALID();
    }

    if (user.status !== 'ACTIVE') {
      await this.audit.log({ action: 'auth.login.inactive', actorId: user.id, meta });
      throw new ForbiddenException({ message: 'This account is not active.', code: 'ACCOUNT_INACTIVE' });
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });

    // Separate panels: Super Admin accounts sign in on the Super Admin panel only, and
    // other staff on the Admin panel only. Checked before any token is issued.
    if (panel) {
      const isSuper = (await this.prisma.userRole.count({ where: { userId: user.id, role: { key: 'SUPER_ADMIN' } } })) > 0;
      if (panel === 'super-admin' && !isSuper) {
        await this.audit.log({ action: 'auth.login.wrong_panel', actorId: user.id, metadata: { panel }, meta });
        throw new ForbiddenException({ message: 'This is the Super Admin sign-in. Please use the Admin sign-in at /admin/login.', code: 'WRONG_PANEL' });
      }
      if (panel === 'admin' && isSuper) {
        await this.audit.log({ action: 'auth.login.wrong_panel', actorId: user.id, metadata: { panel }, meta });
        throw new ForbiddenException({ message: 'Super Admin accounts sign in at /super-admin/login.', code: 'WRONG_PANEL' });
      }
    }

    if (user.mfaEnabled) {
      const claims: MfaChallengeClaims = { sub: user.id, typ: 'mfa_challenge' };
      const challengeToken = this.jwt.sign(claims, { secret: this.env.JWT_MFA_CHALLENGE_SECRET, expiresIn: CHALLENGE_TTL_SECONDS, algorithm: 'HS256' });
      await this.audit.log({ action: 'auth.login.password_ok_mfa_pending', actorId: user.id, meta });
      return { status: 'MFA_REQUIRED', challengeToken };
    }

    const { requiresMfa } = await this.rbac.getAuthorization(user.id);
    const tokens = await this.tokens.issueSession(user.id, false, meta);
    await this.markLogin(user.id);
    await this.audit.log({ action: requiresMfa ? 'auth.login.success_enrolment_required' : 'auth.login.success', actorId: user.id, meta });
    return requiresMfa ? { status: 'MFA_ENROLLMENT_REQUIRED', tokens } : { status: 'AUTHENTICATED', tokens };
  }

  async verifyMfaChallenge(challengeToken: string, code: string, meta: Partial<RequestMeta>): Promise<IssuedTokens> {
    let claims: MfaChallengeClaims;
    try {
      claims = this.jwt.verify<MfaChallengeClaims>(challengeToken, { secret: this.env.JWT_MFA_CHALLENGE_SECRET, algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException({ message: 'Sign-in challenge expired. Please sign in again.', code: 'MFA_CHALLENGE_INVALID' });
    }
    if (claims.typ !== 'mfa_challenge') throw new UnauthorizedException({ message: 'Invalid challenge', code: 'MFA_CHALLENGE_INVALID' });

    const user = await this.prisma.user.findUnique({ where: { id: claims.sub } });
    if (!user || user.status !== 'ACTIVE' || !user.mfaEnabled || !user.mfaSecretEnc)
      throw new UnauthorizedException({ message: 'Invalid challenge', code: 'MFA_CHALLENGE_INVALID' });

    const accepted = await this.checkSecondFactor(user.id, user.mfaSecretEnc, user.mfaLastUsedStep, code);
    if (!accepted) {
      await this.audit.log({ action: 'auth.mfa.failure', actorId: user.id, meta });
      throw new UnauthorizedException({ message: 'Incorrect verification code', code: 'MFA_CODE_INVALID' });
    }
    const tokens = await this.tokens.issueSession(user.id, true, meta);
    await this.markLogin(user.id);
    await this.audit.log({ action: `auth.mfa.success.${accepted}`, actorId: user.id, meta });
    return tokens;
  }

  /** Returns 'totp' | 'recovery' when accepted, null otherwise. */
  private async checkSecondFactor(userId: string, secretEnc: string, lastStep: number | null, code: string): Promise<'totp' | 'recovery' | null> {
    if (/^\d{6}$/.test(code)) {
      const step = this.mfa.verifyTotp(code, this.mfa.crypto.decrypt(secretEnc), lastStep);
      if (step === null) return null;
      // Conditional update makes replay protection hold under concurrent requests too.
      const res = await this.prisma.user.updateMany({
        where: { id: userId, OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: step } }] },
        data: { mfaLastUsedStep: step },
      });
      return res.count === 1 ? 'totp' : null;
    }
    const used = await this.prisma.mfaRecoveryCode.updateMany({
      where: { userId, codeHash: this.mfa.hashRecoveryCode(code), usedAt: null },
      data: { usedAt: new Date() },
    });
    return used.count === 1 ? 'recovery' : null;
  }

  async beginEnrollment(user: AuthenticatedUser) {
    if (user.mfaEnabled) throw new BadRequestException({ message: 'Two-factor authentication is already enabled', code: 'MFA_ALREADY_ENABLED' });
    const secret = this.mfa.generateSecret();
    await this.prisma.user.update({ where: { id: user.id }, data: { mfaPendingEnc: this.mfa.crypto.encrypt(secret) } });
    return { otpauthUrl: this.mfa.otpauthUrl(user.email, secret), secret };
  }

  async confirmEnrollment(user: AuthenticatedUser, code: string, meta: Partial<RequestMeta>) {
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!row.mfaPendingEnc) throw new BadRequestException({ message: 'Start two-factor setup first', code: 'MFA_NOT_STARTED' });
    const secret = this.mfa.crypto.decrypt(row.mfaPendingEnc);
    const step = this.mfa.verifyTotp(code, secret, null);
    if (step === null) throw new BadRequestException({ message: 'Incorrect verification code', code: 'MFA_CODE_INVALID' });

    const recoveryCodes = this.mfa.generateRecoveryCodes();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { mfaEnabled: true, mfaSecretEnc: row.mfaPendingEnc, mfaPendingEnc: null, mfaEnrolledAt: new Date(), mfaLastUsedStep: step },
      }),
      this.prisma.mfaRecoveryCode.deleteMany({ where: { userId: user.id } }),
      this.prisma.mfaRecoveryCode.createMany({ data: recoveryCodes.map((c) => ({ userId: user.id, codeHash: this.mfa.hashRecoveryCode(c) })) }),
    ]);
    // Replace the pre-MFA session with a fully verified one.
    await this.tokens.revokeSession(user.sessionId, 'mfa_enrolled');
    const tokens = await this.tokens.issueSession(user.id, true, meta);
    this.rbac.invalidateUser(user.id);
    await this.audit.log({ action: 'auth.mfa.enrolled', actorId: user.id, entityType: 'User', entityId: user.id, meta });
    return { tokens, recoveryCodes };
  }

  async disableMfa(user: AuthenticatedUser, code: string, meta: Partial<RequestMeta>) {
    if (user.requiresMfa) throw new ForbiddenException({ message: 'Your role requires two-factor authentication', code: 'MFA_REQUIRED_BY_ROLE' });
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!row.mfaEnabled || !row.mfaSecretEnc) throw new BadRequestException({ message: 'Two-factor authentication is not enabled', code: 'MFA_NOT_ENABLED' });
    if (!(await this.checkSecondFactor(user.id, row.mfaSecretEnc, row.mfaLastUsedStep, code)))
      throw new BadRequestException({ message: 'Incorrect verification code', code: 'MFA_CODE_INVALID' });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaEnrolledAt: null, mfaLastUsedStep: null } }),
      this.prisma.mfaRecoveryCode.deleteMany({ where: { userId: user.id } }),
    ]);
    await this.audit.log({ action: 'auth.mfa.disabled', actorId: user.id, entityType: 'User', entityId: user.id, meta });
  }

  /** Self-service password change. Signs out every other session. */
  async changePassword(user: AuthenticatedUser, currentPassword: string, newPassword: string, meta: Partial<RequestMeta>) {
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!(await this.passwords.verify(row.passwordHash, currentPassword)))
      throw new BadRequestException({ message: 'Current password is incorrect', code: 'INVALID_CURRENT_PASSWORD' });
    const policy = passwordSchema.safeParse(newPassword);
    if (!policy.success) throw new BadRequestException({ message: policy.error.issues[0]?.message ?? 'Password too weak', code: 'WEAK_PASSWORD' });
    if (await this.passwords.verify(row.passwordHash, newPassword))
      throw new BadRequestException({ message: 'Choose a password you have not used for this account', code: 'PASSWORD_REUSED' });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await this.passwords.hash(newPassword), passwordChangedAt: new Date(), mustChangePassword: false },
    });
    const keep = await this.prisma.userSession.findUnique({ where: { id: user.sessionId }, select: { familyId: true } });
    await this.prisma.userSession.updateMany({
      where: { userId: user.id, revokedAt: null, ...(keep ? { familyId: { not: keep.familyId } } : {}) },
      data: { revokedAt: new Date(), revokedReason: 'password_changed' },
    });
    await this.audit.log({ action: 'auth.password.changed', actorId: user.id, entityType: 'User', entityId: user.id, meta });
  }

  private async markLogin(userId: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  }

  async listSessions(userId: string) {
    return this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, absoluteExpiresAt: { gt: new Date() } },
      select: { id: true, ip: true, userAgent: true, createdAt: true, expiresAt: true, mfaVerified: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeOwnSession(userId: string, sessionId: string, meta: Partial<RequestMeta>) {
    const s = await this.prisma.userSession.findFirst({ where: { id: sessionId, userId } });
    if (!s) throw new BadRequestException({ message: 'Session not found', code: 'SESSION_NOT_FOUND' });
    await this.tokens.revokeFamily(s.familyId, 'user_revoked');
    await this.audit.log({ action: 'auth.session.revoked', actorId: userId, entityType: 'UserSession', entityId: sessionId, meta });
  }
}
