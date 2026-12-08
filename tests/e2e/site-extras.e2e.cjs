/**
 * Website extras (2026-12-08): IPR section, incident date instead of the publishing date, "more photos"
 * strip, disclaimer after every story (editable), site icon, and advertisements — newsroom-placed
 * website ads in several places, nothing at all where there is no ad, and newspaper ad spaces.
 * Needs API (:4000), web (:3000) and admin (:3001) on a FRESHLY SEEDED database, and Chrome.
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
const W = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (t) => console.log(`\n── ${t} ──`);
async function call(p, { method = 'GET', body, token, form } = {}) {
  const r = await fetch(API + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'Police seized counterfeit electrical wires bearing a well-known brand name from two shops after a complaint by the brand owner, officials said on Friday.';
const fresh = async (url) => (await fetch(url, { cache: 'no-store' })).text();
const until = async (fn, ms = 90000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 1500)); } return null; };

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  const sa = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const up = async (w, h, color, alt) => {
    const fd = new FormData();
    fd.append('file', new Blob([await sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer()], { type: 'image/jpeg' }), `${alt}.jpg`);
    fd.append('altTextEn', alt);
    fd.append('altTextHi', alt);
    return (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  };
  const lead = await up(1600, 1000, '#2d4a6b', 'Seized goods');
  const p1 = await up(1200, 800, '#6b2d2d', 'Shop counter');
  const p2 = await up(1200, 800, '#2d6b3a', 'Shop front');
  const p3 = await up(800, 1000, '#6b5a2d', 'Inspection team');
  const banner = await up(1200, 250, '#c8102e', 'Ad banner');

  section('IPR section');
  check('IPR exists as a section', Boolean(cats.ipr));
  const home0 = await fresh(`${W}/en`);
  const navOrder = home0.slice(home0.indexOf('aria-label="Sections"'));
  check('menu: IPR right after Legal', /href="\/en\/legal"[\s\S]{0,400}href="\/en\/ipr"[\s\S]{0,200}>IPR</.test(navOrder) || (navOrder.indexOf('/en/legal') > -1 && navOrder.indexOf('/en/ipr') > navOrder.indexOf('/en/legal') && navOrder.indexOf('/en/ipr') < navOrder.indexOf('/en/investigation')));
  check('Hindi menu label आईपीआर', (await fresh(`${W}/hi`)).includes('आईपीआर'));
  check('IPR section page works', (await fetch(`${W}/en/ipr`)).status === 200);

  section('Website with no advertisements: nothing at all');
  for (const u of ['/en', '/hi', '/en/ipr']) {
    const h = await fresh(W + u);
    check(`${u}: no ad space, no “Advertisement” label`, !h.includes('data-ad-slot') && !/>\s*(Advertisement|विज्ञापन)\s*</i.test(h));
  }

  section('A story: incident date, more photos, disclaimer');
  let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: 'Counterfeit wire network busted in Yavatmal, two arrested', categoryId: cats.ipr } })).json;
  const bad = await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, incidentDate: '2099-01-01' } });
  check('an incident date in the future is refused', bad.json?.code === 'INVALID_DATE');
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'Police seized fake wires bearing a well-known brand from two shops.', body: doc(P, P, P), featuredMediaId: lead.id, incidentDate: '2026-12-05', photos: [{ mediaId: p1.id, caption: 'Inspection at the first shop' }, { mediaId: p2.id, caption: 'The second shop' }, { mediaId: p3.id, caption: null }] } })).json;
  check('incident date and three photos saved on the story', a.incidentDate === '2026-12-05' && a.photos?.length === 3 && a.photos[0].caption === 'Inspection at the first shop');
  for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
  const url = `${W}/en/ipr/${encodeURIComponent(a.slug)}`;

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  check('story shows the incident date…', (await page.locator('[data-testid="incident-date"]').innerText()).trim() === 'Incident date: 5 December 2026');
  check('…instead of the publishing date', !(await page.locator('article').innerText()).includes('Published:'));
  const strip = page.locator('[data-testid="photo-strip"]');
  check('“More photos” strip with all 3 photos after the story', (await strip.locator('figure').count()) === 3 && (await strip.innerText()).includes('More photos'));
  check('the strip scrolls sideways', await strip.locator('div.overflow-x-auto').evaluate((d) => d.scrollWidth > d.clientWidth));
  await strip.locator('figure button').first().click();
  check('a photo opens full size with its caption', await page.getByRole('dialog').isVisible() && (await page.getByRole('dialog').innerText()).includes('Inspection at the first shop'));
  await page.keyboard.press('ArrowRight');
  check('…and the reader can move to the next', (await page.getByRole('dialog').innerText()).includes('2 / 3'));
  await page.keyboard.press('Escape');
  const foot = page.locator('[data-testid="story-footer"]');
  const ft = await foot.innerText();
  check('disclaimer after the story', ft.includes('Disclaimer') && ft.includes('does not endorse'));
  check('the consumer advisory is there', ft.includes('Consumer advisory') && ft.includes('authorised dealers'));
  {
    let o = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: 'Council approves revised budget after debate', categoryId: cats.national } })).json;
    o = (await call(`/articles/${o.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: o.version, summary: 'The revised budget passed after a long debate in the council.', body: doc(P, P, P) } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${o.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    const other = await fresh(`${W}/en/national/${encodeURIComponent(o.slug)}`);
    check('…on every story, not only IPR (a National story has it too)', other.includes('Consumer advisory') && other.includes('authorised dealers') && other.includes('data-testid="story-footer"'));
  }
  check('“Stay informed. Stay alert.” and the website address', ft.includes('Stay informed. Stay alert.') && ft.includes('Website'));
  await page.screenshot({ path: path.join(OUT, 'story-extras.png'), fullPage: true });

  section('Disclaimer is editable');
  const cur = (await call('/settings/article-footer', { token: sa })).json;
  cur.en.disclaimer.text = 'Edited disclaimer text for the test.';
  await call('/settings/article-footer', { method: 'PUT', token: sa, body: cur });
  await call('/settings/site-contact', { method: 'PUT', token: sa, body: { values: { 'org.email': 'desk@example.com' } } });
  const edited = await until(async () => { const h = await fresh(url); return h.includes('Edited disclaimer text for the test.') ? h : null; });
  check('the edited text appears on every story', Boolean(edited));
  check('the general email from Contact details is shown', edited?.includes('desk@example.com'));

  section('Advertisements → Website (several places)');
  const loginPage = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  await loginPage.goto(ADMIN + '/login');
  // The Super Admin signs in with 2FA (a fresh one-time code, not the one used for enrolment).
  await loginPage.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await loginPage.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await loginPage.click('button[type=submit]');
  await loginPage.getByText('Two-factor verification').waitFor();
  await new Promise((r) => setTimeout(r, 31_000 - (Date.now() % 30_000)));
  await loginPage.fill('input[name=code]', authenticator.generate(S));
  await loginPage.click('button[type=submit]');
  await loginPage.waitForURL((u) => !u.pathname.startsWith('/login'));
  await loginPage.goto(ADMIN + '/advertisements');
  await loginPage.locator('[data-testid="ad-places"]').waitFor({ timeout: 30000 }).catch(async () => {
    await loginPage.screenshot({ path: path.join(OUT, 'ads-page-failed.png') });
    console.log('ADS PAGE:', loginPage.url(), (await loginPage.locator('body').innerText()).slice(0, 500));
  });
  check('Advertisements page lists every website place, empty ones “show nothing”', (await loginPage.locator('[data-testid="ad-places"] li').count()) === 10 && (await loginPage.locator('[data-testid="ad-places"]').innerText()).toLowerCase().includes('empty — shows nothing'));
  // Create through the API (the form uses the same call) and check the page and the website.
  const created = await call('/web-ads', { method: 'POST', token: sa, body: { title: 'Brand Wires', mediaId: banner.id, clickUrl: 'https://example.com/wires', slots: ['home-top-banner', 'article-bottom', 'category-top'], languages: ['en'] } });
  check('an ad is placed in three places at once', created.status === 201, JSON.stringify(created.json).slice(0, 120));
  await loginPage.reload();
  await loginPage.locator('[data-testid="web-ad-row"]').first().waitFor({ timeout: 30000 }).catch(() => {});
  check('…the page shows it live in those places', (await loginPage.locator('[data-testid="web-ad-row"]').innerText()).toLowerCase().includes('on the website'));
  const withAd = await until(async () => { const h = await fresh(`${W}/en`); return h.includes('data-ad-slot="home-top-banner"') ? h : null; });
  check('homepage shows it in the top banner', Boolean(withAd) && withAd.includes('Brand Wires'));
  check('story page shows it after the story', (await fresh(url)).includes('data-ad-slot="article-bottom"'));
  check('section page shows it at the top', (await fresh(`${W}/en/ipr`)).includes('data-ad-slot="category-top"'));
  check('Hindi site does not (English only)', !(await fresh(`${W}/hi`)).includes('data-ad-slot'));
  check('the ad links to the advertiser', withAd.includes('https://example.com/wires') && withAd.includes('sponsored'));
  await call(`/web-ads/${created.json.id}`, { method: 'PATCH', token: sa, body: { isActive: false } });
  const gone = await until(async () => { const h = await fresh(`${W}/en`); return !h.includes('data-ad-slot') ? h : null; });
  check('paused: the website looks exactly as before (no box, no label)', Boolean(gone) && !/>\s*Advertisement\s*</.test(gone));

  section('Advertisements → Newspaper');
  const en = (await call('/publications', { token: sa })).json.find((p) => p.slug === 'trieagle-times-en-daily');
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'pune', name: 'Pune', type: 'CITY' } })).json;
  const tpl = (await call('/templates', { token: sa })).json.find((x) => x.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-09', templateId: tpl.id, pageCount: 4 } })).json;
  await loginPage.goto(ADMIN + '/advertisements');
  await loginPage.getByRole('tab', { name: 'Newspaper' }).click();
  await loginPage.locator('[data-testid="ad-space"]').first().waitFor();
  const spaces = await loginPage.locator('[data-testid="ad-space"]').count();
  check('every ad space of the issue is listed, empty ones print the house ad', spaces > 0 && (await loginPage.locator('[data-testid="newspaper-ads"]').innerText()).toLowerCase().includes('house ad'), String(spaces));
  const zones = (await call(`/newspapers/${issue.id}/print-ads`, { token: sa })).json.zones;
  const placed = await call(`/newspapers/${issue.id}/own-ads/place`, { method: 'POST', token: sa, body: { blockId: zones[0].id, mediaId: banner.id, advertiser: 'Brand Wires' } });
  check('an ad goes into a newspaper ad space', placed.status === 201 && (await call(`/newspapers/${issue.id}/print-ads`, { token: sa })).json.zones.find((z) => z.id === zones[0].id).filled);
  await loginPage.goto(`${ADMIN}/issues/${issue.id}/pages/${zones[1]?.pageNumber ?? 1}`);
  await loginPage.getByText('All changes saved').waitFor({ timeout: 30000 });
  check('an empty newspaper ad space shows the house ad (not a blank box)', (await loginPage.locator('[data-house-ad]').count()) > 0);

  section('Site icon');
  const ico = await fetch(`${W}/favicon.ico`);
  check('/favicon.ico is served', ico.status === 200 && /icon/.test(ico.headers.get('content-type') ?? ''), `${ico.status} ${ico.headers.get('content-type')}`);
  check('homepage tells search engines the publisher and its logo', (await fresh(`${W}/en`)).includes('"@type":"NewsMediaOrganization"'));

  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(`\nScreenshots: ${OUT}\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
