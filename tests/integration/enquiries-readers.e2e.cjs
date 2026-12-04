/**
 * "Advertise with us" enquiries (website form → newsroom: notification, contacted, converted to an
 * advertiser, closed) and the dashboard's genuine reader figures (one view per reader per page per
 * day; bots, previews ignored; reading now; today's top stories; e-paper reads and downloads).
 * Needs API (:4000), web (:3000) and admin (:3001) on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const W = 'http://localhost:3000';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token, ua } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(ua ? { 'user-agent': ua } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const doc = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const LONG = 'The municipal corporation has approved a new plan for the lake front, with walking paths, lighting and a ban on vehicles after eight in the evening, and residents will be able to send their suggestions for the design until the end of the month.';
const R1 = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 ReaderOne';
const R2 = 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36 ReaderTwo';

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  t = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;

  // ── Advertise with us ──
  const page = await fetch(`${W}/en/advertise`).then((r) => r.text());
  check('website: "Advertise with us" page with the enquiry form', page.includes('data-testid="ad-enquiry-form"') && page.includes('Send an advertising enquiry'));
  check('website: footer links to it', (await fetch(`${W}/en`).then((r) => r.text())).includes('href="/en/advertise"'));
  check('Hindi page too', (await fetch(`${W}/hi/advertise`).then((r) => r.text())).includes('विज्ञापन पूछताछ'));
  const good = { name: 'Asha Mehta', company: 'Lakeview Homes', email: 'Asha@Lakeview.example', phone: '+91 98200 00000', interest: 'BOTH', editions: 'Mumbai, Pune', budget: '₹50,000 a month', message: 'We would like a homepage banner and a quarter page in the Mumbai edition for December.', language: 'en', consent: true };
  check('consent is required', (await call('/public/ad-enquiries', { method: 'POST', ua: R1, body: { ...good, consent: false } })).status === 400);
  check('a bad phone number is refused', (await call('/public/ad-enquiries', { method: 'POST', ua: R1, body: { ...good, phone: 'call me' } })).status === 400);
  const bot = (await call('/public/ad-enquiries', { method: 'POST', ua: R1, body: { ...good, website: 'http://spam.example' } })).json;
  const sent = await call('/public/ad-enquiries', { method: 'POST', ua: R1, body: good });
  check('enquiry accepted with a reference number', sent.status === 201 && /^TT\/ENQ\/\d{4}-\d{2}\/00001$/.test(sent.json.reference), JSON.stringify(sent.json));
  const list = (await call('/ad-enquiries', { token: t })).json;
  check('honeypot submissions are not stored', bot.reference === null && list.items.length === 1);
  const e = list.items[0];
  check('newsroom sees the enquiry (email normalised, no IP hash exposed)', e.email === 'asha@lakeview.example' && e.interest === 'BOTH' && e.status === 'NEW' && !('ipHash' in e) && list.counts.NEW === 1);
  const notes = (await call('/notifications', { token: t })).json;
  const items = Array.isArray(notes) ? notes : (notes?.items ?? []);
  check('the ad team is notified', items.some((n) => n.type === 'ad.enquiry' && n.title.includes('Lakeview Homes')), JSON.stringify(items.slice(0, 2)).slice(0, 200));
  check('dashboard shows the new enquiry', (await call('/admin/overview', { token: t })).json.commercial.newEnquiries === 1);
  await call(`/ad-enquiries/${e.id}`, { method: 'PATCH', token: t, body: { status: 'CONTACTED', notes: 'Rate card sent by email.' } });
  const conv = (await call(`/ad-enquiries/${e.id}/convert`, { method: 'POST', token: t })).json;
  check('converted into an advertiser', conv.status === 'CONVERTED' && conv.advertiser?.companyName === 'Lakeview Homes');
  check('cannot convert twice', (await call(`/ad-enquiries/${e.id}/convert`, { method: 'POST', token: t })).status === 409);
  const adv = (await call('/advertisers', { token: t })).json;
  const advList = Array.isArray(adv) ? adv : adv.items;
  check('advertiser record has the contact details', advList.some((a) => a.companyName === 'Lakeview Homes' && a.email === 'asha@lakeview.example' && a.contactPerson === 'Asha Mehta'));
  check('second enquiry gets the next number', (await call('/public/ad-enquiries', { method: 'POST', ua: R2, body: { ...good, company: null, interest: 'WEBSITE' } })).json.reference.endsWith('/00002'));
  check('the public cannot read enquiries', (await call('/ad-enquiries')).status === 401);
  check('newsroom page loads', (await fetch('http://localhost:3001/ad-enquiries')).status === 200);

  // ── Genuine reader figures ──
  await call('/settings/editorial', { method: 'PUT', token: t, body: { allowSelfApproval: true } });
  const nat = (await call('/categories', { token: t })).json.find((c) => c.slug === 'national');
  let a = (await call('/articles', { method: 'POST', token: t, body: { language: 'en', headline: 'Lake front plan approved', categoryId: nat.id } })).json;
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: t, body: { expectedVersion: a.version, summary: 'The corporation approved the plan.', body: doc(LONG) } })).json;
  for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: t, body: { action } });
  const pv = (body, ua) => call('/public/analytics/pv', { method: 'POST', ua, body });
  let d = (await call('/analytics/dashboard', { token: t })).json;
  check('dashboard starts at zero (no fake figures)', d.today.views === 0 && d.activeNow === 0 && d.topToday.length === 0, JSON.stringify(d.today));
  const story = { path: `/en/national/${a.slug}`, language: 'en', articleId: a.id, section: 'national' };
  for (let i = 0; i < 5; i++) await pv(story, R1); // one reader reloading five times
  await pv(story, R2);
  await pv({ path: '/hi', language: 'hi' }, R2);
  await pv({ path: `/en/preview/${a.id}`, language: 'en' }, R1);
  await pv(story, 'Mozilla/5.0 (compatible; Googlebot/2.1)');
  await pv(story, 'Mozilla/5.0 HeadlessChrome/131.0');
  const archive = '3f1c2b9e-1111-4aaa-8bbb-123456789abc';
  await pv({ path: `/en/epaper/${archive}`, language: 'en' }, R1);
  d = (await call('/analytics/dashboard', { token: t })).json;
  check('reloads, crawlers, headless browsers and previews are not counted', d.today.views === 4, JSON.stringify(d.today));
  check('readers counted once each', d.today.visitors === 2);
  check('English / Hindi split', d.today.en === 3 && d.today.hi === 1);
  check('"reading now" shows distinct readers in the last 5 minutes', d.activeNow === 2, String(d.activeNow));
  check('today’s most-read story with its real view count', d.topToday[0]?.headline === 'Lake front plan approved' && d.topToday[0].views === 2, JSON.stringify(d.topToday));
  check('e-paper reads counted', d.media.epaperViews === 1);
  check('7-day series ends today', d.week.length === 7 && d.week[6].views === 4);
  check('the counting rule is stated for staff', /once|One view per reader/i.test(d.counting));
  check('reporters without analytics access cannot read it', (await call('/analytics/dashboard')).status === 401);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
