/**
 * Free public e-paper (Phase 11): an issue reaches readers ONLY after the Super Admin
 * approves and publishes it. Page images and the reader PDF are rendered from the same
 * engine as print; withdrawal hides everything again, including direct URLs.
 * Needs API (:4000), web (:3000) and admin (:3001) on a FRESHLY SEEDED database, and Chrome.
 *   node tests/integration/epaper.e2e.cjs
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
const { inspectPdf } = require(path.join(ROOT, 'packages/pdf-engine/dist/index.js'));
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const SITE = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
// Dates relative to today (India time), so the test never depends on the day it runs.
const istDay = (offset) => new Date(Date.now() + 5.5 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const ISSUE_DATE = istDay(3); // never "today", so the archive says "Latest edition"
const DAY_BEFORE = istDay(2);
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, form, raw } = {}) {
  const r = await fetch((raw ? '' : B) + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, headers: r.headers, json: ct.includes('json') ? await r.json().catch(() => null) : null, buf: ct.includes('json') ? null : Buffer.from(await r.arrayBuffer()) };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'The corporation approved the plan on Friday after a debate in which councillors raised questions about roads, drains and the cost of repairs before the monsoon.';

(async () => {
  section('Setup');
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } });
  let sa = r.json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: await code(S) } })).json.accessToken;
  // An operations admin (can read the e-paper archive, cannot publish or withdraw it).
  const made = (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'ops@example.com', displayName: 'Omkar Operations', permissions: ['issues.read', 'issues.create', 'issues.update', 'issues.submit', 'designer.use', 'templates.read', 'editions.read', 'epaper.read', 'articles.read'] } })).json;
  r = await call('/auth/login', { method: 'POST', body: { email: 'ops@example.com', password: made.temporaryPassword, panel: 'admin' } });
  let na = r.json.accessToken;
  await call('/auth/password', { method: 'POST', token: na, body: { currentPassword: made.temporaryPassword, newPassword: 'Operations-Admin-2026!' } });
  na = (await call('/auth/login', { method: 'POST', body: { email: 'ops@example.com', password: 'Operations-Admin-2026!', panel: 'admin' } })).json.accessToken;
  const NS = (await call('/auth/mfa/setup', { method: 'POST', token: na })).json.secret;
  na = (await call('/auth/mfa/enable', { method: 'POST', token: na, body: { code: await code(NS) } })).json.accessToken;
  check('operations admin signed in', Boolean(na));

  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const en = (await call('/publications', { token: sa })).json.find((p) => p.slug === 'trieagle-times-en-daily');
  await call(`/settings/publications/${en.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} for {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
  await call(`/settings/publications/${en.id}/verify-registration`, { method: 'POST', token: sa, body: { evidence: 'Checked against the registration certificate (test)' } });
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'thane', name: 'Thane', type: 'CITY' } })).json;

  section('Empty state');
  let list = (await call('/public/epaper/en')).json;
  check('no e-paper before anything is published', list.total === 0 && list.latest.length === 0);
  let html = await (await fetch(`${SITE}/en/epaper`)).text();
  check('public page explains that the first issue will appear after approval', html.includes('No e-paper has been published yet'));

  const fd = new FormData();
  fd.append('file', new Blob([await sharp({ create: { width: 2600, height: 1700, channels: 3, background: '#2d4a6b' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'p.jpg');
  fd.append('altTextEn', 'Council hall');
  fd.append('altTextHi', 'सभागार');
  const photo = (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  const cats = (await call('/categories', { token: sa })).json;
  for (const c of cats.slice(0, 10)) {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: `${c.name.en} briefing`, categoryId: c.id } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body: doc(P, P), featuredMediaId: photo.id } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
  }
  const tpl = (await call('/templates', { token: na })).json.find((t) => t.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: na, body: { publicationId: en.id, editionId: ed.id, issueDate: ISSUE_DATE, templateId: tpl.id } })).json;
  await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: na });
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'submit' } });
  check('admin submits the issue', r.json?.status === 'PENDING_APPROVAL', JSON.stringify(r.json).slice(0, 300));

  section('Nothing public before approval');
  list = (await call('/public/epaper/en')).json;
  check('a submitted issue is not in the public e-paper', list.total === 0);
  check('admin cannot publish to the e-paper', (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'approve_publish' } })).status === 403);

  section('Approve & publish releases the e-paper');
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('Super Admin approves and publishes', r.json?.status === 'PUBLISHED' && Boolean(r.json.epaperArchiveId), JSON.stringify(r.json).slice(0, 300));
  const AID = r.json.epaperArchiveId;
  list = (await call('/public/epaper/en')).json;
  check('the issue is listed in the public e-paper', list.total === 1 && list.items[0].id === AID && list.items[0].pageCount === 4 && list.items[0].edition.name === 'Thane');
  check('it is "today\'s paper" for its edition', list.latest.some((x) => x.id === AID));
  check('the edition appears in the edition filter', list.editions.some((e) => e.slug === 'thane'));
  check('filter by date finds it', (await call(`/public/epaper/en?date=${ISSUE_DATE}`)).json.total === 1 && (await call(`/public/epaper/en?date=${DAY_BEFORE}`)).json.total === 0);
  check('filter by edition finds it', (await call('/public/epaper/en?edition=thane')).json.total === 1 && (await call('/public/epaper/en?edition=pune')).json.total === 0);
  check('the Hindi e-paper is separate', (await call('/public/epaper/hi')).json.total === 0);
  const iss = (await call(`/public/epaper-issue/${AID}`)).json;
  check('issue detail lists four pages in order', iss.pages.map((p) => p.pageNumber).join() === '1,2,3,4');
  const full = await call(iss.pages[0].image.replace('/api/v1', ''));
  const meta = await sharp(full.buf).metadata();
  check('page image served (WebP, 1800 px wide, newspaper proportions)', full.status === 200 && meta.format === 'webp' && meta.width === 1800 && meta.height / meta.width > 1.3 && meta.height / meta.width < 1.9, `${meta.format} ${meta.width}×${meta.height}`);
  fs.writeFileSync(path.join(OUT, 'epaper-page-1.webp'), full.buf);
  const thumb = await sharp((await call(iss.pages[3].thumb.replace('/api/v1', ''))).buf).metadata();
  check('thumbnail served (360 px)', thumb.width === 360);
  const st = await sharp(full.buf).greyscale().stats();
  check('page image is the rendered page (not blank)', st.channels[0].stdev > 25 && st.channels[0].min < 40, `stdev ${st.channels[0].stdev.toFixed(1)}, min ${st.channels[0].min}`);
  const pdf = await call(iss.pdf.replace('/api/v1', ''));
  const facts = await inspectPdf(pdf.buf);
  check('free reader PDF downloads (4 pages, fonts embedded)', pdf.status === 200 && facts.pages === 4 && facts.allFontsEmbedded && new RegExp(`attachment; filename="trieagle-times-thane-${ISSUE_DATE}(_to_\\d{4}-\\d{2}-\\d{2})?\\.pdf"`).test(pdf.headers.get('content-disposition') ?? ''));
  const arch = (await call('/epaper-archives', { token: sa })).json.items.find((a) => a.id === AID);
  check('views and downloads are counted', arch.downloadCount === 1 && arch.viewCount >= 1, `${arch.viewCount}/${arch.downloadCount}`);
  check('operations admin can see the archive list', (await call('/epaper-archives', { token: na })).status === 200);

  section('PDF policy and withdrawal (Super Admin only)');
  check('admin cannot change the PDF policy', (await call('/epaper-policy', { method: 'POST', token: na, body: { allowPdfDownload: false } })).status === 403);
  await call('/epaper-policy', { method: 'POST', token: sa, body: { allowPdfDownload: false } });
  check('PDF download can be turned off (page images remain)', (await call(`/public/epaper-issue/${AID}`)).json.pdf === null && (await call(`/public/epaper-pdf/${AID}`)).status === 404 && (await call(`/public/epaper-page/${AID}/1/full`)).status === 200);
  await call('/epaper-policy', { method: 'POST', token: sa, body: { allowPdfDownload: true } });
  check('admin cannot withdraw an e-paper', (await call(`/epaper-archives/${AID}/visibility`, { method: 'POST', token: na, body: { visible: false, reason: 'x' } })).status === 403);
  check('withdrawal needs a reason', (await call(`/epaper-archives/${AID}/visibility`, { method: 'POST', token: sa, body: { visible: false } })).json.code === 'COMMENT_REQUIRED');
  await call(`/epaper-archives/${AID}/visibility`, { method: 'POST', token: sa, body: { visible: false, reason: 'Legal review of page 3 (test)' } });
  const hidden = await Promise.all([`/public/epaper-issue/${AID}`, `/public/epaper-page/${AID}/1/full`, `/public/epaper-page/${AID}/2/thumb`, `/public/epaper-pdf/${AID}`].map((u) => call(u)));
  check('withdrawn e-paper is gone everywhere, direct URLs included', hidden.every((x) => x.status === 404) && (await call('/public/epaper/en')).json.total === 0);
  check('withdrawn reader page is a 404 on the website', (await fetch(`${SITE}/en/epaper/${AID}`)).status === 404);
  await call(`/epaper-archives/${AID}/visibility`, { method: 'POST', token: sa, body: { visible: true } });
  check('restored', (await call(`/public/epaper-issue/${AID}`)).status === 200);
  const audit = JSON.stringify((await call('/audit?pageSize=100', { token: sa })).json);
  check('audit trail: release, policy, withdraw, restore', ['epaper.publish', 'epaper.policy', 'epaper.withdraw', 'epaper.restore'].every((a) => audit.includes(a)));
  check('unknown or malformed ids are 404', (await call('/public/epaper-issue/00000000-0000-4000-8000-000000000000')).status === 404 && (await call('/public/epaper-issue/nope')).status === 400 && (await call(`/public/epaper-page/${AID}/1/huge`)).status === 404);

  section('Reader in the browser');
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${SITE}/en/epaper`);
  // The test issue is dated 5 December, not today: it is the latest edition, not "today's paper".
  check('archive page shows the latest edition (not called today\'s paper on another date)', (await page.getByRole('heading', { name: 'Latest edition' }).isVisible()) && (await page.getByRole('heading', { name: "Today's paper" }).count()) === 0);
  await page.screenshot({ path: path.join(OUT, 'epaper-archive.png'), fullPage: true });
  await page.locator(`a[href="/en/epaper/${AID}"]`).first().click();
  await page.getByTestId('epaper-reader').waitFor();
  const img = page.getByTestId('epaper-page-image');
  await img.evaluate((el) => el.complete || new Promise((res) => el.addEventListener('load', res)));
  check('reader opens on page 1 with the page image loaded', (await img.getAttribute('src')).endsWith('/1/full') && (await img.evaluate((el) => el.naturalWidth)) === 1800);
  check('four thumbnails', (await page.getByRole('navigation', { name: 'Pages' }).getByRole('button').count()) === 4);
  await page.getByRole('button', { name: 'Next page' }).click();
  check('next page', (await img.getAttribute('src')).endsWith('/2/full') && page.url().endsWith('#page=2'));
  await page.keyboard.press('ArrowRight');
  check('keyboard navigation', (await img.getAttribute('src')).endsWith('/3/full'));
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: 'Page 4' }).click();
  check('thumbnail navigation', (await img.getAttribute('src')).endsWith('/4/full'));
  check('last page disables Next', await page.getByRole('button', { name: 'Next page' }).isDisabled());
  const w0 = (await img.boundingBox()).width;
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const w2 = (await img.boundingBox()).width;
  check('zoom enlarges the page', (await page.getByTestId('epaper-zoom').textContent()) === '200%' && w2 > w0 * 1.5, `${w0}→${w2}`);
  check('download link present', (await page.getByTestId('epaper-pdf').getAttribute('href')) === `/api/v1/public/epaper-pdf/${AID}`);
  await page.screenshot({ path: path.join(OUT, 'epaper-reader-zoom.png') });
  await page.goto(`${SITE}/en/epaper/${AID}#page=3`);
  await page.getByTestId('epaper-reader').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid=epaper-page-image]')?.getAttribute('src')?.endsWith('/3/full'));
  check('deep link to a page', true);
  await page.getByRole('button', { name: 'Full screen' }).click();
  await page.waitForTimeout(400);
  check('full screen', await page.evaluate(() => Boolean(document.fullscreenElement)));
  await page.keyboard.press('Escape');
  check('no script errors in the reader', errors.length === 0, errors.join(' | '));

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await phone.goto(`${SITE}/en/epaper/${AID}`);
  await phone.getByTestId('epaper-reader').waitFor();
  const pimg = phone.getByTestId('epaper-page-image');
  await pimg.evaluate((el) => el.complete || new Promise((res) => el.addEventListener('load', res)));
  const pb = await pimg.boundingBox();
  check('phone: page fits the screen width', pb.width <= 390 && pb.width > 330, String(pb.width));
  check('phone: no horizontal page scroll', await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await phone.screenshot({ path: path.join(OUT, 'epaper-reader-phone.png') });

  section('Admin e-paper archive');
  const ap = await ctx.newPage();
  await ap.goto(`${ADMIN}/super-admin/login`);
  await ap.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await ap.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await ap.click('button[type=submit]');
  await ap.locator('input[name=code]').waitFor();
  await ap.fill('input[name=code]', await code(S));
  await ap.click('button[type=submit]');
  await ap.waitForURL(/super-admin\/dashboard|\/$/);
  await ap.goto(`${ADMIN}/epaper`);
  await ap.getByRole('heading', { name: 'E-paper Archive' }).waitFor();
  await ap.getByRole('cell', { name: /Thane/ }).first().waitFor();
  check('admin archive lists the live e-paper', await ap.getByText('Live', { exact: true }).first().isVisible() && (await ap.getByRole('button', { name: 'Withdraw' }).count()) === 1);
  await ap.screenshot({ path: path.join(OUT, 'admin-epaper.png'), fullPage: true });
  await browser.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
