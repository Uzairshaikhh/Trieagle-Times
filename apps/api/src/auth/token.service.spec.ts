import { describe, expect, it, beforeEach } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { TokenService } from './token.service.js';

/** Minimal in-memory stand-in for the parts of Prisma TokenService uses. */
function fakePrisma() {
  const sessions: any[] = [];
  const users = new Map([['u1', { status: 'ACTIVE' }]]);
  const match = (row: any, where: any) =>
    Object.entries(where).every(([k, v]) => (v === null ? row[k] === null || row[k] === undefined : row[k] === v));
  const userSession = {
    rows: sessions,
    findUnique: async ({ where }: any) => sessions.find((s) => match(s, where)) ?? null,
    create: async ({ data }: any) => {
      const row = { id: randomUUID(), revokedAt: null, revokedReason: null, ...data };
      sessions.push(row);
      return row;
    },
    update: async ({ where, data }: any) => Object.assign(sessions.find((s) => s.id === where.id), data),
    updateMany: async ({ where, data }: any) => {
      const hits = sessions.filter((s) => match(s, where));
      hits.forEach((s) => Object.assign(s, data));
      return { count: hits.length };
    },
  };
  const prisma: any = {
    userSession,
    user: { findUnique: async ({ where }: any) => users.get(where.id) ?? null },
    $transaction: async (fn: any) => fn(prisma),
  };
  return prisma;
}

const env = { JWT_ACCESS_SECRET: 'x'.repeat(40), JWT_ACCESS_TTL_SECONDS: 900, REFRESH_TOKEN_TTL_DAYS: 14, SESSION_ABSOLUTE_TTL_DAYS: 30 } as any;

describe('TokenService refresh rotation', () => {
  let prisma: any;
  let audits: string[];
  let svc: TokenService;

  beforeEach(() => {
    prisma = fakePrisma();
    audits = [];
    svc = new TokenService(prisma, new JwtService({}), { log: async (e: any) => void audits.push(e.action) } as any, env);
  });

  it('stores only a hash of the refresh token', async () => {
    const t = await svc.issueSession('u1', true, {});
    expect(prisma.userSession.rows[0].refreshTokenHash).not.toBe(t.refreshToken);
    expect(prisma.userSession.rows[0].refreshTokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rotates: old token retired, new token in the same family, access token bound to family', async () => {
    const first = await svc.issueSession('u1', true, {});
    const second = await svc.rotate(first.refreshToken, {});
    expect(second.refreshToken).not.toBe(first.refreshToken);
    const [a, b] = prisma.userSession.rows;
    expect(a.revokedReason).toBe('rotated');
    expect(a.replacedById).toBe(b.id);
    expect(b.familyId).toBe(a.familyId);
    expect(svc.verifyAccessToken(second.accessToken).fam).toBe(a.familyId);
    expect(svc.verifyAccessToken(second.accessToken).mfa).toBe(true);
  });

  it('detects reuse of a rotated token and revokes the whole family', async () => {
    const first = await svc.issueSession('u1', true, {});
    const second = await svc.rotate(first.refreshToken, {});
    // Presented again well after the grace window: theft, not a race.
    prisma.userSession.rows[0].rotatedAt = new Date(Date.now() - 60_000);
    await expect(svc.rotate(first.refreshToken, {})).rejects.toThrow();
    expect(audits).toContain('auth.refresh.reuse_detected');
    // The legitimate (but now compromised) successor is revoked too.
    await expect(svc.rotate(second.refreshToken, {})).rejects.toThrow();
    expect(prisma.userSession.rows.every((s: any) => s.revokedAt)).toBe(true);
  });

  it('a just-rotated token (page reload during a refresh) continues the session instead of revoking it', async () => {
    const first = await svc.issueSession('u1', true, {});
    const second = await svc.rotate(first.refreshToken, {});
    const third = await svc.rotate(first.refreshToken, {}); // the reload still carried the old cookie
    expect(audits).not.toContain('auth.refresh.reuse_detected');
    expect(third.refreshToken).not.toBe(second.refreshToken);
    // The family stays alive and the newest token works.
    const fourth = await svc.rotate(third.refreshToken, {});
    expect(fourth.userId).toBe('u1');
    expect(prisma.userSession.rows.filter((r: any) => !r.revokedAt)).toHaveLength(1);
  });

  it('two simultaneous refreshes of the same token both succeed', async () => {
    const first = await svc.issueSession('u1', true, {});
    const [a, b] = await Promise.all([svc.rotate(first.refreshToken, {}), svc.rotate(first.refreshToken, {})]);
    expect(a.userId).toBe('u1');
    expect(b.userId).toBe('u1');
    expect(audits).not.toContain('auth.refresh.reuse_detected');
  });

  it('never extends a session beyond its absolute lifetime', async () => {
    const first = await svc.issueSession('u1', false, {});
    prisma.userSession.rows[0].absoluteExpiresAt = new Date(Date.now() + 60_000);
    const next = await svc.rotate(first.refreshToken, {});
    expect(next.refreshTokenExpiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 60_000);
  });

  it('rejects expired sessions', async () => {
    const first = await svc.issueSession('u1', false, {});
    prisma.userSession.rows[0].expiresAt = new Date(Date.now() - 1);
    await expect(svc.rotate(first.refreshToken, {})).rejects.toThrow(/expired/i);
  });

  it('rejects unknown tokens', async () => {
    await expect(svc.rotate('not-a-token', {})).rejects.toThrow();
  });
});
