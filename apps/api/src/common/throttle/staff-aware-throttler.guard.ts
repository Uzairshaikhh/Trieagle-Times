import { timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectThrottlerOptions, InjectThrottlerStorage, ThrottlerGuard, type ThrottlerModuleOptions, type ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerRequest } from '@nestjs/throttler/dist/throttler.guard.interface.js';
import { TokenService } from '../../auth/token.service.js';

/** Default budget per anonymous client IP, per minute. */
export const ANON_LIMIT_PER_MIN = 120;
/** Default budget per signed-in staff member, per minute (a busy desk easily exceeds the anonymous budget). */
export const STAFF_LIMIT_PER_MIN = Number(process.env.STAFF_RATE_LIMIT_PER_MIN ?? 600);
export const DEFAULT_TTL_MS = 60_000;

/**
 * Rate limiting that does not punish a newsroom for sharing one office IP:
 * requests carrying a valid access token are counted per user (with a larger default
 * budget); everything else is counted per client IP. Route-specific limits
 * (`@Throttle` on login, MFA, applications, grievances…) are kept as they are.
 * The token is only signature-checked here; the auth guard still does the full session check.
 */
@Injectable()
export class StaffAwareThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    private readonly tokens: TokenService,
  ) {
    super(options, storage, reflector);
  }

  private staffId(req: Record<string, any>): string | null {
    if (req.__ttStaffId !== undefined) return req.__ttStaffId;
    const h = req.headers?.authorization as string | undefined;
    let id: string | null = null;
    if (h?.startsWith('Bearer ')) {
      try {
        id = this.tokens.verifyAccessToken(h.slice(7)).sub;
      } catch {
        id = null;
      }
    } else if (typeof req.headers?.['x-tt-layout'] === 'string') {
      // The server's own layout run for an automatic Hindi issue (verified by the auth guard):
      // counted per issue with the staff budget.
      try {
        const c = JSON.parse(Buffer.from(String(req.headers['x-tt-layout']).split('.')[0] ?? '', 'base64url').toString()) as { i?: string };
        id = typeof c.i === 'string' ? `layout:${c.i.slice(0, 36)}` : null;
      } catch {
        id = null;
      }
    }
    req.__ttStaffId = id;
    return id;
  }

  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const id = this.staffId(req);
    return id ? `user:${id}` : super.getTracker(req);
  }

  /**
   * The public website renders pages on its own server and calls this API for every visitor from
   * one internal address. Those GET requests carry a private token (INTERNAL_SSR_TOKEN, shared only
   * by the website and API containers) and are not rate-limited; readers' own requests still are.
   */
  private fromWebsiteServer(req: Record<string, any>): boolean {
    const token = process.env.INTERNAL_SSR_TOKEN;
    const given = req.headers?.['x-tt-ssr'];
    if (!token || token.length < 32 || typeof given !== 'string' || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  protected override async handleRequest(props: ThrottlerRequest): Promise<boolean> {
    const { req } = this.getRequestResponse(props.context);
    if (this.fromWebsiteServer(req)) return true;
    const usesDefault = props.limit === ANON_LIMIT_PER_MIN && props.ttl === DEFAULT_TTL_MS;
    if (usesDefault && this.staffId(req)) return super.handleRequest({ ...props, limit: STAFF_LIMIT_PER_MIN });
    return super.handleRequest(props);
  }
}
