/**
 * Super Admin and Normal Admin panels: separate sign-in, admin accounts with Super-Admin-
 * chosen permissions (server-enforced), no self-escalation, suspension.
 * Needs API (:4000) + admin (:3001) on a FRESHLY SEEDED database.
 *   node tests/integration/admin-panels.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const { authenticator } = createRequire(path.join(ROOT, 'apps/api/package.json'))('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const ADMIN = 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};

(async () => {
  section('Separate sign-in');
  const SA = { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD };
  let r = await call('/auth/login', { method: 'POST', body: { ...SA, panel: 'admin' } });
  check('Super Admin refused on the Admin panel', r.status === 403 && r.json.code === 'WRONG_PANEL', JSON.stringify(r.json));
  r = await call('/auth/login', { method: 'POST', body: { ...SA, panel: 'super-admin' } });
  check('Super Admin signs in on the Super Admin panel', r.status === 200 && r.json.accessToken);
  let sa = r.json.accessToken;
  const SA_SECRET = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: await code(SA_SECRET) } })).json.accessToken;
  check('wrong password still reported as invalid (no panel hint)', (await call('/auth/login', { method: 'POST', body: { email: SA.email, password: 'wrong-password-123', panel: 'admin' } })).json.code === 'INVALID_CREDENTIALS');

  section('Admin accounts');
  check('reserved permissions cannot be given to a Normal Admin', (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'na@example.com', displayName: 'Nisha Admin', permissions: ['articles.read', 'roles.manage'] } })).json.code === 'SUPER_ADMIN_ONLY');
  check('unknown permissions refused', (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'na@example.com', displayName: 'Nisha Admin', permissions: ['articles.fly'] } })).json.code === 'UNKNOWN_PERMISSION');
  r = await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'na@example.com', displayName: 'Nisha Admin', permissions: ['articles.read', 'articles.create', 'articles.update', 'media.read', 'media.upload', 'videos.read', 'videos.create', 'users.read', 'users.create', 'categories.read'] } });
  check('Super Admin creates a Normal Admin with chosen access', r.status === 201 && r.json.temporaryPassword, JSON.stringify(r.json).slice(0, 200));
  const naId = r.json.user.id;
  const naTemp = r.json.temporaryPassword;
  const dup = await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'na@example.com', displayName: 'Xavier', permissions: ['articles.read'] } });
  check('duplicate email refused', dup.json?.code === 'EMAIL_TAKEN', JSON.stringify(dup.json));
  const list = (await call('/admin-accounts', { token: sa })).json;
  check('admin listed with its permissions', list.length === 1 && list[0].permissions.includes('articles.create') && list[0].permissions.includes('dashboard.read'));

  section('Normal Admin');
  r = await call('/auth/login', { method: 'POST', body: { email: 'na@example.com', password: naTemp, panel: 'super-admin' } });
  check('Normal Admin refused on the Super Admin panel', r.status === 403 && r.json.code === 'WRONG_PANEL');
  r = await call('/auth/login', { method: 'POST', body: { email: 'na@example.com', password: naTemp, panel: 'admin' } });
  check('Normal Admin signs in on the Admin panel', r.status === 200);
  let na = r.json.accessToken;
  await call('/auth/password', { method: 'POST', token: na, body: { currentPassword: naTemp, newPassword: 'Normal-Admin-Panel-2026' } });
  r = await call('/auth/login', { method: 'POST', body: { email: 'na@example.com', password: 'Normal-Admin-Panel-2026', panel: 'admin' } });
  na = r.json.accessToken;
  check('two-factor set-up required for admins', r.json.status === 'MFA_ENROLLMENT_REQUIRED');
  const NA_SECRET = (await call('/auth/mfa/setup', { method: 'POST', token: na })).json.secret;
  na = (await call('/auth/mfa/enable', { method: 'POST', token: na, body: { code: await code(NA_SECRET) } })).json.accessToken;
  const cats = (await call('/categories', { token: na })).json;
  check('can create articles (granted)', (await call('/articles', { method: 'POST', token: na, body: { language: 'en', headline: 'Admin-created story', categoryId: cats[0].id } })).status === 201);
  check('cannot change editorial settings (not granted)', (await call('/settings/editorial', { method: 'PUT', token: na, body: { allowSelfApproval: true } })).status === 403);
  check('cannot open admin accounts', (await call('/admin-accounts', { token: na })).status === 403);
  check('cannot create roles', (await call('/rbac/roles', { method: 'POST', token: na, body: { name: 'My Super Role', requiresMfa: true, permissions: ['roles.manage'] } })).status === 403);
  check('cannot change own access', (await call(`/admin-accounts/${naId}/permissions`, { method: 'PUT', token: na, body: { permissions: ['roles.manage'] } })).status === 403);
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const adminRole = roles.find((x) => x.key === 'ADMINISTRATOR');
  r = await call('/users', { method: 'POST', token: na, body: { email: 'sneaky@example.com', displayName: 'Sneaky', roleIds: [adminRole.id] } });
  check('cannot hand out more power than they hold (escalation guard)', r.status === 403, JSON.stringify(r.json).slice(0, 160));
  check('cannot open video deletion (not granted)', (await call('/videos/00000000-0000-4000-8000-000000000000', { method: 'DELETE', token: na })).status === 403);
  check('cannot read website analytics (not granted)', (await call('/analytics/overview', { token: na })).status === 403);

  section('Super Admin changes access');
  r = await call(`/admin-accounts/${naId}/permissions`, { method: 'PUT', token: sa, body: { permissions: [...list[0].permissions, 'analytics.read'] } });
  check('access updated', r.status === 200 && r.json.permissions.includes('analytics.read'));
  check('takes effect immediately (no re-login)', (await call('/analytics/overview', { token: na })).status === 200);
  check('audit records creation and access changes', JSON.stringify((await call('/audit?pageSize=50', { token: sa })).json).includes('admin.permissions.update'));
  r = await call(`/users/${naId}`, { method: 'PATCH', token: sa, body: { status: 'SUSPENDED' } });
  check('Super Admin suspends the admin', r.status === 200);
  check('suspended admin is signed out at once', (await call('/articles', { token: na })).status === 401);
  check('suspended admin cannot sign in', (await call('/auth/login', { method: 'POST', body: { email: 'na@example.com', password: 'Normal-Admin-Panel-2026', panel: 'admin' } })).json.code === 'ACCOUNT_INACTIVE');
  await call(`/users/${naId}`, { method: 'PATCH', token: sa, body: { status: 'ACTIVE' } });
  check('reactivated admin can sign in again', (await call('/auth/login', { method: 'POST', body: { email: 'na@example.com', password: 'Normal-Admin-Panel-2026', panel: 'admin' } })).json.status === 'MFA_REQUIRED');

  section('Panels in the browser');
  // Sign-in is rate-limited (10 per minute per IP); let the window from the API section expire.
  await new Promise((res) => setTimeout(res, 61_000));
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const errors = [];
  async function signIn(panel, email, password, secret) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`${p.url()}: ${e.message}`));
    await p.goto(`${ADMIN}/${panel}/login`);
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', password);
    await p.click('button[type=submit]');
    await p.getByText('Two-factor verification').waitFor();
    await p.fill('input[name=code]', await code(secret));
    await p.click('button[type=submit]');
    return p;
  }
  const page0 = await browser.newPage();
  await page0.goto(`${ADMIN}/super-admin/login`);
  check('Super Admin sign-in page', await page0.getByRole('heading', { name: 'Super Admin sign-in' }).isVisible());
  await page0.goto(`${ADMIN}/admin/login`);
  check('Admin sign-in page', await page0.getByRole('heading', { name: 'Admin sign-in' }).isVisible());
  await page0.fill('input[name=email]', SA.email);
  await page0.fill('input[name=password]', SA.password);
  await page0.click('button[type=submit]');
  await page0.getByText(/sign in at \/super-admin\/login/).first().waitFor();
  check('Admin page tells a Super Admin where to sign in', true);

  const sp = await signIn('super-admin', SA.email, SA.password, SA_SECRET);
  await sp.waitForURL(/super-admin\/dashboard/);
  await sp.getByText('Platform control').first().waitFor();
  check('Super Admin lands on Platform control', await sp.getByText('Normal Admin accounts').isVisible());
  check('Super Admin panel badge', await sp.getByText('Super Admin panel').first().isVisible());
  await sp.screenshot({ path: path.join(OUT, 'super-admin-dashboard.png'), fullPage: true });
  await sp.goto(`${ADMIN}/super-admin/admins`);
  await sp.getByText('Nisha Admin').waitFor();
  await sp.getByRole('button', { name: 'New admin account' }).click();
  await sp.getByLabel('Full name').fill('Vikram Content');
  await sp.getByLabel('Email').fill('vikram@example.com');
  await sp.getByRole('button', { name: 'Start from: Advertising & commercial' }).click();
  await sp.getByRole('button', { name: 'Create admin account' }).click();
  await sp.getByText(/Temporary password \(shown once\)/).waitFor();
  check('admin created from the Super Admin screen', (await call('/admin-accounts', { token: sa })).json.some((a) => a.email === 'vikram@example.com' && a.permissions.includes('ad_bookings.read')));
  await sp.screenshot({ path: path.join(OUT, 'super-admin-admins.png'), fullPage: true });

  const ap = await signIn('admin', 'na@example.com', 'Normal-Admin-Panel-2026', NA_SECRET);
  await ap.waitForURL(/admin\/dashboard/);
  await ap.getByText('Admin panel').first().waitFor();
  const nav = await ap.locator('nav').first().innerText();
  check('Normal Admin menu shows granted modules only', nav.includes('Articles') && nav.includes('Videos') && !nav.includes('Roles & Permissions') && !nav.includes('Admin accounts') && !nav.includes('Platform control'), nav.replace(/\n+/g, ' | ').slice(0, 300));
  await ap.goto(`${ADMIN}/super-admin/admins`);
  check('Super Admin screen refused to a Normal Admin', await ap.getByText('Only Super Admins can manage admin accounts.').waitFor({ timeout: 15000 }).then(() => true, () => false));
  await ap.screenshot({ path: path.join(OUT, 'admin-panel.png'), fullPage: true });
  check('no JavaScript errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
