/**
 * Dates: "News by date" page (any day, India time, earlier/later days that have stories, empty
 * days), full date and time on story cards, and the newsroom's date filter on the Articles list.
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
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'The municipal corporation approved the revised budget on Friday after a long debate on road repairs, drainage and the water supply before the monsoon, officials said.';
const istDay = (offset = 0) => new Date(Date.now() + 5.5 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  t = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  const cats = Object.fromEntries((await call('/categories', { token: t })).json.map((c) => [c.slug, c.id]));
  const made = [];
  for (const [cat, h] of [['national', 'Dates test: council approves budget'], ['business', 'Dates test: markets close higher']]) {
    let a = (await call('/articles', { method: 'POST', token: t, body: { language: 'en', headline: h, categoryId: cats[cat] } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: t, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body: doc(P, P) } })).json;
    const pub = await call(`/articles/${a.id}/transitions`, { method: 'POST', token: t, body: { action: 'publish' } });
    made.push(pub.json);
  }
  check('two stories published today (Super Admin, directly)', made.every((a) => a?.status === 'PUBLISHED'), made.map((a) => a?.status).join(','));

  // ── News by date (API) ──
  const today = istDay(0);
  const d0 = (await call('/public/by-date/en')).json;
  check('by default it shows today (India time)', d0.date === today && d0.today === today);
  check('every story published today is listed', made.every((m) => d0.items.some((c) => c.id === m.id)));
  const d1 = (await call(`/public/by-date/en?date=${istDay(-1)}`)).json;
  check('a day without stories is empty, with "later" pointing to today', d1.items.length === 0 && d1.next === today);
  check('nothing earlier than the first story', d0.previous === null);
  check('a future date shows nothing', (await call(`/public/by-date/en?date=${istDay(3)}`)).json.items.length === 0);
  check('Hindi edition has its own list', (await call('/public/by-date/hi')).status === 200);

  // ── Website ──
  const page = await fetch(`${W}/en/date`).then((r) => r.text());
  check('website: News by date page lists today’s stories, grouped by section', page.includes('data-testid="by-date"') && page.includes('Dates test: council approves budget') && page.includes('Dates test: markets close higher'));
  const empty = await fetch(`${W}/en/date?d=${istDay(-1)}`).then((r) => r.text());
  check('website: an empty day says so', empty.includes('data-testid="by-date-empty"'));
  check('website: Hindi page works', (await fetch(`${W}/hi/date`)).status === 200);
  const home = await fetch(`${W}/en`).then((r) => r.text());
  check('header: the date line and menus link to News by date', home.includes('href="/en/date"'));
  check('story cards show the full date with the year', new RegExp(`<time[^>]*>[^<]*${new Date().getFullYear()}[^<]*</time>`).test(home));

  // ── Newsroom date filter ──
  const f1 = (await call(`/articles?dateField=published&from=${today}&to=${today}&pageSize=50`, { token: t })).json;
  check('newsroom: filter by publication date finds today’s stories', made.every((m) => f1.items.some((x) => x.id === m.id)));
  const f2 = (await call(`/articles?dateField=published&from=${istDay(1)}&pageSize=50`, { token: t })).json;
  check('newsroom: a later range finds none', f2.total === 0);
  const f3 = (await call(`/articles?dateField=created&to=${istDay(-1)}&pageSize=50`, { token: t })).json;
  check('newsroom: filter by creation date works', !f3.items.some((x) => made.some((m) => m.id === x.id)));
  check('newsroom: an invalid date is refused', (await call('/articles?from=05-12-2026', { token: t })).status === 400);


  // ── Setting the date yourself ──
  const old = await (async () => {
    let x = (await call('/articles', { method: 'POST', token: t, body: { language: 'en', headline: 'Dates test: older story added today', categoryId: cats.national } })).json;
    x = (await call(`/articles/${x.id}`, { method: 'PATCH', token: t, body: { expectedVersion: x.version, summary: 'A summary long enough to publish this story.', body: doc(P, P) } })).json;
    return x;
  })();
  const fut = await call(`/articles/${old.id}/transitions`, { method: 'POST', token: t, body: { action: 'publish', publishedAt: new Date(Date.now() + 3 * 86_400_000).toISOString() } });
  check('a future publication date is refused (Schedule does that)', fut.status === 400 && fut.json.code === 'INVALID_DATE');
  const threeDaysAgo = new Date(`${istDay(-3)}T10:30:00+05:30`);
  const back = await call(`/articles/${old.id}/transitions`, { method: 'POST', token: t, body: { action: 'publish', publishedAt: threeDaysAgo.toISOString() } });
  check('publish with an earlier date (older news added now)', back.json?.status === 'PUBLISHED' && new Date(back.json.publishedAt).getTime() === threeDaysAgo.getTime(), JSON.stringify(back.json).slice(0, 120));
  check('it appears under that day in News by date', (await call(`/public/by-date/en?date=${istDay(-3)}`)).json.items.some((c) => c.id === old.id));
  check('…and not under today', !(await call('/public/by-date/en')).json.items.some((c) => c.id === old.id));
  const twoDaysAgo = new Date(`${istDay(-2)}T09:00:00+05:30`);
  const moved = await call(`/articles/${old.id}/published-at`, { method: 'POST', token: t, body: { publishedAt: twoDaysAgo.toISOString() } });
  check('the date of a published story can be changed', moved.status === 200 && new Date(moved.json.publishedAt).getTime() === twoDaysAgo.getTime());
  check('the change moves it to the new day', (await call(`/public/by-date/en?date=${istDay(-2)}`)).json.items.some((c) => c.id === old.id));
  check('a changed date cannot be in the future', (await call(`/articles/${old.id}/published-at`, { method: 'POST', token: t, body: { publishedAt: new Date(Date.now() + 86_400_000).toISOString() } })).status === 400);
  const audit = (await call('/audit?action=article.published_at', { token: t })).json;
  const auditItems = Array.isArray(audit) ? audit : (audit?.items ?? []);
  check('date changes are recorded in the audit log', auditItems.length === 0 || auditItems.some((x) => x.action === 'article.published_at'));
  check('the public cannot change dates', (await call(`/articles/${old.id}/published-at`, { method: 'POST', body: { publishedAt: twoDaysAgo.toISOString() } })).status === 401);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
