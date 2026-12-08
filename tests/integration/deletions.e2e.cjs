/**
 * Delete for everything the newsroom creates: editions, issues, schedules, reporters, live blogs,
 * polls, rate cards, ad bookings, job posts, designs, advertisers and stories — with the safety
 * rules (in use, someone's byline, built-in, published) refusing with a clear reason.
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
const W = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const del = (type, id, token) => call(`/delete/${type}/${id}`, { method: 'DELETE', token });
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'The municipal corporation approved the revised budget on Friday after a four-hour debate in which councillors raised questions about road repairs and drainage.';
const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  const sa = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const tpl = (await call('/templates', { token: sa })).json.find((x) => x.familyKey === 'TT-CLE-001');

  // Editions
  const used = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'nagpur', name: 'Nagpur', type: 'CITY' } })).json;
  const unused = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'nashik', name: 'Nashik', type: 'CITY' } })).json;
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: used.id, issueDate: '2026-12-10', templateId: tpl.id, pageCount: 4 } })).json;
  let r = await del('edition', used.id, sa);
  check('an edition with a newspaper issue is not deleted (reason given)', r.status === 409 && /newspaper issue/.test(r.json.message), r.json?.message);
  r = await del('edition', unused.id, sa);
  check('an unused edition is deleted', r.status === 200 && !(await call('/publications', { token: sa })).json.find((p) => p.id === en.id).editions.some((e) => e.id === unused.id));

  // Issues and schedules
  r = await del('issue', issue.id, sa);
  check('a newspaper issue (with its pages) is deleted', r.status === 200 && (await call(`/newspapers/${issue.id}`, { token: sa })).status === 404);
  check('…then its edition can be deleted too', (await del('edition', used.id, sa)).status === 200);
  const ed2 = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'thane', name: 'Thane', type: 'CITY' } })).json;
  const sch = (await call('/schedules', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed2.id, templateId: tpl.id, daysOfWeek: [1, 2, 3], deadlineTime: '22:30', effectiveFrom: today } })).json;
  check('a publication schedule is deleted', (await del('schedule', sch.id, sa)).status === 200 && !(await call('/schedules', { token: sa })).json.some((s) => s.id === sch.id));

  // Reporters
  const rep = (await call('/reporters', { method: 'POST', token: sa, body: { displayNameEn: 'Asha Kulkarni' } })).json;
  const rep2 = (await call('/reporters', { method: 'POST', token: sa, body: { displayNameEn: 'Ravi Menon' } })).json;
  let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: 'Civic body passes the revised budget', categoryId: cats.national } })).json;
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'The revised budget passed after a long debate.', body: doc(P, P, P), reporterId: rep.id } })).json;
  r = await del('reporter', rep.id, sa);
  check('a reporter with a byline is not deleted (switch off instead)', r.status === 409 && /byline/.test(r.json.message));
  check('a reporter without stories is deleted', (await del('reporter', rep2.id, sa)).status === 200);

  // Live blogs, polls
  const lb = (await call('/liveblogs', { method: 'POST', token: sa, body: { language: 'en', title: 'Heavy rain: live updates', summary: 'Waterlogging and train services.' } })).json;
  check('a live blog is deleted', (await del('liveblog', lb.id, sa)).status === 200);
  const poll = (await call('/polls', { method: 'POST', token: sa, body: { language: 'en', question: 'Should the civic body publish ward-wise budgets?', options: ['Yes', 'No'] } })).json;
  check('a poll is deleted', (await del('poll', poll.id, sa)).status === 200);

  // Advertising
  const card = (await call('/ad-rate-cards', { method: 'POST', token: sa, body: { name: 'Inside display colour', publicationId: en.id, adType: 'INSIDE_DISPLAY', colorMode: 'COLOUR', ratePerColumnCm: '250.00', gstRatePercent: 5, effectiveFrom: today } })).json;
  check('a rate card is deleted', (await del('rate-card', card.id, sa)).status === 200);
  const adv = (await call('/advertisers', { method: 'POST', token: sa, body: { companyName: 'Lakeview Homes' } })).json;
  const bk = (await call('/ad-bookings', { method: 'POST', token: sa, body: { advertiserId: adv.id, channel: 'PRINT', adType: 'FRONT_PAGE', editionId: ed2.id, publishDates: ['2026-12-15'], pageNumber: 1, placement: 'front-bottom-strip', widthColumns: 6, heightCm: 5.5, flatRate: '25000.00', gstRatePercent: 5 } })).json.bookings?.[0];
  check('an ad booking is deleted', bk && (await del('booking', bk.id, sa)).status === 200);
  check('an advertiser is deleted', (await call(`/advertisers/${adv.id}`, { method: 'DELETE', token: sa })).status === 204);

  // Job posts
  const job = (await call('/careers/jobs', { method: 'POST', token: sa, body: { title: 'Court Correspondent', location: 'Mumbai', employmentType: 'FULL_TIME', department: 'Newsroom', positions: 1, description: 'Report on the Bombay High Court and the trial courts for our national and city editions, with accuracy and care for privacy.', requirements: '- Court reporting experience', applicationDeadline: new Date(Date.now() + 20 * 86_400_000).toISOString() } })).json;
  check('a job post is deleted', job?.id && (await del('job', job.id, sa)).status === 200);

  // Designs
  r = await del('design', tpl.id, sa);
  check('a built-in newspaper design is never deleted', r.status === 409 && r.json.code === 'SYSTEM_DESIGN');

  // Stories
  for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
  const pub = (await call(`/articles/${a.id}`, { token: sa })).json;
  check('the Super Admin sees “Delete story” on a published story', pub.status === 'PUBLISHED' && pub.permissions.canDelete === true);
  const url = `${W}/en/national/${encodeURIComponent(pub.slug)}`;
  check('the story is on the website', (await fetch(url)).status === 200);
  check('the Super Admin deletes a published story', (await call(`/articles/${a.id}`, { method: 'DELETE', token: sa })).status === 204);
  check('…and it is gone from the website', (await fetch(url, { cache: 'no-store' })).status === 404);
  check('…so the reporter can now be deleted', (await del('reporter', rep.id, sa)).status === 200);

  // Rules for other users and nonsense
  check('an unknown kind is refused', (await del('universe', a.id, sa)).status === 400);
  check('deleting something that does not exist says so', (await del('poll', '00000000-0000-4000-8000-000000000000', sa)).status === 404);
  check('not signed in: refused', (await del('poll', poll.id)).status === 401);

  // The newsroom's Delete button
  const ed3 = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'kolhapur', name: 'Kolhapur', type: 'CITY' } })).json;
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  page.on('dialog', (d) => void d.accept());
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await new Promise((ok) => setTimeout(ok, 31_000 - (Date.now() % 30_000)));
  await page.fill('input[name=code]', authenticator.generate(S));
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto(ADMIN + '/editions');
  const row = page.locator('tr', { hasText: 'Kolhapur' });
  await row.waitFor();
  await row.getByTestId('delete-edition').click();
  await page.locator('tr', { hasText: 'Kolhapur' }).waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  check('Editions page: the Delete button removes an edition after asking', (await page.locator('tr', { hasText: 'Kolhapur' }).count()) === 0 && !(await call('/publications', { token: sa })).json.find((p) => p.id === en.id).editions.some((e) => e.id === ed3.id));
  await browser.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
