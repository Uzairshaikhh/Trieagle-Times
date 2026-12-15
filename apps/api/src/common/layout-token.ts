import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived token that lets the server's own background browser lay out ONE automatic Hindi
 * issue (fit stories, continue them, add a page) on behalf of the person who published the
 * English issue. It is never given to people; the guard limits it to that issue's page routes.
 */
export interface LayoutClaims {
  /** Issue id */
  i: string;
  /** Acting user (the person who published the English issue) */
  a: string;
  exp: number;
}
const TTL_S = 20 * 60;
const keyOf = (fieldKeyB64: string) => createHmac('sha256', Buffer.from(fieldKeyB64, 'base64')).update('tt-layout-v1').digest();

export function signLayoutToken(fieldKeyB64: string, issueId: string, actorId: string): string {
  const body = Buffer.from(JSON.stringify({ i: issueId, a: actorId, exp: Math.floor(Date.now() / 1000) + TTL_S } satisfies LayoutClaims)).toString('base64url');
  return `${body}.${createHmac('sha256', keyOf(fieldKeyB64)).update(body).digest('base64url')}`;
}

export function verifyLayoutToken(fieldKeyB64: string, token: string): LayoutClaims | null {
  const [body, sig] = String(token).split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', keyOf(fieldKeyB64)).update(body).digest('base64url');
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString()) as LayoutClaims;
    return c.exp > Date.now() / 1000 && typeof c.i === 'string' && typeof c.a === 'string' ? c : null;
  } catch {
    return null;
  }
}

/** The only requests a layout token may make, all on its own issue. */
export function layoutRouteAllowed(method: string, path: string, issueId: string): boolean {
  const base = `/api/v1/newspapers/${issueId}`;
  const p = path.split('?')[0]!.replace(/\/+$/, '');
  if (!p.startsWith(base)) return false;
  const rest = p.slice(base.length);
  if (method === 'GET') return rest === '' || /^\/pages\/\d+(\/compose-pool)?$/.test(rest);
  if (method === 'PATCH') return /^\/pages\/\d+$/.test(rest);
  if (method === 'POST') return rest === '/pages' || /^\/pages\/\d+\/(continue|auto-backup|place|unplace)$/.test(rest);
  return false;
}
