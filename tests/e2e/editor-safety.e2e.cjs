/**
 * Story editor safety: the photo description (alt text) is edited inside the story editor without
 * losing unsaved story text, and leaving the editor with unsaved changes (menu or any link) asks
 * first. Needs API (:4000) and admin (:3001) on a FRESHLY SEEDED database.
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

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  t = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  const cats = Object.fromEntries((await call('/categories', { token: t })).json.map((c) => [c.slug, c.id]));
  const fd = new FormData();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="100%" height="100%" fill="#2d4a6b"/></svg>';
  fd.append('file', new Blob([await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer()], { type: 'image/jpeg' }), 'bus.jpg');
  fd.append('credit', 'Trieagle Times');
  const photo = (await call('/media', { method: 'POST', token: t, form: fd })).json.media;
  let a = (await call('/articles', { method: 'POST', token: t, body: { language: 'en', headline: 'Bus lane opens on the coastal road', categoryId: cats.national } })).json;
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: t, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', featuredMediaId: photo.id } })).json;
  check('setup: a story with a photo that has no description', Boolean(a.id) && !photo.altTextEn);

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await new Promise((r) => setTimeout(r, 31_000 - (Date.now() % 30_000))); // a fresh one-time code
  await page.fill('input[name=code]', authenticator.generate(S));
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto(`${ADMIN}/articles/${a.id}`);
  const headline = page.locator('textarea[placeholder="Headline"]');
  await headline.waitFor({ timeout: 30000 }).catch(async (e) => {
    await page.screenshot({ path: path.join(OUT, 'editor-safety-debug.png') });
    console.log('DEBUG url', page.url(), (await page.locator('main').innerText().catch(() => '')).slice(0, 400));
    throw e;
  });
  // 1. Unsaved story text…
  await headline.fill('Bus lane opens on the coastal road on Friday');
  // 2. …and the photo description added right in the editor.
  const box = page.getByTestId('photo-alt-editor');
  check('the photo description can be edited inside the story editor', await box.isVisible());
  await page.getByLabel('Photo description in English').fill('A red bus driving in the new lane on the coastal road');
  await page.getByRole('button', { name: 'Save photo description' }).click();
  await box.getByRole('status').waitFor();
  check('photo description saved', (await call(`/media/${photo.id}`, { token: t })).json.altTextEn === 'A red bus driving in the new lane on the coastal road');
  check('the unsaved story text is still there (nothing vanished)', (await headline.inputValue()) === 'Bus lane opens on the coastal road on Friday');
  check('the media-library link opens in a new tab', (await page.getByRole('link', { name: /Open this photo in the media library/ }).getAttribute('target')) === '_blank');
  // 3. Leaving through the menu with unsaved changes asks first; Cancel keeps the work.
  let asked = '';
  page.once('dialog', (d) => {
    asked = d.message();
    void d.dismiss();
  });
  await page.locator('nav[aria-label="Modules"] a[href="/articles"]').first().click();
  await page.waitForTimeout(800);
  check('leaving with unsaved changes asks first', asked.includes('unsaved changes'), asked.slice(0, 80));
  check('Cancel keeps you on the story with your text', page.url().includes(`/articles/${a.id}`) && (await headline.inputValue()) === 'Bus lane opens on the coastal road on Friday');
  // 4. After saving, leaving does not ask.
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
  await page.getByText(/Saved/).first().waitFor({ timeout: 15000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  let askedAgain = false;
  page.once('dialog', (d) => {
    askedAgain = true;
    void d.accept();
  });
  await page.locator('nav[aria-label="Modules"] a[href="/articles"]').first().click();
  await page.waitForURL((u) => u.pathname === '/articles', { timeout: 10000 }).catch(() => undefined);
  check('after saving, leaving does not ask', !askedAgain && !page.url().includes(`/articles/${a.id}`));
  check('the story was saved with the new headline', (await call(`/articles/${a.id}`, { token: t })).json.headline === 'Bus lane opens on the coastal road on Friday');
  check('no page errors', errors.length === 0, errors.join(' | '));
  await page.screenshot({ path: path.join(OUT, 'editor-safety.png') });
  await browser.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
