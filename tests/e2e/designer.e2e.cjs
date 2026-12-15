/**
 * Phase 6 designer in the browser. Requires a FRESHLY SEEDED database with API (:4000)
 * and admin (:3001).   node tests/e2e/designer.e2e.cjs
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
async function call(p, { method = 'GET', body, token, form } = {}) {
  const h = { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) };
  const r = await fetch(API + p, { method, headers: h, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const code = (s) => authenticator.generate(s);
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

(async () => {
  // ── Data through the API ──
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  let sa = r.json.accessToken;
  const s = await call('/auth/mfa/setup', { method: 'POST', token: sa });
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: code(s.json.secret) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const dsU = (await call('/users', { method: 'POST', token: sa, body: { email: 'pages@example.com', displayName: 'Priya Pages', roleIds: [roles.find((x) => x.key === 'NEWSPAPER_DESIGNER').id] } })).json;
  const PW = 'Layout-Desk-Night-2026';
  const t = (await call('/auth/login', { method: 'POST', body: { email: 'pages@example.com', password: dsU.temporaryPassword } })).json.accessToken;
  await call('/auth/password', { method: 'POST', token: t, body: { currentPassword: dsU.temporaryPassword, newPassword: PW } });
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const hi = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'pune', name: 'Pune', type: 'CITY' } })).json;
  const edHi = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: hi.id, slug: 'pune', name: 'पुणे', type: 'CITY' } })).json;
  const tpl = (await call('/templates', { token: sa })).json.find((x) => x.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-11-28', templateId: tpl.id, volumeNumber: 1 } })).json;
  const hiIssue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: hi.id, editionId: edHi.id, issueDate: '2026-11-28', templateId: tpl.id } })).json;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const fd = new FormData();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="2000"><rect width="100%" height="100%" fill="#2d4a6b"/><circle cx="1900" cy="800" r="420" fill="#e7e2d6" opacity=".6"/><rect y="1400" width="3000" height="600" fill="#182c40"/></svg>`;
  fd.append('file', new Blob([await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer()], { type: 'image/jpeg' }), 'lead.jpg');
  fd.append('altTextEn', 'Council hall during the budget debate');
  fd.append('altTextHi', 'बजट बहस के दौरान सभागार');
  fd.append('credit', 'Trieagle Times');
  const photo = (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  const EN_P = [
    'The municipal corporation approved the revised budget on Friday after a four-hour debate in which councillors from all parties raised questions about road repairs, drainage and the water supply before the monsoon.',
    'The allocation for road repairs rises by twelve per cent, while storm-water drains receive an additional forty crore rupees, officials said after the vote.',
    'Opposition members walked out briefly over what they called a lack of detail on the timeline, but returned for the final vote, which passed by a comfortable margin.',
    'The commissioner said detailed ward-wise plans would be published within a fortnight and that residents could track the progress of each project online.',
  ];
  async function story(lang, headline, paras, summary) {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: lang, headline, categoryId: cats.national } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary, body: doc(...paras), featuredMediaId: photo.id, featuredCaption: lang === 'hi' ? 'शुक्रवार को बहस के दौरान पार्षद' : 'Councillors during the debate on Friday' } })).json;
    for (const action of ['submit', 'start_review', 'approve']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return a;
  }
  const long = await story('en', 'Civic body approves revised budget after four-hour debate', Array.from({ length: 6 }, () => EN_P).flat(), 'Road repairs and drainage get the largest increases ahead of the monsoon.');
  const HI_P = ['नगर निगम ने शुक्रवार को चार घंटे की बहस के बाद संशोधित बजट को मंज़ूरी दे दी, जिसमें सभी दलों के पार्षदों ने मानसून से पहले सड़कों की मरम्मत, नालों और जलापूर्ति पर सवाल उठाए।', 'सड़क मरम्मत के लिए आवंटन में बारह प्रतिशत की बढ़ोतरी की गई है, जबकि बरसाती नालों के लिए चालीस करोड़ रुपये अतिरिक्त दिए गए हैं।'];
  const hiStory = await story('hi', 'नगर निगम ने चार घंटे की बहस के बाद संशोधित बजट को मंज़ूरी दी', HI_P, 'मानसून से पहले सड़कों और नालों को सबसे ज़्यादा बढ़ोतरी मिली।');
  // This suite covers the manual designer (overset warnings, drag, inspector edits): pages in manual mode.
  // Automatic layout has its own suite (tests/e2e/auto-layout.e2e.cjs).
  for (const iss of [issue, hiIssue]) for (let n = 1; n <= 4; n++) await call(`/newspapers/${iss.id}/pages/${n}/auto-mode`, { method: 'PUT', token: sa, body: { on: false } });

  // ── Browser ──
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message.slice(0, 120)}`));
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', 'pages@example.com');
  await page.fill('input[name=password]', PW);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.getByRole('link', { name: 'Issues & Designer' }).click();
  await page.getByRole('cell', { name: /Pune/ }).first().waitFor();
  check('issues list shows the new issues', (await page.getByRole('link', { name: 'Open' }).count()) === 2);
  check('designers do not get a “New issue” button', (await page.getByRole('button', { name: 'New issue' }).count()) === 0);
  await page.goto(`${ADMIN}/issues/${issue.id}`);
  await page.getByText('1. Front page').waitFor();
  check('issue overview: four page thumbnails', (await page.locator('a[href*="/pages/"]').count()) === 4);
  await page.screenshot({ path: path.join(OUT, 'designer-issue.png'), fullPage: true });

  await page.goto(`${ADMIN}/issues/${issue.id}/pages/1`);
  await page.getByText('All changes saved').waitFor();
  check('designer opens page 1 with masthead logo', await page.locator('[data-block="masthead"] img[alt="Trieagle Times"]').isVisible());
  const logo = await page.locator('[data-block="masthead"] img').evaluate((i) => ({ r: i.getBoundingClientRect().width / i.getBoundingClientRect().height, n: i.naturalWidth / i.naturalHeight }));
  check('logo keeps its aspect ratio (never distorted)', Math.abs(logo.r - logo.n) < 0.02, `${logo.r.toFixed(3)} vs ${logo.n.toFixed(3)}`);

  // Place the long story into the lead slot
  await page.locator('[data-block="lead-head"]').click();
  await page.getByRole('button', { name: 'Or use a story from Articles' }).click();
  await page.getByRole('button', { name: new RegExp(long.headline) }).click();
  await page.getByText('Story placed.').waitFor();
  await page.waitForTimeout(400);
  check('headline set on the page', (await page.locator('[data-block="lead-head"]').innerText()).includes('Civic body approves'));
  const fs1 = await page.locator('[data-block="lead-head"] > div').evaluate((d) => getComputedStyle(d).fontSize);
  check('headline fitted within its style limits (28–66 pt)', parseFloat(fs1) >= 28 * 4 / 3 - 0.5 && parseFloat(fs1) <= 66 * 4 / 3 + 0.5, fs1);
  check('photo placed', await page.locator('[data-block="lead-image"] img').isVisible());
  check('body text flows into both lead frames', (await page.locator('[data-block="lead-text-1"] p').count()) > 0 && (await page.locator('[data-block="lead-text-2"] p').count()) > 0);
  check('overset text flagged on the last frame', await page.locator('[data-block="lead-text-2"]').getByTestId("overset-tag").isVisible());
  check('problem bar at the top names the overset box', (await page.getByTestId('problem-bar').innerText().catch(() => '')).includes('overset'));
  await page.getByTestId('show-problem').first().click();
  check('“Show it” selects the box with the problem', (await page.locator('aside[aria-label="Inspector"]').innerText()).includes('lead-text'));
  check('overset listed in the checks panel', await page.getByRole('button', { name: /story overset by \d+ line/ }).isVisible());
  // WYSIWYG: every rendered column stays inside its frame (nothing silently clipped or spilling).
  const spill = await page.evaluate(() =>
    [...document.querySelectorAll('[data-block^="lead-text"]')].flatMap((f) => {
      const fr = f.getBoundingClientRect();
      return [...f.querySelectorAll(':scope > div')].map((c) => c.getBoundingClientRect().bottom - fr.bottom);
    }),
  );
  check('rendered columns end inside their frames', spill.length > 0 && spill.every((d) => d <= 1), spill.map((d) => d.toFixed(1)).join(','));
  await page.screenshot({ path: path.join(OUT, 'designer-front-en.png'), fullPage: false });

  // Drag a block with grid snapping, then undo
  const before = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json.blocks.find((b) => b.name === 'index');
  const box = await page.locator('[data-block="index"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.getByText('All changes saved').waitFor();
  await page.waitForTimeout(300);
  const moved = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json.blocks.find((b) => b.name === 'index');
  check('drag moves the block and saves', moved.yMm > before.yMm + 5 && moved.xMm === before.xMm, `${before.yMm} → ${moved.yMm}`);
  const pg = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json.page;
  const rowH = (pg.heightMm - pg.grid.margins.top - pg.grid.margins.bottom - pg.grid.rowGutterMm * (pg.grid.rows - 1)) / pg.grid.rows;
  const rowLines = Array.from({ length: pg.grid.rows + 1 }, (_, i) => pg.grid.margins.top + i * (rowH + pg.grid.rowGutterMm));
  check('position snapped to a grid row line or a 0.5 mm step', rowLines.some((l) => Math.abs(l - moved.yMm) < 0.01) || Math.abs(moved.yMm * 2 - Math.round(moved.yMm * 2)) < 0.001, String(moved.yMm));
  await page.keyboard.press('ArrowDown');
  await page.getByText('All changes saved').waitFor();
  await page.waitForTimeout(300);
  const nudged = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json.blocks.find((b) => b.name === 'index');
  check('arrow key nudges 0.5 mm', Math.abs(nudged.yMm - moved.yMm - 0.5) < 0.01);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(800);
  const undone = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json.blocks.find((b) => b.name === 'index');
  check('undo restores the original position', Math.abs(undone.yMm - before.yMm) < 0.01, `${undone.yMm} vs ${before.yMm}`);
  await page.keyboard.press('Control+Shift+z');
  await page.waitForTimeout(800);
  check('redo re-applies the move', Math.abs((await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json.blocks.find((b) => b.name === 'index').yMm - moved.yMm) < 0.01);

  // Protected zone
  await page.locator('[data-block="masthead"]').click();
  check('masthead marked protected in the inspector', await page.getByText('Protected zone.').isVisible());
  check('protected geometry fields are disabled', await page.getByLabel('X', { exact: true }).isDisabled());
  const mBefore = await page.locator('[data-block="masthead"]').boundingBox();
  await page.mouse.move(mBefore.x + 50, mBefore.y + 20);
  await page.mouse.down();
  await page.mouse.move(mBefore.x + 50, mBefore.y + 80, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  check('masthead cannot be dragged', Math.abs((await page.locator('[data-block="masthead"]').boundingBox()).y - mBefore.y) < 1);

  // Inspector edit: headline text override
  await page.locator('[data-block="lead-kicker"]').click();
  await page.getByRole('textbox').first().fill('BUDGET 2026');
  await page.locator('aside').getByText('Kicker').first().click();
  await page.getByText('All changes saved').waitFor();
  await page.waitForTimeout(400);
  check('kicker text edited in the inspector', (await page.locator('[data-block="lead-kicker"]').innerText()).includes('BUDGET 2026'));

  // Hindi page
  await page.goto(`${ADMIN}/issues/${hiIssue.id}/pages/1`);
  await page.getByText('All changes saved').waitFor();
  await page.locator('[data-block="lead-head"]').click();
  await page.getByRole('button', { name: 'Or use a story from Articles' }).click();
  await page.getByRole('button', { name: new RegExp(hiStory.headline) }).click();
  await page.getByText('Story placed.').waitFor();
  await page.waitForTimeout(500);
  const hiFont = await page.locator('[data-block="lead-text-1"] p').first().evaluate((p) => getComputedStyle(p).fontFamily);
  check('Hindi body set in a Devanagari face', /Devanagari|Mukta|Hind|Tiro/.test(hiFont.split(',')[0]), hiFont);
  check('Hindi page uses lang="hi" for shaping', (await page.locator('[data-block="lead-text-1"] [lang="hi"]').count()) > 0);
  check('Hindi masthead date in Hindi', /नवंबर/.test(await page.locator('[data-block="masthead"]').innerText()));
  await page.screenshot({ path: path.join(OUT, 'designer-front-hi.png'), fullPage: false });
  await page.goto(`${ADMIN}/issues/${issue.id}/pages/4`);
  await page.getByText('All changes saved').waitFor();
  check('back page: incomplete imprint flagged before print', await page.getByRole('button', { name: /Imprint incomplete/ }).isVisible());
  await page.screenshot({ path: path.join(OUT, 'designer-back-en.png'), fullPage: false });

  check('no JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`\nScreenshots: ${OUT}\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
