/**
 * Phase 8 issue builder in the browser. Requires a FRESHLY SEEDED database with API (:4000)
 * and admin (:3001).   node tests/e2e/issues.e2e.cjs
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
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const API = 'http://localhost:4000/api/v1';
const ADMIN = 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token, form } = {}) {
  const r = await fetch(API + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'The corporation approved the plan on Friday after a long debate in which councillors raised questions about roads, drains and water supply before the monsoon season begins in earnest.';

// Dates relative to today (India time), so the test never books in the past.
const dayFromNow = (n) => new Date(Date.now() + 330 * 60000 + n * 86400000).toISOString().slice(0, 10);
const D1 = dayFromNow(30);
const D3 = dayFromNow(37);

(async () => {
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  let token = r.json.accessToken;
  const SECRET = (await call('/auth/mfa/setup', { method: 'POST', token })).json.secret;
  token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: authenticator.generate(SECRET) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token, body: { allowSelfApproval: true } });
  const pubs = (await call('/publications', { token })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  await call(`/settings/publications/${en.id}/profile`, { method: 'PATCH', token, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} on behalf of {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
  await call(`/settings/publications/${en.id}/verify-registration`, { method: 'POST', token, body: { evidence: 'Checked against the registration certificate (test)' } });
  const ed = (await call('/editions', { method: 'POST', token, body: { publicationId: en.id, slug: 'navi-mumbai', name: 'Navi Mumbai', type: 'CITY' } })).json;
  const cats = Object.fromEntries((await call('/categories', { token })).json.map((c) => [c.slug, c.id]));
  const fd = new FormData();
  fd.append('file', new Blob([await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#2d4a6b' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'p.jpg');
  fd.append('altTextEn', 'Council hall');
  const photo = (await call('/media', { method: 'POST', token, form: fd })).json.media;
  for (const [cat, n] of [['national', 3], ['city', 2], ['sports', 2], ['business', 1], ['politics', 2]]) {
    for (let i = 0; i < n; i++) {
      let a = (await call('/articles', { method: 'POST', token, body: { language: 'en', headline: `${cat[0].toUpperCase() + cat.slice(1)} news ${i + 1}`, categoryId: cats[cat] } })).json;
      a = (await call(`/articles/${a.id}`, { method: 'PATCH', token, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body: doc(P, P), featuredMediaId: photo.id, isFeatured: cat === 'national' && i === 0 } })).json;
      for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token, body: { action } });
    }
  }
  const tpl = (await call('/templates', { token })).json.find((t) => t.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token, body: { publicationId: en.id, editionId: ed.id, issueDate: D1, templateId: tpl.id } })).json;
  const adv = (await call('/advertisers', { method: 'POST', token, body: { companyName: 'Harbour Paints Ltd' } })).json;
  const bk = (await call('/ad-bookings', { method: 'POST', token, body: { advertiserId: adv.id, channel: 'PRINT', adType: 'FRONT_PAGE', editionId: ed.id, publishDates: [D1], pageNumber: 1, placement: 'front-bottom-strip', widthColumns: 6, heightCm: 5.5, flatRate: '30000.00', gstRatePercent: 5 } })).json.bookings[0];
  const cf = new FormData();
  const adSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="2600" height="520"><rect width="100%" height="100%" fill="#0b5d8f"/><text x="1300" y="300" text-anchor="middle" font-family="Arial" font-size="120" fill="#fff">HARBOUR PAINTS — test creative</text></svg>';
  cf.append('file', new Blob([await sharp(Buffer.from(adSvg)).png().toBuffer()], { type: 'image/png' }), 'ad.png');
  const cr = (await call(`/ad-bookings/${bk.id}/creatives`, { method: 'POST', token, form: cf })).json;
  await call(`/ad-creatives/${cr.creatives[0].id}/review`, { method: 'POST', token, body: { decision: 'APPROVE' } });
  await call(`/ad-bookings/${bk.id}/status`, { method: 'POST', token, body: { status: 'CONFIRMED' } });

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message.slice(0, 120)}`));
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await new Promise((res) => setTimeout(res, 30000 - (Date.now() % 30000) + 500));
  await page.fill('input[name=code]', authenticator.generate(SECRET));
  await page.click('button[type=submit]');
  await page.getByText('Published articles').waitFor();

  // A publication without editions: the first edition is added inside the New issue form.
  await page.goto(`${ADMIN}/issues`);
  await page.getByRole('button', { name: 'New issue' }).click();
  const weekly = pubs.find((p) => p.slug === 'trieagle-times-en-weekly');
  await page.getByLabel('Publication').selectOption(weekly.id);
  const quick = page.getByTestId('quick-edition');
  await quick.waitFor();
  check('publication without editions offers to add one in place', (await page.getByLabel('Edition', { exact: true }).isDisabled()) && (await quick.textContent()).includes('has no editions yet'));
  await quick.getByLabel('Edition name').fill('Thane Weekly');
  await quick.getByLabel('Web address (slug)').fill('thane-weekly');
  await quick.getByLabel('City').fill('Thane');
  await quick.getByRole('button', { name: 'Add edition and use it' }).click();
  await quick.waitFor({ state: 'detached' });
  const chosen = await page.getByLabel('Edition', { exact: true }).evaluate((el) => el.options[el.selectedIndex]?.text);
  check('new edition is created and selected', chosen === 'Thane Weekly', chosen);
  await page.screenshot({ path: path.join(OUT, 'issues-quick-edition.png') });

  // Own content on the page: write a story, upload a photo and add an own advertisement in the designer.
  const thane = (await call('/publications', { token })).json.find((p) => p.slug === 'trieagle-times-en-weekly').editions.find((e) => e.slug === 'thane-weekly');
  const own = (await call('/newspapers', { method: 'POST', token, body: { publicationId: weekly.id, editionId: thane.id, issueDate: D3, templateId: tpl.id } })).json;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-own-'));
  const photoFile = path.join(tmp, 'my-photo.jpg');
  fs.writeFileSync(photoFile, await sharp({ create: { width: 2000, height: 1400, channels: 3, background: '#55704a' } }).jpeg().toBuffer());
  const adFile = path.join(tmp, 'my-ad.png');
  fs.writeFileSync(adFile, await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="900"><rect width="100%" height="100%" fill="#0d4d2b"/><text x="900" y="480" text-anchor="middle" font-family="Arial" font-size="110" fill="#fff">GREEN GROCERS (test)</text></svg>')).png().toBuffer());
  await page.goto(`${ADMIN}/issues/${own.id}/pages/1`);
  await page.locator('[data-block="lead-head"]').click();
  await page.getByRole('button', { name: 'Write story here' }).click();
  const ws = page.getByTestId('write-story');
  await ws.getByLabel('Headline', { exact: true }).fill('Market hours extended');
  await ws.getByLabel('Story').fill('Shops in the main market will stay open until 10 pm from Monday.\n\nTraders welcomed the decision.');
  await ws.getByRole('button', { name: 'Upload / choose photo' }).click();
  await page.locator('input[type=file]').last().setInputFiles(photoFile);
  await ws.getByText(/2000×1400px/).waitFor();
  await ws.getByRole('button', { name: 'Save on the page' }).click();
  await page.locator('[data-block="lead-head"]').getByText('Market hours extended').waitFor();
  check('story written in the designer appears on the page', true);
  check('its text flows into the frame', (await page.locator('[data-block^="lead-text"] p').count()) > 0);
  check('its photo is on the page', await page.locator('[data-block="lead-image"] img').isVisible().catch(() => false));
  await page.getByRole('button', { name: '+ Advertisement' }).click();
  const adPanel = page.getByTestId('own-ad');
  await adPanel.waitFor();
  await adPanel.getByLabel('Advertiser').fill('Green Grocers');
  await adPanel.getByRole('button', { name: 'Upload / choose advert image' }).click();
  await page.locator('input[type=file]').last().setInputFiles(adFile);
  await adPanel.getByText(/Your advertisement for/).waitFor();
  check('own advertisement placed from the designer', (await adPanel.textContent()).includes('Green Grocers'));
  check('it is labelled ADVERTISEMENT on the page', (await page.locator('[data-block^="advertisement-"]').first().innerText()).includes('ADVERTISEMENT'));
  await page.screenshot({ path: path.join(OUT, 'designer-own-content.png') });

  await page.goto(`${ADMIN}/issues/${issue.id}`);
  await page.getByRole('region', { name: 'Workflow' }).waitFor();
  check('workflow bar shows the stages', (await page.getByRole('region', { name: 'Workflow' }).locator('ol li').count()) === 4);
  await page.getByText(/Booked advertisement .* is not placed/).waitFor();
  check('unplaced booking listed as a warning', true);
  await page.getByRole('button', { name: 'Auto-fill empty story slots' }).click();
  await page.getByText(/Auto-fill placed \d+ stories/).waitFor();
  const autoMsg = await page.getByText(/Auto-fill placed \d+ stories/).innerText();
  check('auto-fill from the issue page', /placed ([5-9]|\d{2,}) stories/.test(autoMsg), autoMsg);
  await page.getByTestId('add-pages').getByRole('button', { name: 'Add' }).click();
  await page.getByText(/4 pages added\. The newspaper now has 8 pages\./).waitFor();
  check('eight page thumbnails after adding four', (await page.locator('a[href*="/pages/"]').count()) === 8);
  await page.getByTestId('page-card-2').getByRole('button', { name: 'Duplicate' }).click();
  await page.getByText(/Page 2 duplicated as page 3/).waitFor();
  check('a page can be duplicated', (await page.locator('a[href*="/pages/"]').count()) === 9);
  // Delete five pages again (page 3 = the copy, then the four added pages); confirm every question.
  const accept = (d) => d.accept();
  page.on('dialog', accept);
  for (let i = 0; i < 5; i++) {
    const n = await page.locator('a[href*="/pages/"]').count();
    await page.getByTestId(`delete-page-${i === 0 ? 3 : n - 1}`).click();
    await page.waitForFunction((want) => document.querySelectorAll('a[href*="/pages/"]').length === want, n - 1, { timeout: 30000 });
  }
  page.off('dialog', accept);
  check('back to four pages', (await page.locator('a[href*="/pages/"]').count()) === 4);
  await page.getByLabel(new RegExp(`Place ${bk.bookingNumber}`)).selectOption({ index: 1 });
  await page.getByText(/Advertisement placed\./).waitFor();
  check('booked advertisement placed from the issue page', await page.getByText(/placed: p\. 1/).isVisible());
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, 'issue-overview.png'), fullPage: true });

  await page.goto(`${ADMIN}/issues/${issue.id}/pages/1`);
  await page.getByText('All changes saved').waitFor();
  check('creative shows in the front-page ad zone', await page.locator('[data-block="ad-front-strip"] img').isVisible());
  check('lead story auto-filled with the featured national story', (await page.locator('[data-block="lead-head"]').innerText()).includes('National news 1'));
  await page.screenshot({ path: path.join(OUT, 'issue-front-filled.png') });

  await page.goto(`${ADMIN}/issues/${issue.id}`);
  await page.getByRole('button', { name: 'Submit to Super Admin for approval' }).click();
  await page.getByText('Newspaper successfully submitted to Super Admin for review and approval.').waitFor({ timeout: 120000 });
  check('submission confirmed with a reference', /TT\/SUB\/\d{4}-\d{2}\/\d{5}/.test(await page.getByRole('status').filter({ hasText: 'successfully submitted' }).innerText()));
  check('stage shows pending Super Admin approval', (await page.getByRole('region', { name: 'Workflow' }).locator('li.bg-navy-solid').innerText()) === 'Pending Super Admin approval');
  await page.getByRole('button', { name: 'Approve and publish' }).click();
  await page.getByRole('button', { name: 'Yes, approve and publish' }).click();
  await page.getByText(/Approved and published\. The final PDF is ready/).waitFor({ timeout: 180000 });
  check('Super Admin approved and published from the issue page', (await page.getByRole('region', { name: 'Workflow' }).locator('li.bg-navy-solid').innerText()) === 'Approved & published');
  check('pages are read-only after publication', await page.getByText(/no longer editable/).isVisible());
  check('final PDF offered to the Super Admin', await page.getByRole('button', { name: /Download final PDF/ }).isVisible());
  check('two snapshots listed (as submitted, as published)', (await page.getByRole('link', { name: /^Snapshot \d+$/ }).count()) === 2);
  await page.getByRole('link', { name: 'Snapshot 1' }).click();
  await page.getByText('Issue snapshot (read-only)').waitFor();
  await page.locator('[data-block="lead-head"]').waitFor();
  check('snapshot renders the page as it was', (await page.locator('[data-block="lead-head"]').innerText()).includes('National news 1'));
  await page.screenshot({ path: path.join(OUT, 'issue-snapshot.png') });

  await page.goto(`${ADMIN}/schedules`);
  await page.getByLabel('Publication').selectOption(en.id);
  await page.getByLabel('Edition', { exact: true }).selectOption(ed.id);
  await page.getByLabel('Template').selectOption(tpl.id);
  await page.getByLabel('Starts').fill(new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10));
  await page.getByLabel('Sun').uncheck();
  await page.getByRole('button', { name: 'Save schedule' }).click();
  await page.getByText(/Schedule saved/).waitFor();
  check('schedule listed', await page.getByRole('cell', { name: 'Mon, Tue, Wed, Thu, Fri, Sat' }).first().waitFor({ timeout: 10000 }).then(() => true, () => false));
  await page.getByRole('button', { name: 'Create next week’s issues now' }).click();
  await page.getByText(/issue\(s\) created for the coming week|already exist/).waitFor();
  check('scheduled issues generated from the UI', /\d+ issue\(s\) created/.test(await page.getByText(/issue\(s\) created|already exist/).innerText()));

  check('no JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`\nScreenshots: ${OUT}\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
