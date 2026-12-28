/**
 * Browser end-to-end test of the Phase 2 newsroom UI (Playwright, installed Chrome).
 * Requires a FRESHLY SEEDED database with the API (:4000) and admin (:3001) running.
 *
 *   node tests/e2e/admin-cms.e2e.cjs           # PW_CHANNEL=chromium to use Playwright's Chromium
 *
 * Users are provisioned through the API (Super Admin, editor with 2FA); everything a
 * journalist does — password change, writing in English and Hindi, uploading a photo,
 * submitting, reviewing, publishing, conflicting edits — is done in the browser.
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
const API = (process.env.API_URL ?? 'http://localhost:4000') + '/api/v1';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const call = async (p, { method = 'GET', body, token } = {}) => {
  const h = { 'x-tt-csrf': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const r = await fetch(API + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};

async function apiEnrol(email, password, newPassword) {
  let r = await call('/auth/login', { method: 'POST', body: { email, password } });
  let token = r.json.accessToken;
  if ((await call('/auth/me', { token })).json.mustChangePassword) await call('/auth/password', { method: 'POST', token, body: { currentPassword: password, newPassword } });
  const s = await call('/auth/mfa/setup', { method: 'POST', token });
  const e = await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } });
  return { token: e.json.accessToken, secret: s.json.secret };
}

async function uiLogin(page, email, password, secret) {
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', password);
  await page.click('button[type=submit]');
  if (secret) {
    await page.getByText('Two-factor verification').waitFor();
    await page.fill('input[name=code]', await code(secret));
    await page.click('button[type=submit]');
  }
}

(async () => {
  // ── Provision via API ─────────────────────────────────────────
  const sa = await apiEnrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  const roles = (await call('/rbac/roles', { token: sa.token })).json;
  const roleId = (k) => roles.find((r) => r.key === k).id;
  const ed = (await call('/users', { method: 'POST', token: sa.token, body: { email: 'desk.editor@example.com', displayName: 'Meera Desk', roleIds: [roleId('EDITOR')] } })).json;
  const edAuth = await apiEnrol('desk.editor@example.com', ed.temporaryPassword, 'Desk-Editor-Phrase-2026');
  const rep = (await call('/users', { method: 'POST', token: sa.token, body: { email: 'city.reporter@example.com', displayName: 'Arjun City', roleIds: [roleId('REPORTER')] } })).json;
  await call('/reporters', { method: 'POST', token: sa.token, body: { displayNameEn: 'Arjun Mehta', displayNameHi: 'अर्जुन मेहता', userId: rep.user.id, beat: 'City' } });

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const errors = [];
  const newPage = async (ctx) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    return p;
  };

  // ── Reporter: temporary password → own password ─────────────
  const repCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const r = await newPage(repCtx);
  await uiLogin(r, 'city.reporter@example.com', rep.temporaryPassword);
  await r.waitForURL(/\/security\?password=1/);
  check('reporter with temporary password is sent to Account security', true);
  check('navigation locked until password changed', await r.getByText('Choose a new password to unlock the newsroom.').isVisible());
  await r.fill('input[name=currentPassword]', rep.temporaryPassword);
  await r.fill('input[name=newPassword]', 'City-Beat-Monsoon-Rains');
  await r.fill('input[name=confirmPassword]', 'City-Beat-Monsoon-Rains');
  await r.getByRole('button', { name: 'Change password' }).click();
  await r.getByText('Password changed.').waitFor();
  await r.goto(ADMIN + '/');
  await r.getByText('Published articles').waitFor();
  check('after changing password the dashboard opens', true);
  const repNav = await r.locator('nav[aria-label=Modules]').innerText();
  check('reporter sees My Stories but not Users/Settings/Audit', repNav.includes('My Stories') && !repNav.includes('Users') && !repNav.includes('Audit Logs'));

  // ── Reporter writes an English story ────────────────────────
  await r.goto(ADMIN + '/articles/new');
  await r.getByLabel('Headline').fill('Monsoon flooding closes three city underpasses');
  await r.getByLabel('Section').selectOption({ label: 'City · शहर' });
  await r.getByRole('button', { name: 'Create draft' }).click();
  await r.waitForURL(/\/articles\/[0-9a-f-]{36}$/);
  const articleUrl = r.url();
  await r.locator('[aria-label="Article body"]').waitFor();
  check('new draft opens in the editor', await r.getByText('Draft', { exact: true }).first().isVisible());
  const body = r.locator('[aria-label="Article body"]');
  await body.click();
  await r.keyboard.type('Three underpasses in the eastern suburbs were closed on Thursday after heavy overnight rain flooded the roadway, traffic police said. ');
  await r.getByRole('button', { name: 'Bold' }).click();
  await r.keyboard.type('Commuters were diverted');
  await r.getByRole('button', { name: 'Bold' }).click();
  await r.keyboard.type(' through the service road, adding nearly forty minutes to journeys during the morning peak.');
  await r.keyboard.press('Enter');
  await r.getByRole('button', { name: 'Section heading' }).click();
  await r.keyboard.type('Drainage work');
  await r.keyboard.press('Enter');
  await r.keyboard.type('Municipal officials said pumps had been deployed and the underpasses would reopen once water levels fell.');
  await r.getByLabel('Summary').fill('Heavy overnight rain flooded three eastern underpasses; traffic was diverted.');
  check('unsaved-changes indicator shown', await r.getByText('Unsaved changes').isVisible());

  // Featured image via the media picker (upload from the picker)
  const img = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#4b6e8a' } }).jpeg().toBuffer();
  const imgPath = path.join(os.tmpdir(), 'tt-flood.jpg');
  fs.writeFileSync(imgPath, img);
  await r.getByRole('button', { name: 'Choose image' }).click();
  await r.locator('[role=dialog] input[type=file]').setInputFiles(imgPath);
  await r.getByText('New image selected — save to preview.').waitFor({ timeout: 20000 });
  check('photo uploaded from the picker and selected', true);
  await r.getByLabel('Caption').fill('Water at the Andheri underpass on Thursday morning');
  await r.getByRole('button', { name: 'Save', exact: true }).click();
  await r.getByText(/Saved as version \d+\./).waitFor();
  check('story saved (new version)', true);
  check('alt-text blocker shown in publishing checklist', await r.getByText('The featured image needs English alt text for accessibility').isVisible());
  await r.reload();
  await body.waitFor();
  const html = await body.innerHTML();
  check('formatting persisted after reload (bold + H2)', html.includes('<strong>Commuters were diverted</strong>') && html.includes('<h2>Drainage work</h2>'));

  // Fix the photo description right in the story editor (no page change, nothing lost)
  await r.getByLabel('Photo description in English').fill('Flood water fills a road underpass');
  await r.getByRole('button', { name: 'Save photo description' }).click();
  await r.getByText('Photo description saved (your story is unchanged).').waitFor();
  check('photo description saved from the story editor', true);
  await r.screenshot({ path: path.join(OUT, 'photo-alt-in-editor.png'), fullPage: true });

  await r.goto(articleUrl);
  await r.getByText('Ready to publish.').waitFor();
  check('publishing checklist clear', true);
  await r.getByRole('button', { name: 'Submit for review' }).click();
  await r.getByRole('button', { name: 'Confirm' }).click();
  await r.getByText(/Submit for review: done/).waitFor();
  check('reporter submits for review', await r.getByText('Submitted', { exact: true }).first().isVisible());
  check('editor no longer editable by reporter', await r.getByText(/This story is with the editors\./).isVisible());

  // ── Reporter writes a Hindi story (Devanagari typing) ───────
  await r.goto(ADMIN + '/articles/new');
  await r.getByLabel('हिन्दी (Hindi)').check();
  await r.getByLabel('शीर्षक (Headline)').fill('बारिश से शहर के तीन अंडरपास बंद');
  await r.getByLabel('Section').selectOption({ label: 'City · शहर' });
  await r.getByRole('button', { name: 'Create draft' }).click();
  await r.waitForURL(/\/articles\/[0-9a-f-]{36}$/);
  const hiBody = r.locator('[aria-label="लेख का मुख्य भाग"]');
  await hiBody.click();
  const HI = 'रातभर हुई भारी बारिश के बाद पूर्वी उपनगरों के तीन अंडरपास गुरुवार को बंद कर दिए गए। यातायात पुलिस ने बताया कि वाहनों को सर्विस रोड से मोड़ा गया।';
  await r.keyboard.insertText(HI);
  await r.getByRole('button', { name: 'Save', exact: true }).click();
  await r.getByText(/Saved as version \d+\./).waitFor();
  await r.reload();
  await hiBody.waitFor();
  check('Devanagari text round-trips exactly through editor, API and database', (await hiBody.innerText()).trim() === HI);
  const font = await hiBody.evaluate((el) => getComputedStyle(el).fontFamily);
  check('Hindi editor uses Noto Serif Devanagari', font.startsWith('"Noto Serif Devanagari'), font);
  check('Hindi slug keeps matras', decodeURIComponent(await r.getByLabel('URL slug').inputValue()) === 'बारिश-से-शहर-के-तीन-अंडरपास-बंद');
  await r.screenshot({ path: path.join(OUT, 'editor-hindi.png'), fullPage: false });

  // ── Editor reviews and publishes ────────────────────────────
  const edCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const e = await newPage(edCtx);
  await uiLogin(e, 'desk.editor@example.com', 'Desk-Editor-Phrase-2026', edAuth.secret);
  await e.getByText('Published articles').waitFor();
  const bell = e.getByRole('button', { name: /Notifications, \d+ unread/ });
  check('editor sees unread notification badge', await bell.isVisible());
  await bell.click();
  await e.getByText('A story was submitted for review').first().click();
  await e.waitForURL(articleUrl);
  check('notification opens the submitted story', true);
  const versionText = async () => (await e.locator('text=/^v\\d+ · /').first().innerText()).split(' ')[0];
  const vBefore = await versionText();
  await e.getByRole('button', { name: 'Start review' }).click();
  await e.getByRole('button', { name: 'Confirm' }).click();
  await e.getByText(/Start review: done/).waitFor();
  await e.getByRole('button', { name: 'Return for revision' }).click();
  check('return requires a comment (Confirm disabled)', await e.getByRole('button', { name: 'Confirm' }).isDisabled());
  await e.getByRole('button', { name: 'Cancel' }).click();
  await e.getByRole('button', { name: 'Approve' }).click();
  await e.getByRole('button', { name: 'Confirm' }).click();
  await e.getByText(/Approve: done/).waitFor();
  await e.getByRole('button', { name: 'Publish now' }).click();
  await e.getByRole('button', { name: 'Confirm' }).click();
  await e.getByText(/Publish now: done/).waitFor();
  check('editor publishes the story', await e.getByText('Published', { exact: true }).first().isVisible());
  check('workflow actions alone create no new versions (regression: phantom edits)', (await versionText()) === vBefore, `${vBefore} → ${await versionText()}`);
  check('no phantom "Unsaved changes" after publishing', !(await e.getByText('Unsaved changes').isVisible()));
  await e.screenshot({ path: path.join(OUT, 'editor-published.png'), fullPage: true });

  // ── Concurrent edit conflict ────────────────────────────────
  const e2 = await newPage(edCtx);
  await e2.goto(articleUrl);
  await e2.locator('[aria-label="Article body"]').waitFor();
  await e.getByLabel('Summary').fill('Heavy overnight rain flooded three eastern underpasses; traffic was diverted for hours.');
  await e.getByRole('button', { name: 'Save', exact: true }).click();
  await e.getByText(/Saved as version \d+\./).waitFor();
  await e2.getByLabel('Summary').fill('A conflicting summary typed in a second tab.');
  await e2.getByRole('button', { name: 'Save', exact: true }).click();
  await e2.getByText('Someone else saved this story after you opened it.').waitFor();
  check('second tab gets a conflict warning instead of overwriting', true);

  // Corrections on the published story
  await e.getByText('Corrections (0)').click();
  await e.getByLabel('Note shown to readers').fill('An earlier version named the wrong suburb.');
  await e.getByRole('button', { name: 'Publish note' }).click();
  await e.getByText('Correction published with the story.').waitFor();
  check('correction added from the editor', await e.getByText('Corrections (1)').isVisible());

  // Reporter is notified
  await r.goto(ADMIN + '/notifications');
  await r.getByText('Your story was published').waitFor();
  check('reporter notified that the story was published', true);

  // ── Super Admin: dashboard chart, users, settings ───────────
  const saCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const s = await newPage(saCtx);
  await uiLogin(s, env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD, sa.secret);
  await s.getByText('Stories published per day · last 30 days').waitFor();
  const svgLabel = await s.locator('svg[aria-label^="Stories published per day"]').getAttribute('aria-label');
  check('dashboard chart shows 1 English story published', svgLabel.includes('1 English, 0 Hindi'), svgLabel);
  await s.getByRole('button', { name: 'View as table' }).click();
  check('chart has a table view', await s.locator('figure table').isVisible());
  await s.getByRole('button', { name: 'View chart' }).click();
  await s.screenshot({ path: path.join(OUT, 'dashboard.png'), fullPage: true });

  await s.goto(ADMIN + '/users');
  await s.getByRole('button', { name: 'New user' }).click();
  await s.getByLabel('Full name').fill('Kavya Designer');
  await s.getByLabel('Work email').fill('kavya.designer@example.com');
  await s.getByLabel('Newspaper Designer').check();
  await s.getByRole('button', { name: 'Create user' }).click();
  const tempPw = await s.locator('code.select-all').innerText();
  check('new user created; one-time temporary password displayed', /^[\w]{5}(-[\w]{5}){3}$/.test(tempPw.trim()));
  await s.getByRole('button', { name: 'Done' }).click();
  await s.screenshot({ path: path.join(OUT, 'users.png'), fullPage: true });

  await s.goto(ADMIN + '/settings');
  await s.getByText('Not verified').first().waitFor();
  check('settings show registration as not verified', true);
  await s.getByLabel('Printer').fill('Sample Printing Works');
  await s.getByRole('button', { name: /^Save Trieagle Times/ }).click();
  await s.getByText('Saved.').waitFor();
  check('imprint particulars saved', true);
  await s.screenshot({ path: path.join(OUT, 'settings.png'), fullPage: true });

  await s.goto(ADMIN + '/audit');
  await s.getByText('article.workflow.publish').first().waitFor();
  check('audit log shows the publish action', true);
  await s.goto(ADMIN + '/articles');
  await s.getByText('Monsoon flooding closes three city underpasses').waitFor();
  await s.screenshot({ path: path.join(OUT, 'articles.png'), fullPage: true });
  check('article list shows the published story', true);

  // ── Deleting a draft straight from the article list ─────────
  {
    const cats = (await call('/categories', { token: edAuth.token })).json;
    const d = (await call('/articles', { method: 'POST', token: edAuth.token, body: { language: 'en', headline: 'Draft to be deleted from the list', categoryId: cats[0].id } })).json;
    // Editors have no delete right (Super Admin / Admin only): no delete buttons for them.
    const ep = await newPage(edCtx);
    await ep.goto(ADMIN + '/articles');
    await ep.getByText('Draft to be deleted from the list').waitFor();
    check('an editor (no delete right) sees no delete buttons', (await ep.locator('[data-testid^="delete-article-"]').count()) === 0);
    await ep.close();
    // The Super Admin deletes the draft from the list.
    const sp = await newPage(saCtx);
    await sp.goto(ADMIN + '/articles');
    await sp.getByText('Draft to be deleted from the list').waitFor();
    const delBtn = sp.getByTestId(`delete-article-${d.id}`);
    check('a draft has “Delete draft” in the article list', (await delBtn.innerText()) === 'Delete draft');
    sp.once('dialog', (dlg) => dlg.accept());
    await delBtn.click();
    await sp.getByText('Draft to be deleted from the list').waitFor({ state: 'detached', timeout: 15000 });
    check('the draft is deleted and leaves the list', (await call(`/articles/${d.id}`, { token: sa.token })).status === 404);
    await sp.close();
  }

  check('no client-side JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\nScreenshots: ${OUT}`);
  console.log(`${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
