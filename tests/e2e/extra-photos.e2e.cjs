/**
 * An article's extra photos on the newspaper page: Auto fit puts them in the room a short story
 * leaves, whole (never cropped or stretched) with captions; "Add extra photos" makes room;
 * "Remove extra photos", undo and removing the story take them away again.
 * Needs API (:4000) and admin (:3001) on a FRESHLY SEEDED database, and Chrome.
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
const para = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const P = 'The municipal corporation approved the revised budget on Friday after a four-hour debate in which councillors raised questions about road repairs, drainage and the water supply before the monsoon.';

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  const sa = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const u = (await call('/users', { method: 'POST', token: sa, body: { email: 'photos@example.com', displayName: 'Pia Photos', roleIds: [roles.find((x) => x.key === 'NEWSPAPER_DESIGNER').id] } })).json;
  const PW = 'Extra-Photos-Desk-2026';
  const t0 = (await call('/auth/login', { method: 'POST', body: { email: 'photos@example.com', password: u.temporaryPassword } })).json.accessToken;
  await call('/auth/password', { method: 'POST', token: t0, body: { currentPassword: u.temporaryPassword, newPassword: PW } });
  const ds = (await call('/auth/login', { method: 'POST', body: { email: 'photos@example.com', password: PW } })).json.accessToken;
  const en = (await call('/publications', { token: sa })).json.find((p) => p.slug === 'trieagle-times-en-daily');
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'thane', name: 'Thane', type: 'CITY' } })).json;
  const tpl = (await call('/templates', { token: sa })).json.find((x) => x.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-08', templateId: tpl.id, pageCount: 4 } })).json;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const up = async (w, h, color, alt) => {
    const fd = new FormData();
    fd.append('file', new Blob([await sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer()], { type: 'image/jpeg' }), `${alt}.jpg`);
    fd.append('altTextEn', alt);
    fd.append('credit', 'Trieagle Times');
    return (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  };
  const lead = await up(3000, 2000, '#2d4a6b', 'Council hall');
  const x1 = await up(1600, 1200, '#6b2d2d', 'Ward office queue');
  const x2 = await up(1200, 1600, '#2d6b3a', 'Drain work in progress');
  const story = async (headline, paras) => {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline, categoryId: cats.national } })).json;
    const body = { type: 'doc', content: [...paras.map(para), { type: 'image', attrs: { mediaId: x1.id, caption: 'Residents queue at the ward office', credit: null } }, para(P), { type: 'image', attrs: { mediaId: x2.id, caption: 'Drain work near the station', credit: null } }] };
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'Approved after a long debate.', body, featuredMediaId: lead.id, featuredCaption: 'Councillors during the debate' } })).json;
    for (const action of ['submit', 'start_review', 'approve']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return a;
  };
  const short = await story('Short story with three photos', [P]);
  const medium = await story('Medium story with two extra photos', Array.from({ length: 6 }, () => P));

  const pageOf = async (n) => (await call(`/newspapers/${issue.id}/pages/${n}`, { token: ds })).json;
  const extrasOn = (pg, group) => pg.blocks.filter((b) => b.content?.slot?.group === group && b.content?.props?.extraPhoto);
  const place = async (n, group, a) => call(`/newspapers/${issue.id}/pages/${n}/place`, { method: 'POST', token: ds, body: { group, articleId: a.id, expectedRevision: (await pageOf(n)).page.revision } });

  // Manual mode so the browser step below is what places the photos.
  await call(`/newspapers/${issue.id}/pages/3/auto-mode`, { method: 'PUT', token: ds, body: { on: false } });
  await place(3, 'inv', short);
  let pg = await pageOf(3);
  const head = pg.blocks.find((b) => b.type === 'TEXT_FLOW' && b.content.slot?.group === 'inv' && !pg.blocks.some((o) => o.nextBlockId === b.id));
  check('placing a story remembers its extra photos (not the main photo)', JSON.stringify(head.content.props.extraPhotos.map((x) => x.mediaId)) === JSON.stringify([x1.id, x2.id]));

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1700, height: 1050 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', 'photos@example.com');
  await page.fill('input[name=password]', PW);
  await page.click('button[type=submit]');
  await page.waitForURL((x) => !x.pathname.startsWith('/login'));
  const settle = async () => {
    await page.waitForFunction(() => (document.querySelector('[role=status]')?.textContent ?? '').includes('All changes saved'), null, { timeout: 120000 });
    await page.waitForTimeout(500);
  };
  const errs = async () => page.locator('aside[aria-label="Inspector"] li button.text-danger').allInnerTexts();
  await page.goto(`${ADMIN}/issues/${issue.id}/pages/3`);
  await page.getByText('All changes saved').waitFor({ timeout: 30000 });
  const headName = pg.blocks.find((b) => b.type === 'HEADLINE' && b.content.slot?.group === 'inv').name;
  await page.locator(`[data-block="${headName}"]`).click();
  check('the inspector shows the extra photos', (await page.locator('[data-testid="extra-photos"]').innerText()).includes('2 more photos in the article'));
  await page.getByRole('button', { name: 'Auto fit article', exact: true }).click();
  await page.getByText(/more photos? from the article placed/).waitFor({ timeout: 60000 });
  await settle();
  pg = await pageOf(3);
  let extras = extrasOn(pg, 'inv');
  const imgs = extras.filter((b) => b.type === 'IMAGE');
  check('a short story: Auto fit places its extra photos in the room it leaves', imgs.length >= 1, String(imgs.length));
  const ratio = (b) => b.widthMm / b.heightMm;
  check('each extra photo keeps its proportions (shown whole: not cropped or stretched)', imgs.every((b) => { const m = [x1, x2].find((x) => x.id === b.media.id); return Math.abs(ratio(b) - m.widthPx / m.heightPx) < 0.03 && b.content.props.imageFit === 'fit'; }), imgs.map((b) => ratio(b).toFixed(2)).join(','));
  check('each has its caption from the article', extras.filter((b) => b.type === 'CAPTION').some((b) => /Residents queue at the ward office/.test(b.content.text)));
  const frames = pg.blocks.filter((b) => b.type === 'TEXT_FLOW' && b.content.slot?.group === 'inv' && !b.isHidden);
  check('the text stops above the photos (nothing overlaps)', frames.every((f) => imgs.every((im) => f.yMm + f.heightMm <= im.yMm + 0.01 || f.xMm + f.widthMm <= im.xMm || im.xMm + im.widthMm <= f.xMm)));
  const e1 = await errs();
  check('no overset or overlap errors', !e1.some((e) => /overset|overlap/.test(e)), e1.join(' | '));
  check('the space is no longer reported as empty', !(await page.locator('aside[aria-label="Inspector"] li button').allInnerTexts()).some((x) => /inv.*short for its space/.test(x)));
  check('photos are drawn whole (object-fit: contain)', (await page.locator(`[data-block="${imgs[0].name}"] img`).evaluate((i) => getComputedStyle(i).objectFit)) === 'contain');
  await page.screenshot({ path: path.join(OUT, 'extra-photos-short.png') });

  await page.locator(`[data-block="${headName}"]`).click();
  await page.getByRole('button', { name: 'Remove extra photos' }).click();
  await page.getByText(/Story fitted|already fits/).waitFor();
  await settle();
  check('“Remove extra photos” takes them off', extrasOn(await pageOf(3), 'inv').length === 0);
  await page.locator(`[data-block="${headName}"]`).click();
  await page.getByRole('button', { name: 'Add extra photos' }).click();
  await page.getByText(/more photos? from the article placed|Not enough room/).waitFor({ timeout: 60000 });
  await settle();
  const again = extrasOn(await pageOf(3), 'inv').length;
  check('“Add extra photos” puts them back', again > 0, String(again));
  await page.mouse.click(5, 300);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await settle();
  check('undo removes the extra photos it placed', extrasOn(await pageOf(3), 'inv').length === 0);

  // A longer story: "Add extra photos" makes room without pushing text out.
  await place(3, 'com-a', medium);
  await page.reload();
  await page.getByText('All changes saved').waitFor({ timeout: 30000 });
  pg = await pageOf(3);
  const comHead = pg.blocks.find((b) => b.type === 'HEADLINE' && b.content.slot?.group === 'com-a').name;
  await page.locator(`[data-block="${comHead}"]`).click();
  await page.getByRole('button', { name: 'Add extra photos' }).click();
  await page.getByText(/more photos? from the article placed|Not enough room/).waitFor({ timeout: 60000 });
  await settle();
  const com = extrasOn(await pageOf(3), 'com-a').filter((b) => b.type === 'IMAGE');
  const e2 = await errs();
  check('a longer story: extra photos only where they do not push text out', !e2.some((e) => /overset|overlap/.test(e)), `${com.length} placed · ${e2.join(' | ')}`);

  // Removing the story removes its extra photos.
  await place(3, 'inv', short);
  await page.reload();
  await page.getByText('All changes saved').waitFor({ timeout: 30000 });
  await page.locator(`[data-block="${headName}"]`).click();
  await page.getByRole('button', { name: 'Auto fit article', exact: true }).click();
  await page.getByText(/Story fitted|already fits/).waitFor();
  await settle();
  const before = extrasOn(await pageOf(3), 'inv').length;
  const un = await call(`/newspapers/${issue.id}/pages/3/unplace`, { method: 'POST', token: ds, body: { group: 'inv', expectedRevision: (await pageOf(3)).page.revision } });
  check('removing the story removes its extra photos', before > 0 && un.status === 201 && extrasOn(await pageOf(3), 'inv').length === 0, `${before} → ${extrasOn(await pageOf(3), 'inv').length}`);

  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
