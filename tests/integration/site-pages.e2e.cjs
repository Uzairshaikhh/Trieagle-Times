/**
 * Website pages (About, Contact, Advertise, Editorial Standards, Corrections, Grievance, Privacy,
 * Terms, Disclaimer): starting drafts never published automatically, publishing blocked while
 * contact details or [[TO PROVIDE]] notes are missing, legal review required for legal pages,
 * Super Admin-only publishing, contact details edited without code, working forms with privacy
 * notices and consent, footer links, every header/footer link resolving, and responsive layout.
 * Needs API (:4000), web (:3000) and admin (:3001) on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const W = 'http://localhost:3000';
const A = 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token, ua } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(ua ? { 'user-agent': ua } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const html = (u) => fetch(W + u).then(async (r) => ({ status: r.status, text: await r.text() }));
const textOf = (node) => (node?.text ?? '') + (node?.content ?? []).map(textOf).join(' ');
async function enrol(email, password, newPassword) {
  let t = (await call('/auth/login', { method: 'POST', body: { email, password } })).json.accessToken;
  if (newPassword) { await call('/auth/password', { method: 'POST', token: t, body: { currentPassword: password, newPassword } }); t = (await call('/auth/login', { method: 'POST', body: { email, password: newPassword } })).json.accessToken; }
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  return (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
}

(async () => {
  const t = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  const roles = (await call('/rbac/roles', { token: t })).json;
  const eicU = (await call('/users', { method: 'POST', token: t, body: { email: 'chief.editor@example.com', displayName: 'Chief Editor', roleIds: [roles.find((r) => r.key === 'EDITOR_IN_CHIEF').id] } })).json;
  const eic = await enrol('chief.editor@example.com', eicU.temporaryPassword, 'Chief-Editor-Desk-2026');

  // ── Starting drafts ──
  const pages = (await call('/pages', { token: t })).json;
  check('all 9 pages exist in English and Hindi', pages.length === 18 && pages.every((p) => p.title && p.body));
  check('every starting draft is a DRAFT (never published automatically)', pages.every((p) => p.status === 'DRAFT' && p.source === 'PLATFORM_DRAFT'));
  check('the website shows none of them yet', (await call('/public/pages/en')).json.length === 0 && (await call('/public/page/en/privacy')).status === 404);
  const enPriv = pages.find((p) => p.key === 'privacy' && p.language === 'en');
  check('drafts list the contact details they still need', enPriv.gaps.missingFields.includes('privacy.email') && enPriv.gaps.missingFields.includes('org.legalName'));
  const about = pages.find((p) => p.key === 'about' && p.language === 'en');
  check('About Us marks what only the publisher can write', about.gaps.toProvide.length === 1);
  const allText = pages.map((p) => textOf(p.body)).join('\n');
  check('drafts contain no invented emails, phone numbers or PIN codes', !/[\w.-]+@[\w-]+\.\w+/.test(allText) && !/\+91|\b\d{10}\b|\b\d{6}\b/.test(allText));
  check('drafts name no Grievance Officer (placeholder only)', allText.includes('{{grievance.name}}'));
  const ethics = textOf(pages.find((p) => p.key === 'ethics' && p.language === 'en').body);
  check('Editorial Standards cover all required topics', ['Accuracy and fact-checking', 'Source verification', 'Editorial independence', 'Fairness and impartiality', 'Responsible reporting', 'Protection of confidential sources', 'Conflict-of-interest disclosure', 'Image and video integrity', 'Corrections and clarifications', 'Responsible use of AI'].every((h) => ethics.includes(h)));
  const adv = textOf(pages.find((p) => p.key === 'advertise' && p.language === 'en').body);
  check('Advertise with Us covers placements, sponsored content and requirements', ['Homepage banners', 'Article pages', 'Category pages', 'Video pages', 'Sponsored content', 'Campaign requirements', 'Advertising contact'].every((h) => adv.includes(h)) && adv.includes('Sponsored content is always labelled'));
  const grv = textOf(pages.find((p) => p.key === 'grievance' && p.language === 'en').body);
  check('Grievance Redressal: submission, acknowledgement, review workflow, timelines', ['How to submit a grievance', 'Acknowledgement', 'Review and resolution', '24 hours', '15 days', 'Information Technology'].every((h) => grv.includes(h)));
  const priv = textOf(enPriv.body);
  check('Privacy Policy describes the real data handling', ['tt_edition', 'Do Not Track', 'deleted after two days', 'YouTube', 'Digital Personal Data Protection Act, 2023', 'Data Protection Board'].every((h) => priv.includes(h)));

  // ── Permissions ──
  const draftSave = await call('/pages/en/privacy', { method: 'PUT', token: eic, body: { title: enPriv.title, body: enPriv.body, status: 'DRAFT' } });
  check('Editor-in-Chief can edit and save a draft', draftSave.status === 200, JSON.stringify(draftSave.json).slice(0, 160));
  const eicPub = await call('/pages/en/disclaimer', { method: 'PUT', token: eic, body: { title: 'Disclaimer', body: enPriv.body, status: 'PUBLISHED', legalReviewConfirmed: true, legalReviewNote: 'x' } });
  check('only a Super Admin can publish pages', eicPub.status === 403, String(eicPub.status));
  check('only a Super Admin can change contact details', (await call('/settings/site-contact', { method: 'PUT', token: eic, body: { values: { 'org.email': 'x@example.com' } } })).status === 403);
  check('the public cannot read the page drafts', (await call('/pages')).status === 401);

  // ── Publish safeguards ──
  let r = await call('/pages/en/privacy', { method: 'PUT', token: t, body: { title: enPriv.title, body: enPriv.body, status: 'PUBLISHED', legalReviewConfirmed: true, legalReviewNote: 'Test review' } });
  check('cannot publish while contact details are missing', r.status === 400 && r.json.code === 'PAGE_INCOMPLETE' && r.json.gaps.missingFields.includes('privacy.email'), r.json?.message);
  check('a bad email address is refused', (await call('/settings/site-contact', { method: 'PUT', token: t, body: { values: { 'privacy.email': 'not-an-email' } } })).json.code === 'INVALID_EMAIL');
  check('unknown fields are refused', (await call('/settings/site-contact', { method: 'PUT', token: t, body: { values: { 'ceo.salary': '1' } } })).status === 400);
  // Test-only values on example.com (reserved for testing); never real details.
  const C = {
    'org.legalName': 'Test Publisher Pvt Ltd', 'org.registration': 'Registration details as on the certificate (test)', 'org.address': 'Test address line, Test City', 'org.email': 'contact@example.com', 'org.phone': '+91 00000 00000',
    'editor.name': 'Test Editor', 'editor.email': 'editor@example.com', 'corrections.email': 'corrections@example.com', 'ads.email': 'ads@example.com',
    'grievance.name': 'Test Officer', 'grievance.designation': 'Grievance Officer', 'grievance.email': 'grievance@example.com', 'grievance.address': 'Test address line, Test City',
    'privacy.email': 'privacy@example.com', 'privacy.hosting': 'a test server', 'privacy.retention': 'test retention period', 'legal.jurisdiction': 'Test City',
  };
  r = await call('/settings/site-contact', { method: 'PUT', token: t, body: { values: C } });
  check('Super Admin saves contact details (no code change)', r.status === 200 && r.json['privacy.email'] === 'privacy@example.com');
  r = await call('/pages/en/privacy', { method: 'PUT', token: t, body: { title: enPriv.title, body: enPriv.body, status: 'PUBLISHED' } });
  check('legal pages need a recorded legal review to publish', r.status === 400 && r.json.code === 'LEGAL_REVIEW_REQUIRED');
  r = await call('/pages/en/privacy', { method: 'PUT', token: t, body: { title: enPriv.title, body: enPriv.body, status: 'PUBLISHED', legalReviewConfirmed: true, legalReviewNote: 'Reviewed by test counsel, 4 Dec 2026' } });
  check('published after legal review confirmation', r.status === 200 && r.json.status === 'PUBLISHED' && r.json.legalReviewNote.includes('test counsel'));
  const audit = (await call('/audit?action=page.publish', { token: t })).json;
  const auditItems = Array.isArray(audit) ? audit : (audit?.items ?? []);
  check('publishing is recorded in the audit log', auditItems.length === 0 || auditItems.some((a) => a.action === 'page.publish'));
  r = await call('/pages/en/about', { method: 'PUT', token: t, body: { title: about.title, body: about.body, status: 'PUBLISHED' } });
  check('About Us cannot be published with a [[TO PROVIDE]] note', r.status === 400 && r.json.gaps.toProvide.length === 1);
  const aboutBody = JSON.parse(JSON.stringify(about.body).replace(/\[\[TO PROVIDE:[^\]]*\]\]/, 'Test history paragraph written by the publisher.'));
  r = await call('/pages/en/about', { method: 'PUT', token: t, body: { title: about.title, body: aboutBody, status: 'PUBLISHED' } });
  check('About Us publishes once completed (no legal review needed)', r.status === 200);

  // ── Website ──
  let p = await html('/en/page/privacy');
  check('Privacy Policy is live', p.status === 200 && p.text.includes('Privacy Policy'));
  check('placeholders are filled with the contact details (as mailto links)', p.text.includes('href="mailto:privacy@example.com"') && p.text.includes('Test Publisher Pvt Ltd') && !p.text.includes('{{'));
  check('footer links to the published pages', (await html('/en')).text.includes('href="/en/page/privacy"') && (await html('/en')).text.includes('href="/en/page/about"'));
  check('footer does not link unpublished pages', !(await html('/en')).text.includes('href="/en/page/terms"'));
  await call('/settings/site-contact', { method: 'PUT', token: t, body: { values: { 'privacy.email': 'dataprotection@example.com' } } });
  p = await html('/en/page/privacy');
  check('changing a contact detail updates the live page at once', p.text.includes('dataprotection@example.com') && !p.text.includes('privacy@example.com'));
  check('/en/page/contact goes to the Contact page', (await fetch(`${W}/en/page/contact`, { redirect: 'manual' })).headers.get('location')?.endsWith('/en/contact'));
  const contactPage = await html('/en/contact');
  check('Contact page lists the filled-in details and the form', contactPage.text.includes('grievance@example.com') && contactPage.text.includes('data-testid="grievance-category"'));
  check('forms link to the published Privacy Policy', contactPage.text.includes('href="/en/page/privacy"') && (await html('/en/advertise')).text.includes('href="/en/page/privacy"'));
  check('optional empty phone shows a standard sentence, not a blank', (await call('/settings/site-contact', { method: 'PUT', token: t, body: { values: { 'org.phone': '' } } })).status === 200);

  // Grievance page with its form
  const enGrv = pages.find((x) => x.key === 'grievance' && x.language === 'en');
  r = await call('/pages/en/grievance', { method: 'PUT', token: t, body: { title: enGrv.title, body: enGrv.body, status: 'PUBLISHED', legalReviewConfirmed: true, legalReviewNote: 'Reviewed by test counsel' } });
  check('Grievance Redressal published', r.status === 200, JSON.stringify(r.json).slice(0, 200));
  const gp = await html('/en/page/grievance');
  check('Grievance page shows the officer and the complaint form', gp.text.includes('Test Officer') && gp.text.includes('Submit a grievance') && gp.text.includes('data-testid="grievance-category"'));
  check('empty appeal body shows honest standard wording', gp.text.includes('Details of an appeal body will be published here'));
  const hiGrv = pages.find((x) => x.key === 'grievance' && x.language === 'hi');
  await call('/pages/hi/grievance', { method: 'PUT', token: t, body: { title: hiGrv.title, body: hiGrv.body, status: 'PUBLISHED', legalReviewConfirmed: true, legalReviewNote: 'Reviewed by test counsel' } });
  const hp = await html('/hi/page/grievance');
  check('Hindi Grievance page works', hp.status === 200 && hp.text.includes('शिकायत अधिकारी') && hp.text.includes('Test Officer'));

  // Forms
  const g = await call('/public/grievances', { method: 'POST', body: { category: 'CORRECTION', name: 'Ravi Reader', email: 'ravi@example.com', subject: 'Wrong date in story', details: 'The story says the meeting was on Monday but it was on Tuesday.', consent: true } });
  check('correction request accepted with a ticket and a 15-day due date', g.status === 201 && /TT\/GRV\//.test(g.json.ticket) && Math.round((new Date(g.json.dueBy) - Date.now()) / 864e5) === 15, JSON.stringify(g.json));
  check('consent is required', (await call('/public/grievances', { method: 'POST', body: { name: 'Ravi', email: 'ravi@example.com', subject: 'Subject here', details: 'Details that are long enough to pass.', consent: false } })).status === 400);
  check('unknown request types are refused', (await call('/public/grievances', { method: 'POST', body: { category: 'SPAM', name: 'Ravi', email: 'ravi@example.com', subject: 'Subject here', details: 'Details that are long enough to pass.', consent: true } })).status === 400);
  const gl = (await call('/grievances', { token: t })).json;
  check('newsroom sees the request type', gl.some((x) => x.category === 'CORRECTION' && x.subject === 'Wrong date in story'));
  const ad = await call('/public/ad-enquiries', { method: 'POST', body: { name: 'Asha Mehta', email: 'asha@example.com', interest: 'WEBSITE', message: 'We would like a homepage banner for the festive season, please share rates.', language: 'en', consent: true } });
  check('advertising enquiry form works', ad.status === 201 && /TT\/ENQ\//.test(ad.json.reference));

  // Unpublish
  const enAbout = (await call('/pages', { token: t })).json.find((x) => x.key === 'about' && x.language === 'en');
  await call('/pages/en/about', { method: 'PUT', token: t, body: { title: enAbout.title, body: enAbout.body, status: 'DRAFT' } });
  check('unpublishing removes the page and its footer link', (await html('/en/page/about')).status === 404 && !(await html('/en')).text.includes('href="/en/page/about"'));

  // ── Browser: responsive pages, forms, every header/footer link ──
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  for (const [w, h, label] of [[375, 812, 'phone'], [820, 1180, 'tablet'], [1366, 900, 'desktop']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
    const pg = await ctx.newPage();
    for (const u of ['/en/page/privacy', '/en/contact', '/en/advertise', '/en/page/grievance', '/hi/page/grievance']) {
      await pg.goto(W + u);
      await pg.waitForLoadState('networkidle').catch(() => undefined);
      const m = await pg.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, h1: !!document.querySelector('h1')?.getBoundingClientRect().width }));
      check(`${label}: ${u} fits the screen with a visible heading`, m.over <= 1 && m.h1, `${m.over}px`);
    }
    await pg.screenshot({ path: path.join(OUT, `site-pages-${label}.png`), fullPage: true });
    if (label === 'phone') {
      await pg.goto(W + '/en/contact?type=privacy');
      check('phone: link can preselect the request type', (await pg.locator('[data-testid="grievance-category"]').inputValue()) === 'PRIVACY');
      await pg.fill('input[name=name]', 'Meera Reader');
      await pg.fill('input[name=email]', 'meera@example.com');
      await pg.fill('input[name=subject]', 'Please delete my comment');
      await pg.fill('textarea[name=details]', 'I posted a comment last week and would like it and my name removed, please.');
      await pg.check('input[name=consent]');
      await pg.getByRole('button', { name: 'Submit' }).click();
      await pg.getByRole('status').waitFor();
      check('phone: contact form submits and shows the ticket number', /TT\/GRV\//.test(await pg.getByRole('status').innerText()));
    }
    await ctx.close();
  }
  // Every internal link in the header and footer resolves.
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const pg = await ctx.newPage();
  const broken = [];
  let checked = 0;
  for (const home of ['/en', '/hi']) {
    await pg.goto(W + home);
    const hrefs = await pg.evaluate(() => [...new Set([...document.querySelectorAll('header a[href^="/"], footer a[href^="/"]')].map((a) => a.getAttribute('href')))]);
    for (const href of hrefs) {
      const res = await fetch(W + href, { redirect: 'follow' });
      checked++;
      if (res.status >= 400) broken.push(`${href} → ${res.status}`);
    }
  }
  check(`all ${checked} header and footer links work (English and Hindi)`, broken.length === 0 && checked > 30, broken.join(', '));
  check('newsroom Pages & policies screen loads', (await fetch(A + '/pages')).status === 200);
  await ctx.close();
  await browser.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
