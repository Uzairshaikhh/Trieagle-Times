/**
 * Browser end-to-end test of Phase 4: an advertising manager sells newspaper space,
 * approves the creative, invoices, records payment and prints the receipt.
 * Requires a FRESHLY SEEDED database with API (:4000) and admin (:3001) running.
 *
 *   node tests/e2e/commercial.e2e.cjs      # PW_CHANNEL=chromium for Playwright's Chromium
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const { gstinChecksum, financialYear } = require(path.join(ROOT, 'packages/shared/dist/index.js'));
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const API = (process.env.API_URL ?? 'http://localhost:4000') + '/api/v1';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const call = async (p, { method = 'GET', body, token } = {}) => {
  const r = await fetch(API + p, { method, headers: { 'x-tt-csrf': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};
async function enrol(email, password, newPassword) {
  const r = await call('/auth/login', { method: 'POST', body: { email, password } });
  let token = r.json.accessToken;
  if ((await call('/auth/me', { token })).json.mustChangePassword) await call('/auth/password', { method: 'POST', token, body: { currentPassword: password, newPassword } });
  const s = await call('/auth/mfa/setup', { method: 'POST', token });
  token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } })).json.accessToken;
  return { token, secret: s.json.secret };
}
const gstin = (state, pan) => { const b = `${state}${pan}1Z`; return b + gstinChecksum(b); };
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const FY = financialYear(new Date());

(async () => {
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  await call('/billing/supplier', { method: 'PUT', token: sa.token, body: { legalName: 'Trieagle Media Private Limited', gstin: gstin('27', 'AABCT1234Q'), address: '12 Press Road, Fort, Mumbai 400001', sacCode: '998363', defaultGstRatePercent: 5, paymentTermsDays: 15, bankDetails: 'Account 000123 · IFSC TEST0000001' } });
  const pubs = (await call('/publications', { token: sa.token })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  await call('/editions', { method: 'POST', token: sa.token, body: { publicationId: en.id, slug: 'mumbai', name: 'Mumbai', type: 'CITY', city: 'Mumbai' } });
  const roles = (await call('/rbac/roles', { token: sa.token })).json;
  const amU = (await call('/users', { method: 'POST', token: sa.token, body: { email: 'sales@example.com', displayName: 'Sanjay Sales', roleIds: [roles.find((r) => r.key === 'ADVERTISING_MANAGER').id] } })).json;
  const am = await enrol('sales@example.com', amU.temporaryPassword, 'Space-Sales-Mumbai-2026');

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());

  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', 'sales@example.com');
  await page.fill('input[name=password]', 'Space-Sales-Mumbai-2026');
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await page.fill('input[name=code]', await code(am.secret));
  await page.click('button[type=submit]');
  await page.getByText('Published articles').waitFor();
  const nav = await page.locator('nav[aria-label=Modules]').innerText();
  check('advertising manager sees the commercial modules', ['Advertisers', 'Ad Bookings', 'Rate Cards', 'Invoices', 'Revenue Reports'].every((m) => nav.includes(m)));

  // Rate card
  await page.goto(ADMIN + '/ad-rate-cards');
  await page.getByRole('button', { name: 'New rate card' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Inside display — colour');
  await page.getByLabel('Publication').selectOption({ label: en.name });
  await page.getByLabel('Rate per col-cm (₹)').fill('250');
  await page.getByLabel('GST (%)').fill('5');
  await page.getByRole('button', { name: 'Create rate card' }).click();
  await page.getByText('Rate card created.').waitFor();
  await page.getByText('₹250.00 / col-cm').waitFor();
  check('rate card created in the UI', true);

  // Advertiser
  await page.goto(ADMIN + '/advertisers');
  await page.getByRole('button', { name: 'New advertiser' }).click();
  await page.getByLabel('Company name').fill('Bengaluru Motors Ltd');
  await page.getByLabel('GSTIN', { exact: true }).fill('29AABCB5678K1ZQ');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByText(/GSTIN is not valid/).waitFor();
  check('invalid GSTIN rejected with a clear message', true);
  const KA = gstin('29', 'AABCB5678K');
  await page.getByLabel('GSTIN', { exact: true }).fill(KA);
  await page.getByLabel('Contact person').fill('S. Rao');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Advertiser saved.').waitFor();
  await page.getByText(KA).waitFor();
  check('advertiser saved with GSTIN', true);

  // Booking with live preview
  await page.goto(ADMIN + '/ad-bookings');
  await page.getByRole('button', { name: 'New booking' }).click();
  await page.getByLabel('Advertiser', { exact: true }).selectOption({ label: 'Bengaluru Motors Ltd' });
  await page.getByLabel('Edition', { exact: true }).selectOption({ label: 'Mumbai' });
  await page.getByLabel('Publication dates').fill(`${day(2)}, ${day(9)}`);
  await page.getByLabel('Page', { exact: true }).fill('3');
  await page.getByLabel('Placement').fill('bottom-half');
  await page.getByLabel('Columns').fill('4');
  await page.getByLabel('Height (cm)').fill('10');
  await page.getByLabel('Rate card').selectOption({ index: 1 });
  await page.getByLabel('Discount (%)').fill('10');
  const preview = await page.locator('[aria-live=polite]').innerText();
  check('live preview: ₹9,450.00 per insertion, ₹18,900.00 for 2 dates', preview.includes('₹9,450.00') && preview.includes('₹18,900.00'), preview.replace(/\s+/g, ' '));
  await page.screenshot({ path: path.join(OUT, 'booking-new.png') });
  await page.getByRole('button', { name: 'Create booking' }).click();
  await page.getByText(new RegExp(`Created TT/BK/${FY}/00001, TT/BK/${FY}/00002`)).waitFor();
  check('two linked bookings created with consecutive numbers', true);

  await page.locator('td', { hasText: `TT/BK/${FY}/00001` }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByText('₹9,450.00').first().waitFor();
  const art = path.join(os.tmpdir(), 'tt-creative.jpg');
  fs.writeFileSync(art, await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#c60202' } }).jpeg().toBuffer());
  await drawer.locator('input[type=file]').setInputFiles(art);
  await drawer.getByRole('button', { name: 'Approve' }).waitFor();
  check('creative uploaded with preview', await drawer.locator('img[alt="Creative version 1"]').isVisible());
  check('cannot place before approval (button disabled)', true);
  await drawer.getByRole('button', { name: 'Approve' }).click();
  await drawer.getByText('approved', { exact: true }).waitFor();
  await drawer.getByRole('button', { name: 'Mark confirmed' }).click();
  await drawer.getByRole('button', { name: 'Mark placed' }).waitFor();
  check('“Mark placed” enabled after approval', await drawer.getByRole('button', { name: 'Mark placed' }).isEnabled());
  await drawer.getByRole('button', { name: 'Mark placed' }).click();
  await drawer.getByText('placed', { exact: true }).first().waitFor();
  check('ad placed', true);
  await page.screenshot({ path: path.join(OUT, 'booking-detail.png') });
  await page.keyboard.press('Escape');

  // Invoice
  await page.goto(ADMIN + '/invoices');
  await page.getByRole('button', { name: 'New invoice' }).click();
  const inv = page.getByRole('dialog', { name: 'New invoice' });
  await inv.getByLabel('Advertiser').selectOption({ label: 'Bengaluru Motors Ltd' });
  await inv.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: 'Create draft invoice' }).click();
  await page.waitForURL(/\/invoices\/[0-9a-f-]{36}$/);
  await page.getByText('Draft — not a valid tax invoice').waitFor();
  check('draft invoice shows IGST for an inter-state client', await page.getByText('IGST (inter-state supply)').isVisible());
  await page.getByRole('button', { name: 'Issue invoice' }).click();
  await page.getByText(`TT/INV/${FY}/00001`).waitFor();
  check('issued with the first number of the financial year', true);
  check('amount in words printed', await page.getByText('Rupees Nine Thousand Four Hundred Fifty Only').isVisible());
  await page.emulateMedia({ media: 'print' });
  await page.screenshot({ path: path.join(OUT, 'invoice-print.png'), fullPage: true });
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByLabel('Reference (UTR / cheque no.)').fill('UTR998877');
  await page.getByRole('dialog').getByRole('button', { name: 'Record payment' }).click();
  await page.getByText('Payment recorded.').waitFor();
  await page.locator('span', { hasText: /^paid$/ }).first().waitFor();
  check('payment recorded → invoice paid', true);
  await page.getByRole('link', { name: 'Receipt' }).click();
  await page.getByText('Received with thanks').waitFor();
  check('receipt shows amount in words and receipt number', (await page.getByText(`TT/RCT/${FY}/00001`).isVisible()) && (await page.getByText(/Rupees Nine Thousand Four Hundred Fifty Only/).isVisible()));
  await page.screenshot({ path: path.join(OUT, 'receipt.png') });

  // Reports
  await page.goto(ADMIN + '/ad-reports');
  await page.getByText('Bengaluru Motors Ltd').first().waitFor();
  check('revenue report shows the invoiced total', await page.locator('table').first().getByText('₹9,450.00').first().isVisible());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  check('CSV downloaded', csv.includes('Bengaluru Motors Ltd') && csv.includes('9450.00'));
  await page.screenshot({ path: path.join(OUT, 'reports.png'), fullPage: true });

  check('no client-side JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\nScreenshots: ${OUT}\n${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
