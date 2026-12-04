/**
 * End-to-end Phase 1 authentication & RBAC suite against a RUNNING API on a FRESHLY
 * SEEDED database (it enrols the bootstrap Super Admin in 2FA, so run it once per reset).
 *
 *   npm run db:migrate && npm run db:seed && npm run start -w @trieagle/api
 *   node tests/integration/auth.e2e.cjs
 *
 * Takes ~2 minutes: it waits for a fresh TOTP step and for the login rate-limit window.
 */
const path = require('node:path');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const { authenticator } = createRequire(path.join(ROOT, 'apps/api/package.json'))('otplib');
const { ALL_PERMISSIONS } = require(path.join(ROOT, 'packages/shared/dist/index.js'));
const fs = require('node:fs');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = process.env.API_URL ?? 'http://localhost:4000/api/v1';
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`); };
const cookieOf = (res) => (res.headers.get('set-cookie') || '').match(/tt_refresh=([^;]*)/)?.[1];
async function call(path, { method = 'GET', body, token, cookie, csrf = true } = {}) {
  const h = { 'content-type': 'application/json' };
  if (token) h.authorization = `Bearer ${token}`;
  if (cookie) h.cookie = `tt_refresh=${cookie}`;
  if (csrf) h['x-tt-csrf'] = '1';
  const res = await fetch(B + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, cookie: cookieOf(res), raw: res };
}
const waitNextStep = () => new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 200));

(async () => {
  const pubs = await call('/public/publications');
  check('public publications endpoint lists 4 publications', pubs.status === 200 && pubs.json.length === 4);
  const hi = pubs.json.find((p) => p.language === 'hi' && p.frequency === 'DAILY');
  check('Hindi profile carries Devanagari tagline', hi?.profile?.tagline === 'समाचार | अन्वेषण | विश्लेषण');
  check('registration flagged unverified', hi?.profile?.registrationVerified === false);
  check('internal profile fields not exposed', !('registrationVerifiedById' in (hi?.profile ?? {})));

  check('protected route without token → 401', (await call('/admin/overview')).status === 401);
  const bad = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: 'wrong-password-123' } });
  check('wrong password → 401 INVALID_CREDENTIALS', bad.status === 401 && bad.json.code === 'INVALID_CREDENTIALS');
  const unknown = await call('/auth/login', { method: 'POST', body: { email: 'nobody@example.com', password: 'whatever-123' } });
  check('unknown email gives the same response', unknown.status === 401 && unknown.json.code === 'INVALID_CREDENTIALS');
  const extra = await call('/auth/login', { method: 'POST', body: { email: 'a@b.in', password: 'x', isAdmin: true } });
  check('unknown body fields rejected (DTO whitelist)', extra.status === 400);

  // Super Admin requires 2FA: first login yields enrolment-only session
  const login = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  check('Super Admin first login → MFA_ENROLLMENT_REQUIRED', login.json?.status === 'MFA_ENROLLMENT_REQUIRED', login.json?.status);
  check('refresh cookie is HttpOnly + SameSite=Strict + scoped path', /HttpOnly/i.test(login.raw.headers.get('set-cookie')) && /SameSite=Strict/i.test(login.raw.headers.get('set-cookie')) && /Path=\/api\/v1\/auth/i.test(login.raw.headers.get('set-cookie')));
  let token = login.json.accessToken;
  const blocked = await call('/admin/overview', { token });
  check('privileged API blocked before 2FA enrolment', blocked.status === 403 && blocked.json.code === 'MFA_ENROLLMENT_REQUIRED', blocked.json?.code);
  const me = await call('/auth/me', { token });
  check('/auth/me reachable during enrolment; Super Admin holds the full catalogue', me.status === 200 && me.json.permissions.length === ALL_PERMISSIONS.length, `${me.json?.permissions?.length}/${ALL_PERMISSIONS.length} perms`);

  const setup = await call('/auth/mfa/setup', { method: 'POST', token });
  check('MFA setup returns otpauth URL + QR', setup.status === 200 && setup.json.otpauthUrl.startsWith('otpauth://') && setup.json.qrCodeDataUrl.startsWith('data:image/png'));
  const secret = setup.json.secret;
  const wrongEnable = await call('/auth/mfa/enable', { method: 'POST', token, body: { code: '000000' } });
  check('wrong enrolment code rejected', wrongEnable.status === 400);
  const enable = await call('/auth/mfa/enable', { method: 'POST', token, body: { code: authenticator.generate(secret) } });
  check('MFA enabled; 10 recovery codes issued once', enable.status === 200 && enable.json.recoveryCodes.length === 10);
  const oldToken = token;
  token = enable.json.accessToken;
  let cookie = enable.cookie;
  check('pre-MFA session revoked after enrolment', (await call('/auth/me', { token: oldToken })).status === 401);

  const ov = await call('/admin/overview', { token });
  check('dashboard overview available after 2FA', ov.status === 200 && 'commercial' in ov.json && Array.isArray(ov.json.recentActivity), `status ${ov.status}`);

  // Refresh rotation + reuse detection
  check('refresh without CSRF header rejected', (await call('/auth/refresh', { method: 'POST', cookie, csrf: false })).status === 401);
  const r1 = await call('/auth/refresh', { method: 'POST', cookie });
  check('refresh rotates the token', r1.status === 200 && r1.cookie && r1.cookie !== cookie);
  const race = await call('/auth/refresh', { method: 'POST', cookie });
  check('a just-rotated token (reload during a refresh) continues the session', race.status === 200);
  // After the 20-second grace window the same token is treated as stolen.
  await new Promise((res) => setTimeout(res, 21000));
  const reuse = await call('/auth/refresh', { method: 'POST', cookie });
  check('reusing a rotated refresh token after the grace window → 401', reuse.status === 401);
  check('reuse detection revoked the whole family', (await call('/auth/refresh', { method: 'POST', cookie: r1.cookie })).status === 401);
  check('…and killed live access tokens immediately', (await call('/auth/me', { token: r1.json.accessToken })).status === 401);

  // Login with 2FA enabled → challenge
  const l2 = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  check('second login → MFA_REQUIRED challenge, no tokens', l2.json?.status === 'MFA_REQUIRED' && !l2.json.accessToken && !l2.cookie);
  await waitNextStep(); // enrolment consumed the current time-step
  const code = authenticator.generate(secret);
  const v = await call('/auth/mfa/verify', { method: 'POST', body: { challengeToken: l2.json.challengeToken, code } });
  check('TOTP verify issues tokens', v.status === 200 && v.json.accessToken && v.cookie, `status ${v.status} ${v.json?.code ?? ''}`);
  const l3 = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  const replay = await call('/auth/mfa/verify', { method: 'POST', body: { challengeToken: l3.json.challengeToken, code } });
  check('replayed TOTP code rejected', replay.status === 401 && replay.json.code === 'MFA_CODE_INVALID');
  const rc = enable.json.recoveryCodes[0];
  const rcOk = await call('/auth/mfa/verify', { method: 'POST', body: { challengeToken: l3.json.challengeToken, code: rc } });
  check('recovery code accepted once', rcOk.status === 200);
  const l4 = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  check('recovery code cannot be reused', (await call('/auth/mfa/verify', { method: 'POST', body: { challengeToken: l4.json.challengeToken, code: rc } })).status === 401);
  token = v.json.accessToken; cookie = v.cookie;

  // RBAC: custom roles
  const roles = await call('/rbac/roles', { token });
  check('9 system roles listed', roles.status === 200 && roles.json.filter((r) => r.isSystem).length === 9);
  const sys = roles.json.find((r) => r.key === 'REPORTER');
  check('system roles are read-only', (await call(`/rbac/roles/${sys.id}`, { method: 'PATCH', token, body: { permissions: ['articles.publish'] } })).status === 403);
  check('unknown permission rejected', (await call('/rbac/roles', { method: 'POST', token, body: { name: 'Bad Role', requiresMfa: false, permissions: ['articles.nuke'] } })).status === 400);
  const custom = await call('/rbac/roles', { method: 'POST', token, body: { name: 'Night Desk Lead', requiresMfa: false, permissions: ['articles.read', 'articles.review', 'compliance.override'] } });
  check('custom role created; sensitive permission forces 2FA', custom.status === 201 && custom.json.requiresMfa === true, JSON.stringify(custom.json).slice(0, 80));
  const superRole = roles.json.find((r) => r.key === 'SUPER_ADMIN');
  const meNow = await call('/auth/me', { token });
  const demote = await call(`/rbac/users/${meNow.json.id}/roles`, { method: 'PUT', token, body: { roleIds: [custom.json.id] } });
  check('cannot remove the last Super Admin', demote.status === 409 || demote.status === 403, `${demote.status} ${demote.json?.code}`);
  check('custom role deletable when unused', (await call(`/rbac/roles/${custom.json.id}`, { method: 'DELETE', token })).status === 204);
  check('system role cannot be deleted', (await call(`/rbac/roles/${superRole.id}`, { method: 'DELETE', token })).status === 403);

  // Logout
  check('logout → 204', (await call('/auth/logout', { method: 'POST', cookie })).status === 204);
  check('access token dead immediately after logout', (await call('/auth/me', { token })).status === 401);
  check('refresh cookie dead after logout', (await call('/auth/refresh', { method: 'POST', cookie })).status === 401);

  // Lockout — wait for the per-IP login rate-limit window so the limiter doesn't mask it
  await new Promise((r) => setTimeout(r, 61_000));
  let last;
  for (let i = 0; i < 5; i++) last = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: 'definitely-wrong-' + i } });
  const locked = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  check('account locks after 5 failures (even with correct password)', locked.status === 401 && locked.json.code === 'ACCOUNT_LOCKED', locked.json?.code);
  let limited = false;
  for (let i = 0; i < 6 && !limited; i++) limited = (await call('/auth/login', { method: 'POST', body: { email: 'x@y.in', password: 'z' } })).status === 429;
  check('login endpoint rate-limited (429)', limited);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
