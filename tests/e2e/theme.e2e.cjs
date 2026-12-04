/**
 * Light / dark theme across the website, e-paper reader, newsroom and designer.
 * Requires a FRESHLY SEEDED database with API (:4000), web (:3000) and admin (:3001).
 *   node tests/e2e/theme.e2e.cjs
 *
 * Checks: theme applied before first paint (system preference and saved choice), instant
 * switching without reload, persistence across reloads and pages, per-person choice in the
 * newsroom, toggles present everywhere, an automatic contrast audit of every visible text on
 * every page in both themes (no invisible text), no stray white panels in dark mode, no
 * hydration errors, phone/tablet/desktop layouts, and that newspaper pages and the print
 * route are pixel-identical / always light.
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
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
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

/**
 * In-page audit. Every visible element with its own text: contrast of its text colour
 * against the composited background behind it (ancestors' background colours, alpha
 * blended). Text over photos/gradients is skipped (background unknown). Also lists large
 * near-white panels (for dark mode), excluding photos, the logo plate and print artwork.
 */
function audit() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => {
    if (!c || c === 'transparent') return [0, 0, 0, 0];
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = c;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = (c) => {
    const f = c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
  };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  function background(el) {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
      if (n.tagName === 'VIDEO' || n.tagName === 'IMG') return null;
      const c = rgba(cs.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 0.99) break;
    }
    let bg = [255, 255, 255, 1];
    if (!layers.length || layers[layers.length - 1][3] < 0.99) bg = rgba(getComputedStyle(document.documentElement).backgroundColor)[3] ? rgba(getComputedStyle(document.documentElement).backgroundColor) : bg;
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    return bg;
  }
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (el.closest('[aria-hidden="true"], .sr-only, [hidden], details:not([open]) > :not(summary)')) return false;
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.35) return false;
    }
    return true;
  };
  const low = [];
  let n = 0;
  for (const el of document.body.querySelectorAll('*')) {
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'svg', 'SVG', 'OPTION'].includes(el.tagName)) continue;
    const own = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim().length > 0);
    if (!own || !visible(el)) continue;
    if (el.closest('.tt-print-scope')) continue; // print artwork: its own print colours
    const bg = background(el);
    if (!bg) continue;
    const cs = getComputedStyle(el);
    const fg = over(rgba(cs.color), bg);
    const r = ratio(fg, bg);
    n++;
    if (r < 3) low.push(`${r.toFixed(2)} "${el.textContent.trim().slice(0, 40)}" <${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 70)}">`);
  }
  const white = [];
  if (document.documentElement.getAttribute('data-theme') === 'dark') {
    for (const el of document.body.querySelectorAll('*')) {
      if (['IMG', 'VIDEO', 'CANVAS', 'IFRAME', 'svg', 'PICTURE'].includes(el.tagName)) continue;
      if (el.closest('.tt-print-scope, .tt-swatch') || el.querySelector(':scope > img.tt-logo-bare')) continue; // print artwork, colour swatches, footer logo plate
      const c = rgba(getComputedStyle(el).backgroundColor);
      const r = el.getBoundingClientRect();
      if (c[3] > 0.9 && c[0] > 235 && c[1] > 235 && c[2] > 235 && r.width * r.height > 1500 && visible(el)) white.push(`<${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 80)}"> ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  return { n, low, white };
}

const hydrationErrors = [];
function watch(page) {
  page.on('console', (m) => {
    if (m.type() === 'error' && /hydrat|#418|#423|#425/i.test(m.text())) hydrationErrors.push(`${page.url()}: ${m.text().slice(0, 160)}`);
  });
  page.on('pageerror', (e) => {
    if (/hydrat|#418|#423|#425/i.test(e.message)) hydrationErrors.push(`${page.url()}: ${e.message.slice(0, 160)}`);
  });
}
const theme = (page) => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(250);
}
async function auditBoth(page, label, url, results) {
  for (const t of ['light', 'dark']) {
    await page.evaluate((v) => localStorage.setItem('tt-theme', v), t);
    await page.goto(url);
    await settle(page);
    const a = await page.evaluate(audit);
    results.push({ label, t, ...a });
    if (t === 'dark') await page.screenshot({ path: path.join(OUT, `theme-${label.replace(/\W+/g, '-')}-dark.png`), fullPage: false });
  }
}

(async () => {
  // ── Data ──
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  let sa = r.json.accessToken;
  const s = await call('/auth/mfa/setup', { method: 'POST', token: sa });
  const saSecret = s.json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: code(saSecret) } })).json.accessToken;
  const me = (await call('/auth/me', { token: sa })).json;
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const dsU = (await call('/users', { method: 'POST', token: sa, body: { email: 'theme.designer@example.com', displayName: 'Tara Theme', roleIds: [roles.find((x) => x.key === 'NEWSPAPER_DESIGNER').id] } })).json;
  const PW = 'Night-Desk-Layout-2026';
  const dt = (await call('/auth/login', { method: 'POST', body: { email: 'theme.designer@example.com', password: dsU.temporaryPassword } })).json.accessToken;
  await call('/auth/password', { method: 'POST', token: dt, body: { currentPassword: dsU.temporaryPassword, newPassword: PW } });
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const tpl = (await call('/templates', { token: sa })).json.find((x) => x.familyKey === 'TT-CLE-001');
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'thane', name: 'Thane', type: 'CITY' } })).json;
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), templateId: tpl.id, volumeNumber: 1 } })).json;
  check('test issue created', Boolean(issue?.id), JSON.stringify(issue).slice(0, 160));
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const fd = new FormData();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="100%" height="100%" fill="#2d4a6b"/><circle cx="1100" cy="400" r="260" fill="#e7e2d6" opacity=".6"/></svg>`;
  fd.append('file', new Blob([await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer()], { type: 'image/jpeg' }), 'hall.jpg');
  fd.append('altTextEn', 'Council hall');
  fd.append('altTextHi', 'सभागार');
  fd.append('credit', 'Trieagle Times');
  const photo = (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  const P = ['The municipal corporation approved the revised budget on Friday after a long debate on road repairs, drainage and the water supply before the monsoon.', 'Officials said ward-wise plans would be published within a fortnight.'];
  const stories = [];
  for (const [i, [cat, h]] of [['national', 'Civic body approves revised budget after long debate'], ['business', 'Markets close higher as banks gain'], ['sports', 'City club wins the state football final'], ['investigation', 'Records show delays in drainage contracts']].entries()) {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: h, categoryId: cats[cat] } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A short summary for the card.', body: doc(...P), featuredMediaId: photo.id, featuredCaption: 'Representational image', isBreaking: i === 0 } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    stories.push(a);
  }
  let ha = (await call('/articles', { method: 'POST', token: sa, body: { language: 'hi', headline: 'नगर निगम ने संशोधित बजट को मंज़ूरी दी', categoryId: cats.national } })).json;
  ha = (await call(`/articles/${ha.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: ha.version, summary: 'सारांश', body: doc('नगर निगम ने शुक्रवार को बजट को मंज़ूरी दे दी।'), featuredMediaId: photo.id, featuredCaption: 'सांकेतिक तस्वीर' } })).json;
  for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${ha.id}/transitions`, { method: 'POST', token: sa, body: { action } });

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });

  // ── 1. Everyone starts in light mode, whatever the device setting (publisher's choice); no flash ──
  for (const scheme of ['dark', 'light']) {
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        window.__dcl = { theme: document.documentElement.getAttribute('data-theme'), bg: getComputedStyle(document.body).backgroundColor };
      }, { once: true });
    });
    await page.goto(WEB + '/en');
    const dcl = await page.evaluate(() => window.__dcl);
    check(`no saved choice + device ${scheme}: light theme set before the page is shown`, dcl?.theme === 'light', JSON.stringify(dcl));
    await ctx.close();
  }
  {
    const html = await (await fetch(WEB + '/en')).text();
    const head = html.slice(0, html.indexOf('</head>'));
    check('theme script is inline in <head> (runs before first paint)', head.includes("localStorage.getItem('tt-theme')"));
    const ahtml = await (await fetch(ADMIN + '/login')).text();
    check('newsroom login page also has the head script', ahtml.slice(0, ahtml.indexOf('</head>')).includes("localStorage.getItem('tt-theme')"));
  }

  // ── 2. Website: switch instantly, persist, navigate, mobile menu ──
  const ctx = await browser.newContext({ colorScheme: 'light', viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  watch(page);
  await page.goto(WEB + '/en');
  await settle(page);
  check('website header has the theme toggle', await page.getByRole('group', { name: 'Colour theme' }).first().isVisible());
  check('starts light on a light device', (await theme(page)) === 'light');
  const bgLight = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.evaluate(() => { window.__noReload = 1; });
  await page.getByRole('button', { name: 'Dark mode' }).first().click();
  await page.waitForTimeout(100);
  check('dark mode applies instantly', (await theme(page)) === 'dark');
  check('without reloading the page', (await page.evaluate(() => window.__noReload)) === 1);
  const bgDark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check('page colours change', bgLight !== bgDark, `${bgLight} → ${bgDark}`);
  check('choice saved', (await page.evaluate(() => localStorage.getItem('tt-theme'))) === 'dark');
  check('dark button shows as selected', (await page.getByRole('button', { name: 'Dark mode' }).first().getAttribute('aria-pressed')) === 'true');
  await page.reload();
  await settle(page);
  check('dark kept after refresh', (await theme(page)) === 'dark');
  await page.goto(WEB + '/en/national');
  await settle(page);
  check('dark kept when moving to another page', (await theme(page)) === 'dark');
  const logo = await page.locator('header img.tt-logo').first().evaluate((i) => ({ bg: getComputedStyle(i).backgroundColor, r: i.getBoundingClientRect().width / i.getBoundingClientRect().height, nat: i.naturalWidth / i.naturalHeight, fit: getComputedStyle(i).objectFit }));
  check('logo sits on a light plate in dark mode', logo.bg !== 'rgba(0, 0, 0, 0)', logo.bg);
  check('logo never distorted (object-fit contain keeps its proportions)', logo.fit === 'contain', JSON.stringify(logo));
  // Other tab picks the change up
  const page2 = await ctx.newPage();
  await page2.goto(WEB + '/en');
  await page.getByRole('button', { name: 'Light mode' }).first().click();
  await page2.waitForTimeout(300);
  check('another open tab follows the switch', (await theme(page2)) === 'light');
  await page2.close();

  // Contrast audit, every public page, both themes
  const results = [];
  const first = stories[0];
  const art = await (await fetch(`${API}/public/en/articles/${first.slug}`)).json().catch(() => null);
  let articleUrl = art?.path ? WEB + art.path : null;
  if (!articleUrl) {
    await page.goto(WEB + '/en/national');
    articleUrl = WEB + (await page.locator(`a[href*="${first.slug}"]`).first().getAttribute('href'));
  }
  const webPages = [
    ['home', '/en'], ['home-hi', '/hi'], ['section', '/en/national'], ['article', articleUrl.replace(WEB, '')], ['search', '/en/search?q=budget'], ['latest', '/en/latest'],
    ['videos', '/en/videos'], ['shorts', '/en/shorts'], ['photos', '/en/photos'], ['podcasts', '/en/podcasts'], ['live', '/en/live'], ['epaper', '/en/epaper'], ['epaper-hi', '/hi/epaper'],
    ['careers', '/en/careers'], ['advertise', '/en/advertise'], ['team', '/en/team'], ['not-found', '/en/this-page-does-not-exist'],
  ];
  for (const [label, url] of webPages) await auditBoth(page, `web-${label}`, WEB + url, results);

  // Phone: toggle inside the menu; tablet layout
  for (const [w, h, label] of [[390, 844, 'phone'], [820, 1180, 'tablet']]) {
    const c = await browser.newContext({ colorScheme: 'light', viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
    const p = await c.newPage();
    watch(p);
    await p.goto(WEB + '/en');
    await settle(p);
    if (label === 'phone') {
      await p.getByLabel('Menu').first().click();
      const tg = p.locator('nav').getByRole('button', { name: 'Dark mode' });
      check('phone: theme toggle in the menu', await tg.isVisible());
      check('phone: top strip stays uncluttered (toggle lives in the menu)', !(await p.locator('header > div').first().getByRole('group', { name: 'Colour theme' }).isVisible()));
      await tg.click();
      check('phone: switches to dark from the menu', (await theme(p)) === 'dark');
      await p.getByLabel('Menu').first().click();
    } else {
      await p.getByRole('button', { name: 'Dark mode' }).first().click();
      check('tablet: toggle visible and works', (await theme(p)) === 'dark');
    }
    await settle(p);
    const a = await p.evaluate(audit);
    results.push({ label: `web-home-${label}`, t: 'dark', ...a });
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${label}: no sideways overflow in dark mode`, overflow <= 1, `${overflow}px`);
    await p.screenshot({ path: path.join(OUT, `theme-${label}-dark.png`) });
    await c.close();
  }

  // ── 3. Newsroom: login, Super Admin pages, per-person choice ──
  const actx = await browser.newContext({ colorScheme: 'light', viewport: { width: 1440, height: 950 } });
  const ap = await actx.newPage();
  watch(ap);
  await ap.goto(ADMIN + '/login');
  await settle(ap);
  check('login page has the theme toggle', await ap.getByRole('group', { name: 'Colour theme' }).isVisible());
  await ap.getByRole('button', { name: 'Dark mode' }).click();
  check('login page switches to dark', (await theme(ap)) === 'dark');
  results.push({ label: 'admin-login', t: 'dark', ...(await ap.evaluate(audit)) });
  await ap.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await ap.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await ap.click('button[type=submit]');
  await ap.getByText('Two-factor verification').waitFor();
  await ap.fill('input[name=code]', code(saSecret));
  await ap.click('button[type=submit]');
  await ap.waitForURL((u) => !u.pathname.startsWith('/login'));
  await settle(ap);
  check('Super Admin console has the theme toggle', await ap.locator('header').getByRole('group', { name: 'Colour theme' }).isVisible());
  check('signed-in: stays dark', (await theme(ap)) === 'dark');
  await ap.locator('header').getByRole('button', { name: 'Dark mode' }).click();
  check('choice remembered for this person', (await ap.evaluate((id) => localStorage.getItem(`tt-theme:u:${id}`), me.id)) === 'dark');
  const tplId = tpl.id;
  const adminPages = [
    ['dashboard', '/'], ['articles', '/articles'], ['article-editor', `/articles/${stories[0].id}`], ['issues', '/issues'], ['issue', `/issues/${issue.id}`], ['issue-preview', `/issues/${issue.id}/preview`],
    ['templates', '/templates'], ['template', `/templates/${tplId}`], ['media', '/media'], ['videos', '/videos'], ['translations', '/translations'], ['languages', '/languages'], ['glossary', '/glossary'],
    ['analytics', '/analytics'], ['ad-enquiries', '/ad-enquiries'], ['users', '/users'], ['settings', '/settings'], ['approvals', '/super-admin/approvals'], ['security', '/security'],
  ];
  for (const [label, url] of adminPages) await auditBoth(ap, `admin-${label}`, ADMIN + url, results);

  // ── 4. Designer: toolbar toggle, page artwork unchanged ──
  await ap.evaluate(() => localStorage.setItem('tt-theme', 'light'));
  await ap.goto(`${ADMIN}/issues/${issue.id}/pages/1`);
  await ap.getByText('All changes saved').waitFor({ timeout: 60_000 }).catch(() => undefined);
  await settle(ap);
  await ap.waitForTimeout(800);
  check('designer toolbar has the theme toggle', await ap.getByRole('group', { name: 'Colour theme' }).first().isVisible());
  // This person's own saved choice (dark) applies on sign-in; switch to light from the toolbar.
  await ap.getByRole('group', { name: 'Colour theme' }).first().getByRole('button', { name: 'Light mode' }).click();
  await ap.waitForTimeout(400);
  // Tall enough that the whole page is inside the scrolling desk (so only the page is captured).
  await ap.setViewportSize({ width: 1440, height: 1900 });
  await ap.waitForTimeout(400);
  const canvas = ap.locator('.tt-print-scope').first();
  const shotLight = await canvas.screenshot();
  const deskLight = await ap.locator('[data-testid="ruler-top"] rect').first().evaluate((r) => getComputedStyle(r).fill);
  await ap.getByRole('group', { name: 'Colour theme' }).first().getByRole('button', { name: 'Dark mode' }).click();
  await ap.waitForTimeout(400);
  const shotDark = await canvas.screenshot();
  const deskDark = await ap.locator('[data-testid="ruler-top"] rect').first().evaluate((r) => getComputedStyle(r).fill);
  check('designer workspace turns dark', (await theme(ap)) === 'dark' && deskLight !== deskDark, `${deskLight} → ${deskDark}`);
  // Compare every pixel of the page except the outermost 1 px, where a fractional page size
  // blends the edge with the workspace behind it.
  const inner = async (buf) => {
    const m = await sharp(buf).metadata();
    return sharp(buf).extract({ left: 1, top: 1, width: m.width - 2, height: m.height - 2 }).raw().toBuffer();
  };
  const [il, id] = [await inner(shotLight), await inner(shotDark)];
  let diffPx = 0;
  for (let i = 0; i < il.length; i += 3) if (il[i] !== id[i] || il[i + 1] !== id[i + 1] || il[i + 2] !== id[i + 2]) diffPx++;
  check('newspaper page is pixel-identical in light and dark (print colours preserved)', il.length === id.length && diffPx === 0, `${diffPx} differing pixels of ${il.length / 3}`);
  const paperVar = await canvas.evaluate((el) => getComputedStyle(el).getPropertyValue('--color-paper').trim());
  check('page artwork keeps print white inside the dark workspace', ['#ffffff', '#fff'].includes(paperVar.toLowerCase()), paperVar);
  fs.writeFileSync(path.join(OUT, 'theme-canvas-light.png'), shotLight);
  fs.writeFileSync(path.join(OUT, 'theme-canvas-dark.png'), shotDark);
  await ap.screenshot({ path: path.join(OUT, 'theme-designer-dark.png') });
  results.push({ label: 'admin-designer', t: 'dark', ...(await ap.evaluate(audit)) });

  // Per-person: sign out, choose light on the login page, a designer signs in (keeps light),
  // then the Super Admin signs in again and gets dark back.
  await ap.locator('header').getByRole('button', { name: 'Sign out' }).click();
  await ap.waitForURL((u) => u.pathname.startsWith('/login'));
  await ap.getByRole('button', { name: 'Light mode' }).click();
  await ap.fill('input[name=email]', 'theme.designer@example.com');
  await ap.fill('input[name=password]', PW);
  await ap.click('button[type=submit]');
  await ap.waitForURL((u) => !u.pathname.startsWith('/login'));
  await settle(ap);
  check('Normal Admin (designer) console has the toggle and their own (light) theme', (await theme(ap)) === 'light' && (await ap.locator('header').getByRole('group', { name: 'Colour theme' }).isVisible()));
  results.push({ label: 'admin-normal-dashboard', t: 'light', ...(await ap.evaluate(audit)) });
  await ap.locator('header').getByRole('button', { name: 'Sign out' }).click();
  await ap.waitForURL((u) => u.pathname.startsWith('/login'));
  await ap.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await ap.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await ap.click('button[type=submit]');
  await ap.getByText('Two-factor verification').waitFor();
  await new Promise((res) => setTimeout(res, 31_000 - (Date.now() % 30_000))); // a fresh one-time code
  await ap.fill('input[name=code]', code(saSecret));
  await ap.click('button[type=submit]');
  await ap.waitForURL((u) => !u.pathname.startsWith('/login'));
  await settle(ap);
  check('Super Admin gets their own dark choice back', (await theme(ap)) === 'dark');

  // ── 5. Print route is always light, whatever the device or saved choice ──
  const pctx = await browser.newContext({ colorScheme: 'dark' });
  const pp = await pctx.newPage();
  await pp.addInitScript(() => localStorage.setItem('tt-theme', 'dark'));
  await pp.goto(`${ADMIN}/print/${issue.id}?token=invalid`);
  await pp.waitForTimeout(500);
  check('print route stays light even with dark saved and a dark device', (await theme(pp)) === 'light');
  check('print route has no theme toggle', (await pp.getByRole('group', { name: 'Colour theme' }).count()) === 0);
  await pctx.close();

  // ── 6. Printing a newsroom page (invoice etc.) uses light colours ──
  await ap.emulateMedia({ media: 'print' });
  const printInk = await ap.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-ink').trim());
  check('printing from dark mode uses light print colours', printInk === '#171717', printInk);
  await ap.emulateMedia({ media: 'screen' });

  // ── Results ──
  for (const res of results) {
    const ok = res.low.length === 0;
    check(`${res.label} (${res.t}): all ${res.n} texts readable`, ok, ok ? '' : res.low.slice(0, 6).join(' | '));
    if (res.t === 'dark') check(`${res.label} (dark): no bright white panels`, res.white.length === 0, res.white.slice(0, 4).join(' | '));
  }
  check('no hydration errors on any page', hydrationErrors.length === 0, hydrationErrors.slice(0, 3).join(' | '));

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
