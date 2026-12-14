/**
 * Newspaper issues cover a range of dates (Trieagle Times: 1–15 and 16–end of the month):
 * default half-month, custom ranges, bad ranges refused, "Change dates", twice-a-month schedules,
 * and the range printed on the page (designer masthead / folio).
 * Needs the API (:4000) and admin (:3001) on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const ADMIN = 'http://localhost:3001';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const d10 = (x) => (x ? String(x).slice(0, 10) : x);

(async () => {
  const t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  const sa = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  const en = (await call('/publications', { token: sa })).json.find((p) => p.slug === 'trieagle-times-en-daily');
  const tpl = (await call('/templates', { token: sa })).json.find((x) => x.familyKey === 'TT-CLE-001');
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'pune', name: 'Pune', type: 'CITY' } })).json;
  const mk = (body) => call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, templateId: tpl.id, ...body } });

  // Defaults: the half-month
  let r = await mk({ issueDate: '2027-01-01' });
  const first = r.json;
  let got = (await call(`/newspapers/${first.id}`, { token: sa })).json;
  check('an issue starting on the 1st covers 1–15 by default', r.status === 201 && d10(got.issueDate) === '2027-01-01' && d10(got.periodEnd) === '2027-01-15', JSON.stringify([got.issueDate, got.periodEnd]));
  r = await mk({ issueDate: '2027-02-16' });
  got = (await call(`/newspapers/${r.json.id}`, { token: sa })).json;
  check('an issue starting on the 16th covers to the month’s last day (28 Feb)', d10(got.periodEnd) === '2027-02-28');
  // Custom range
  r = await mk({ issueDate: '2027-03-05', periodEnd: '2027-03-21' });
  got = (await call(`/newspapers/${r.json.id}`, { token: sa })).json;
  check('any from–to range can be chosen (5–21 March)', d10(got.periodEnd) === '2027-03-21');
  // Bad ranges
  r = await mk({ issueDate: '2027-04-15', periodEnd: '2027-04-01' });
  check('an end date before the start is refused', r.status === 400 && /before/.test(r.json.message));
  r = await mk({ issueDate: '2027-04-01', periodEnd: '2027-09-01' });
  check('a range longer than two months is refused', r.status === 400);

  // Change dates
  r = await call(`/newspapers/${first.id}/period`, { method: 'PUT', token: sa, body: { issueDate: '2027-01-16', periodEnd: '2027-01-31' } });
  got = (await call(`/newspapers/${first.id}`, { token: sa })).json;
  check('“Change dates” moves the issue to 16–31 January', r.status === 200 && d10(got.issueDate) === '2027-01-16' && d10(got.periodEnd) === '2027-01-31');
  r = await call(`/newspapers/${first.id}/period`, { method: 'PUT', token: sa, body: { issueDate: '2027-01-16', periodEnd: '2027-01-10' } });
  check('…and refuses a backwards range', r.status === 400);
  const page = (await call(`/newspapers/${first.id}/pages/1`, { token: sa })).json;
  check('the designer receives the range for the masthead', d10(page.issue?.periodEnd) === '2027-01-31');

  // Twice-a-month schedule
  const ed2 = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'nashik', name: 'Nashik', type: 'CITY' } })).json;
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  r = await call('/schedules', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed2.id, templateId: tpl.id, daysOfWeek: [], halfMonthly: true, deadlineTime: '22:30', effectiveFrom: today } });
  check('a twice-a-month schedule is saved', r.status === 201 && r.json.halfMonthly === true, JSON.stringify(r.json).slice(0, 200));
  r = await call('/schedules/generate', { method: 'POST', token: sa, body: { days: 31 } });
  const made = (await call(`/newspapers?editionId=${ed2.id}`, { token: sa })).json;
  const okDates = made.length >= 1 && made.length <= 2 && made.every((n) => { const d = d10(n.issueDate); const e = d10(n.periodEnd); return (d.endsWith('-01') && e.endsWith('-15')) || (d.endsWith('-16') && Number(e.slice(8)) >= 28); });
  check('the schedule creates issues only on the 1st and 16th, covering their half-months', okDates, JSON.stringify(made.map((n) => [d10(n.issueDate), d10(n.periodEnd)])));
  r = await call('/schedules/generate', { method: 'POST', token: sa, body: { days: 31 } });
  check('…and running it again creates nothing twice', (await call(`/newspapers?editionId=${ed2.id}`, { token: sa })).json.length === made.length);

  // Printed on the page
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const pg = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  await pg.goto(ADMIN + '/login');
  await pg.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await pg.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await pg.click('button[type=submit]');
  await pg.getByText('Two-factor verification').waitFor();
  await new Promise((ok) => setTimeout(ok, 31_000 - (Date.now() % 30_000)));
  await pg.fill('input[name=code]', authenticator.generate(S));
  await pg.click('button[type=submit]');
  await pg.waitForURL((u) => !u.pathname.startsWith('/login'));
  await pg.goto(`${ADMIN}/issues/${first.id}/pages/1`);
  await pg.waitForTimeout(4000);
  const text = await pg.locator('body').innerText();
  check('the front page prints “16–31 January 2027”', text.includes('16–31 January 2027'), text.slice(0, 200).replace(/\s+/g, ' '));
  await pg.goto(`${ADMIN}/issues/${first.id}`);
  await pg.getByTestId('issue-dates').waitFor();
  check('the issue page shows the range', (await pg.getByTestId('issue-dates').innerText()).includes('16–31 January 2027'));
  await pg.getByTestId('issue-dates').getByText('Change dates').click();
  await pg.getByLabel('Covers from').fill('2027-01-01');
  await pg.getByTestId('issue-dates').getByRole('button', { name: 'Save' }).click();
  await pg.waitForTimeout(1500);
  check('Change dates in the newsroom: picking the 1st fills in the 15th and saves', (await pg.getByTestId('issue-dates').innerText()).includes('1–15 January 2027'));
  await pg.goto(`${ADMIN}/issues`);
  await pg.getByRole('button', { name: 'New issue' }).click();
  await pg.getByTestId('issue-period').waitFor();
  check('New issue form offers 1–15 / 16–end and shows how it will print', /Printed on the paper as: (1–15|16–\d\d) /.test(await pg.getByTestId('issue-period').innerText()));
  await browser.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
