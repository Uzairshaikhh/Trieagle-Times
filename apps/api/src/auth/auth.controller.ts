import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import QRCode from 'qrcode';
import { ENV, type Env } from '../config/env.js';
import { AllowWithoutMfa, CurrentUser, Public } from '../common/decorators/auth.decorators.js';
import { requestMeta } from '../common/http/request-context.js';
import { AuthService } from './auth.service.js';
import { TokenService } from './token.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ChangePasswordDto, LoginDto, MfaVerifyDto, TotpCodeDto } from './dto/auth.dto.js';
import type { AuthenticatedUser, IssuedTokens } from './auth.types.js';

export const REFRESH_COOKIE = 'tt_refresh';
const REFRESH_PATH = '/api/v1/auth';
/** Custom header required on cookie-authenticated endpoints. Cross-site forms cannot set it, and CORS blocks it from unknown origins. */
export const CSRF_HEADER = 'x-tt-csrf';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private setRefreshCookie(res: Response, t: IssuedTokens) {
    res.cookie(REFRESH_COOKIE, t.refreshToken, {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'strict',
      path: REFRESH_PATH,
      domain: this.env.COOKIE_DOMAIN || undefined,
      expires: t.refreshTokenExpiresAt,
    });
  }

  private clearRefreshCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_PATH, domain: this.env.COOKIE_DOMAIN || undefined });
  }

  private requireCsrfHeader(req: Request) {
    if (req.headers[CSRF_HEADER] !== '1') throw new UnauthorizedException({ message: 'Missing CSRF header', code: 'CSRF' });
  }

  private publicTokens(t: IssuedTokens) {
    return { accessToken: t.accessToken, expiresIn: t.accessTokenExpiresIn };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.login(dto.email, dto.password, requestMeta(req), dto.panel);
    if (result.status === 'MFA_REQUIRED') return result;
    this.setRefreshCookie(res, result.tokens);
    return { status: result.status, ...this.publicTokens(result.tokens) };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/verify')
  @HttpCode(200)
  async verifyMfa(@Body() dto: MfaVerifyDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.auth.verifyMfaChallenge(dto.challengeToken, dto.code, requestMeta(req));
    this.setRefreshCookie(res, tokens);
    return { status: 'AUTHENTICATED', ...this.publicTokens(tokens) };
  }

  @Public()
  // Every newsroom page load refreshes once, and an office shares one IP: keep this generous.
  // (The refresh token is a long random secret in an httpOnly cookie, so this is not a guessing defence.)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.requireCsrfHeader(req);
    const presented = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!presented) throw new UnauthorizedException({ message: 'Not signed in', code: 'NO_SESSION' });
    try {
      const tokens = await this.tokens.rotate(presented, requestMeta(req));
      this.setRefreshCookie(res, tokens);
      return this.publicTokens(tokens);
    } catch (e) {
      this.clearRefreshCookie(res);
      throw e;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.requireCsrfHeader(req);
    const presented = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (presented) {
      const userId = await this.tokens.revokeByRefreshToken(presented, 'logout');
      if (userId) await this.audit.log({ action: 'auth.logout', actorId: userId, meta: requestMeta(req) });
    }
    this.clearRefreshCookie(res);
  }

  @ApiBearerAuth()
  @AllowWithoutMfa()
  @Post('logout-all')
  @HttpCode(204)
  async logoutAll(@CurrentUser() user: AuthenticatedUser, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.tokens.revokeAllForUser(user.id, 'logout_all');
    await this.audit.log({ action: 'auth.logout_all', actorId: user.id, meta: requestMeta(req) });
    this.clearRefreshCookie(res);
  }

  @ApiBearerAuth()
  @AllowWithoutMfa()
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      roles: user.roles,
      permissions: [...user.permissions].sort(),
      mfa: { enabled: user.mfaEnabled, verifiedThisSession: user.mfaVerified, requiredByRole: user.requiresMfa },
      mustChangePassword: user.mustChangePassword,
    };
  }

  @ApiBearerAuth()
  @AllowWithoutMfa()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password')
  @HttpCode(204)
  async changePassword(@CurrentUser() user: AuthenticatedUser, @Body() dto: ChangePasswordDto, @Req() req: Request) {
    await this.auth.changePassword(user, dto.currentPassword, dto.newPassword, requestMeta(req));
  }

  @ApiBearerAuth()
  @AllowWithoutMfa()
  @Post('mfa/setup')
  @HttpCode(200)
  async setupMfa(@CurrentUser() user: AuthenticatedUser) {
    const { otpauthUrl, secret } = await this.auth.beginEnrollment(user);
    return { otpauthUrl, secret, qrCodeDataUrl: await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 }) };
  }

  @ApiBearerAuth()
  @AllowWithoutMfa()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/enable')
  @HttpCode(200)
  async enableMfa(@CurrentUser() user: AuthenticatedUser, @Body() dto: TotpCodeDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { tokens, recoveryCodes } = await this.auth.confirmEnrollment(user, dto.code, requestMeta(req));
    this.setRefreshCookie(res, tokens);
    return { status: 'AUTHENTICATED', ...this.publicTokens(tokens), recoveryCodes };
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/disable')
  @HttpCode(204)
  async disableMfa(@CurrentUser() user: AuthenticatedUser, @Body() dto: TotpCodeDto, @Req() req: Request) {
    await this.auth.disableMfa(user, dto.code, requestMeta(req));
  }

  @ApiBearerAuth()
  @AllowWithoutMfa()
  @Get('sessions')
  sessions(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.listSessions(user.id);
  }

  @ApiBearerAuth()
  @AllowWithoutMfa()
  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeSession(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.auth.revokeOwnSession(user.id, id, requestMeta(req));
  }
}
