'use client';

/**
 * Browser API client for the admin.
 *  • Access token lives in memory only (never localStorage) to limit XSS token theft.
 *  • The refresh token is an HttpOnly, SameSite=Strict cookie scoped to /api/v1/auth.
 *  • Refreshes are single-flight: concurrent 401s share one refresh, so rotation's
 *    reuse detection is never tripped by our own parallel requests.
 */
let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

export const BASE = '/api/v1';

export function setAccessToken(token: string | null) {
  accessToken = token;
  listeners.forEach((l) => l());
}
export const getAccessToken = () => accessToken;
export const onAuthChange = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string | undefined,
    message: string,
    public body: unknown,
  ) {
    super(message);
  }
}

export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      // Only a refusal (401/403) means the session is over. Rate limiting, server errors and network
      // blips are retried, so a busy editor is never signed out by a temporary problem.
      for (let attempt = 0; ; attempt++) {
        let res: Response | null = null;
        try {
          res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'same-origin', headers: { 'X-TT-CSRF': '1' } });
        } catch {
          res = null;
        }
        if (res?.ok) {
          setAccessToken(((await res.json()) as { accessToken: string }).accessToken);
          return true;
        }
        if (res && (res.status === 401 || res.status === 403 || res.status === 400)) {
          setAccessToken(null);
          return false;
        }
        if (attempt >= 3) return false;
        const wait = Number(res?.headers.get('retry-after')) || 2 ** attempt;
        await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
      }
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

export async function api<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers);
  // JSON bodies only; FormData must let the browser set the multipart boundary.
  if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  headers.set('X-TT-CSRF', '1');

  const res = await fetch(`${BASE}${path}`, { ...init, headers, credentials: 'same-origin' });
  if (res.status === 401 && retry && !path.startsWith('/auth/login') && !path.startsWith('/auth/mfa/verify')) {
    if (await refreshSession()) return api<T>(path, init, false);
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const b = body as { message?: string | string[]; code?: string } | null;
    const msg = Array.isArray(b?.message) ? b.message.join(', ') : (b?.message ?? res.statusText);
    throw new ApiError(res.status, b?.code, msg, body);
  }
  return body as T;
}
