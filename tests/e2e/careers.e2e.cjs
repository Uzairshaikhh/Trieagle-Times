/**
 * Browser end-to-end test of Phase 3: a candidate applies on the public website and HR
 * reviews the application in the newsroom. Requires a FRESHLY SEEDED database with the
 * API (:4000), website (:3000) and admin (:3001) running.
 *
 *   node tests/e2e/careers.e2e.cjs      # PW_CHANNEL=chromium to use Playwright's Chromium
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const { authenticator } = createRequire(path.join(ROOT, 'apps/api/package.json'))('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const API = (process.env.API_URL ?? 'http://localhost:4000') + '/api/v1';
const SITE = process.env.SITE_URL ?? 'http://localhost:3000';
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

(async () => {
  // Provision HR and two vacancies through the API.
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  const roles = (await call('/rbac/roles', { token: sa.token })).json;
  const hrU = (await call('/users', { method: 'POST', token: sa.token, body: { email: 'people@example.com', displayName: 'Priya People', roleIds: [roles.find((r) => r.key === 'HR_MANAGER').id] } })).json;
  const hr = await enrol('people@example.com', hrU.temporaryPassword, 'People-Team-Hiring-2026');
  const job = (await call('/careers/jobs', { method: 'POST', token: hr.token, body: { title: 'Data Journalist', location: 'New Delhi (hybrid)', department: 'Investigations', employmentType: 'FULL_TIME', experienceMinYears: 2, experienceMaxYears: 5, salaryRange: '₹8–12 LPA', description: 'Find, clean and analyse public datasets to power our investigations into public spending and infrastructure.\n\nYou will build charts and work with reporters across the national and city desks.', requirements: '- Spreadsheet and SQL skills\n- A portfolio of published data stories\n- Hindi reading ability is a plus', applicationDeadline: new Date(Date.now() + 14 * 86400000).toISOString() } })).json;
  await call(`/careers/jobs/${job.id}/publish`, { method: 'POST', token: hr.token });
  const hiJob = (await call('/careers/jobs', { method: 'POST', token: hr.token, body: { language: 'hi', title: 'संवाददाता (शहर डेस्क)', location: 'लखनऊ', employmentType: 'FULL_TIME', description: 'शहर की खबरों, नगर निगम और स्थानीय प्रशासन पर रिपोर्टिंग। तथ्यों की जाँच और समय पर खबर देना आवश्यक है।', requirements: 'हिंदी में उत्कृष्ट लेखन\nदो वर्ष का अनुभव' } })).json;
  await call(`/careers/jobs/${hiJob.id}/publish`, { method: 'POST', token: hr.token });

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 1000 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));

  // ── Candidate journey (English) ─────────────────────────────
  await page.goto(SITE + '/en');
  await page.getByRole('link', { name: 'Careers' }).click();
  await page.waitForURL(/\/en\/careers$/);
  check('footer Careers link opens the vacancies page', await page.getByRole('heading', { name: 'Work at Trieagle Times' }).isVisible());
  check('both vacancies listed', (await page.locator('main ul li').count()) === 2);
  await page.getByRole('link', { name: /Data Journalist/ }).click();
  await page.waitForURL(/\/en\/careers\/data-journalist$/);
  check('vacancy page shows description, requirements and facts', (await page.getByText('A portfolio of published data stories').isVisible()) && (await page.getByText('₹8–12 LPA').isVisible()));
  check('structured data (JobPosting) present for search engines', (await page.locator('script[type="application/ld+json"]').count()) === 1);
  await page.screenshot({ path: path.join(OUT, 'careers-job.png'), fullPage: true });

  const resume = path.join(os.tmpdir(), 'tt-cv.pdf');
  fs.writeFileSync(resume, '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
  await page.getByLabel('Full name').fill('Kabir Malhotra');
  await page.getByLabel('Email').fill('kabir@example.com');
  await page.getByLabel('Years of experience').fill('3');
  await page.getByLabel('Portfolio or published work (link)').fill('https://example.com/kabir');
  await page.getByLabel('Why do you want this role?').fill('I build data stories about city budgets.');
  await page.getByLabel(/Resume \(PDF/).setInputFiles(resume);
  await page.getByRole('button', { name: 'Submit application' }).click();
  const consentInvalid = await page.locator('input[name=consent]').evaluate((el) => !el.checkValidity());
  check('cannot submit without ticking consent (browser validation)', consentInvalid && !(await page.getByText('Thank you').isVisible()));
  await page.getByLabel(/I have read how Trieagle Times will use my data/).check();
  await page.getByRole('button', { name: 'Submit application' }).click();
  await page.getByText('Thank you — your application has been received.').waitFor({ timeout: 15000 });
  const ref = (await page.locator('strong.font-mono').innerText()).trim();
  check('application submitted; reference shown', /^[0-9A-F]{8}$/.test(ref), ref);
  await page.screenshot({ path: path.join(OUT, 'careers-applied.png'), fullPage: false });

  // ── Hindi page & phone width ────────────────────────────────
  await page.goto(SITE + '/hi/careers');
  check('Hindi careers page in Hindi', await page.getByRole('heading', { name: 'Trieagle Times के साथ काम करें' }).isVisible());
  const hiTitle = page.getByRole('heading', { name: 'संवाददाता (शहर डेस्क)' });
  const hiFont = await hiTitle.evaluate((el) => getComputedStyle(el).fontFamily);
  check('Hindi vacancy title set in Noto Serif Devanagari', hiFont.startsWith('"Noto Serif Devanagari'), hiFont);
  await hiTitle.click();
  await page.waitForURL(/\/hi\/careers\//);
  check('Hindi vacancy page: Hindi form labels and notice', (await page.getByLabel('पूरा नाम').isVisible()) && (await page.getByText('हम आपके आवेदन डेटा का उपयोग कैसे करते हैं').isVisible()));
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p2 = await phone.newPage();
  await p2.goto(`${SITE}/en/careers/data-journalist`);
  const ov = await p2.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('vacancy page fits a 390 px phone', ov <= 0, `overflow ${ov}px`);
  await p2.screenshot({ path: path.join(OUT, 'careers-phone.png'), fullPage: true });

  // ── HR reviews in the newsroom ──────────────────────────────
  const a = await ctx.newPage();
  a.on('pageerror', (e) => errors.push(e.message));
  await a.goto(ADMIN + '/login');
  await a.fill('input[name=email]', 'people@example.com');
  await a.fill('input[name=password]', 'People-Team-Hiring-2026');
  await a.click('button[type=submit]');
  await a.getByText('Two-factor verification').waitFor();
  await a.fill('input[name=code]', await code(hr.secret));
  await a.click('button[type=submit]');
  await a.getByText('Published articles').waitFor();
  const nav = await a.locator('nav[aria-label=Modules]').innerText();
  check('HR sees Careers and Applications, not Articles', nav.includes('Careers') && nav.includes('Applications') && !nav.includes('Articles'));
  await a.getByRole('button', { name: /Notifications, 1 unread/ }).click();
  await a.getByText('New application: Data Journalist').click();
  await a.getByRole('dialog', { name: 'Kabir Malhotra' }).waitFor();
  check('notification opens the application', true);
  check('applicant details shown', await a.getByRole('dialog').getByText('kabir@example.com').isVisible());
  const [download] = await Promise.all([a.waitForEvent('download'), a.getByRole('button', { name: /Download resume/ }).click()]);
  check('resume downloads with a safe file name', download.suggestedFilename() === 'kabir-malhotra-resume.pdf', download.suggestedFilename());
  await a.getByLabel('Move to stage').selectOption({ label: 'Shortlisted' });
  await a.getByLabel('Note (internal)').fill('Strong portfolio');
  await a.getByRole('button', { name: 'Update stage' }).click();
  await a.getByRole('dialog').getByText('“Strong portfolio”').waitFor();
  check('HR shortlists; note appears in history', true);
  await a.screenshot({ path: path.join(OUT, 'admin-application.png'), fullPage: false });
  await a.keyboard.press('Escape');
  await a.goto(ADMIN + '/careers');
  await a.getByRole('link', { name: '1' }).first().waitFor();
  check('vacancy list shows application count', true);
  await a.screenshot({ path: path.join(OUT, 'admin-careers.png'), fullPage: true });

  check('no client-side JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\nScreenshots: ${OUT}\n${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
