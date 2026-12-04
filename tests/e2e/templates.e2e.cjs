/**
 * Phase 7: the 100-family template library end to end.
 * Requires a FRESHLY SEEDED database with API (:4000) and admin (:3001).
 *   node tests/e2e/templates.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const { authenticator } = createRequire(path.join(ROOT, 'apps/api/package.json'))('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const API = 'http://localhost:4000/api/v1';
const ADMIN = 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(API + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null), bytes: Number(r.headers.get('content-length') ?? 0) };
}

(async () => {
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  let token = r.json.accessToken;
  const s = await call('/auth/mfa/setup', { method: 'POST', token });
  const SECRET = s.json.secret;
  token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: authenticator.generate(SECRET) } })).json.accessToken;

  const list = (await call('/templates', { token })).json;
  check('100 library families + the official design seeded', list.length === 101 && list.filter((t) => t.familyKey !== 'TT-REF-001').length === 100, String(list.length));
  check('13 library categories + official represented', new Set(list.map((t) => t.category)).size === 14);
  check('every family has English and Hindi versions', list.every((t) => t.variants.length === 2));
  check('list carries compact previews, not full specs', list.every((t) => t.preview?.pages.length === 4 && !('typography' in t.preview)));
  check('filter by category', (await call('/templates?category=SPORTS', { token })).json.length === 5);
  const detail = (await call(`/templates/${list[0].id}`, { token })).json;
  check('detail returns full EN and HI specs', detail.versions.length === 2 && detail.versions.every((v) => v.spec.typography.bodyText));

  // Every family must produce real issues in both languages.
  const pubs = (await call('/publications', { token })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const hi = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  const edEn = (await call('/editions', { method: 'POST', token, body: { publicationId: en.id, slug: 'lib-test', name: 'Library Test', type: 'SPECIAL' } })).json;
  const edHi = (await call('/editions', { method: 'POST', token, body: { publicationId: hi.id, slug: 'lib-test', name: 'लाइब्रेरी परीक्षण', type: 'SPECIAL' } })).json;
  const failures = [];
  const issues = {};
  // Building 202 issues can outlast the 15-minute access token: sign in again (with 2FA) every 10 minutes.
  let tokenAt = Date.now();
  const relogin = async () => {
    const l = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json;
    token = (await call('/auth/mfa/verify', { method: 'POST', body: { challengeToken: l.challengeToken, code: authenticator.generate(SECRET) } })).json.accessToken;
    tokenAt = Date.now();
  };
  for (const t of list) {
    if (Date.now() - tokenAt > 600000) await relogin();
    for (const [pub, ed, lang] of [[en, edEn, 'en'], [hi, edHi, 'hi']]) {
      const res = await call('/newspapers', { method: 'POST', token, body: { publicationId: pub.id, editionId: ed.id, issueDate: '2026-12-01', templateId: t.id } });
      if (res.status !== 201 || res.json.pages.length !== 4) failures.push(`${t.familyKey}/${lang}: ${res.status} ${res.json?.message ?? ''}`);
      else issues[`${t.familyKey}/${lang}`] = res.json.id;
    }
  }
  check('all 200 variants build a four-page issue', failures.length === 0, failures.slice(0, 3).join(' | '));
  const sample = (await call(`/newspapers/${issues['TT-SPT-001/hi']}/pages/1`, { token })).json;
  check('built pages carry protected masthead and ad zones', sample.blocks.some((b) => b.type === 'MASTHEAD' && b.isProtected) && sample.blocks.some((b) => b.type === 'AD_ZONE' && b.isProtected));
  const back = (await call(`/newspapers/${issues['TT-MIN-003/en']}/pages/4`, { token })).json;
  check('back pages carry the protected imprint', back.blocks.some((b) => b.type === 'IMPRINT' && b.isProtected));

  // Browser: gallery, detail, and the designer for one family per category.
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message.slice(0, 120)}`));
  // Session diagnostics: every refresh response, so a logout can be explained.
  const refreshes = [];
  page.on('response', async (r) => {
    if (r.url().includes('/auth/refresh')) refreshes.push(`${new Date().toISOString().slice(11, 19)} ${r.status()} ${(await r.text().catch(() => '')).slice(0, 80)}`);
  });
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await new Promise((res) => setTimeout(res, 30000 - (Date.now() % 30000) + 500));
  await page.fill('input[name=code]', authenticator.generate(SECRET));
  await page.click('button[type=submit]');
  await page.getByText('Published articles').waitFor();
  await page.goto(ADMIN + '/templates');
  await page.getByText('TT-CLE-001').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('main li').length >= 101);
  check('gallery shows 100 families + the official design', (await page.locator('main li').count()) === 101);
  await page.getByLabel('Category').selectOption('WEEKEND_SPECIAL');
  await page.waitForFunction(() => document.querySelectorAll('main li').length === 5);
  check('category filter', (await page.locator('main li').count()) === 5);
  await page.getByRole('button', { name: 'हिन्दी' }).click();
  await page.getByRole('button', { name: 'Page 4' }).click();
  await page.waitForTimeout(500);
  check('Hindi back-page previews', (await page.locator('main li svg').count()) === 5);
  await page.screenshot({ path: path.join(OUT, 'templates-gallery.png'), fullPage: true });
  await page.locator('main li a').first().click();
  await page.getByText('Typography (English)').waitFor();
  check('detail shows 4 page wireframes and a palette', (await page.locator('figure svg').count()) === 4 && (await page.getByRole('heading', { name: 'Palette' }).isVisible()));
  await page.getByRole('button', { name: /हिन्दी/ }).click();
  await page.getByText('Typography (Hindi)').waitFor();
  const hiFont = await page.locator('section [lang="hi"] p').nth(1).evaluate((p) => getComputedStyle(p).fontFamily);
  check('Hindi specimen in a Devanagari face', /Devanagari|Mukta|Hind|Tiro/.test(hiFont.split(',')[0]), hiFont);
  await page.screenshot({ path: path.join(OUT, 'template-detail.png'), fullPage: true });

  const perCat = [...new Map(list.map((t) => [t.category, t])).values()];
  const fallbacks = [];
  for (const t of perCat) {
    for (const lang of ['en', 'hi']) {
      await page.goto(`${ADMIN}/issues/${issues[`${t.familyKey}/${lang}`]}/pages/1`);
      await page.getByText(/All changes saved|Read-only/).waitFor({ timeout: 30000 }).catch(async (e) => {
        await page.screenshot({ path: path.join(OUT, `designer-hang-${t.familyKey}-${lang}.png`) });
        console.log(`DEBUG ${t.familyKey}/${lang}:`, (await page.locator('body').innerText()).slice(0, 600));
        console.log('DEBUG refreshes:', refreshes.slice(-6).join(' | '), '· now', new Date().toISOString().slice(11, 19));
        throw e;
      });
      await page.waitForTimeout(300);
      // Fonts actually loaded by the browser for this page (not just declared).
      const loaded = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')); });
      const spec = (await call(`/templates/${t.id}`, { token })).json.versions.find((v) => v.language === lang).spec;
      const used = [...new Set(Object.values(spec.typography).map((st) => st.fontFamily))];
      const pageFonts = await page.evaluate(() => [...document.querySelectorAll('[data-block] p, [data-block] div')].map((e) => getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim()));
      for (const f of used) if (pageFonts.some((pf) => pf === f || pf === `${f} Variable`) && !loaded.some((l) => l === f || l === `${f} Variable`)) fallbacks.push(`${t.familyKey}/${lang}: ${f}`);
      for (const f of used) if (!(await page.evaluate((fam) => [...document.fonts].some((x) => x.family.replace(/["']/g, '') === fam || x.family.replace(/["']/g, '') === `${fam} Variable`), f))) fallbacks.push(`${t.familyKey}/${lang}: ${f} not installed`);
      if (lang === 'en' && ['TT-WKD-001', 'TT-BLD-001', 'TT-PRE-001', 'TT-HTR-001'].includes(t.familyKey)) await page.screenshot({ path: path.join(OUT, `designer-${t.familyKey}-${lang}.png`) });
    }
  }
  check('designer opens a family from every category in both languages', true, `${perCat.length * 2} pages`);
  check('every template typeface is installed, and the ones on the page actually loaded', fallbacks.length === 0, fallbacks.join(', '));
  check('no JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`\nScreenshots: ${OUT}\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
