/**
 * State / City: stories and videos are filed automatically under the states and cities named in
 * their text (in addition to their own section), in English and Hindi; edits re-file them.
 * Needs API (:4000), web (:3000) and the media worker on a FRESHLY SEEDED database.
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
async function until(fn, ms = 90000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 1000)); }
  return null;
}

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  t = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  const cats = Object.fromEntries((await call('/categories', { token: t })).json.map((c) => [c.slug, c.id]));
  const publish = async (language, cat, headline, body, summary = 'A summary long enough to publish this story.') => {
    let a = (await call('/articles', { method: 'POST', token: t, body: { language, headline, categoryId: cats[cat] } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: t, body: { expectedVersion: a.version, summary, body } })).json;
    return (await call(`/articles/${a.id}/transitions`, { method: 'POST', token: t, body: { action: 'publish' } })).json;
  };
  const pune = await publish('en', 'national', 'Water cut announced across Pune for two days', doc(P, P));
  const dateline = await publish('en', 'business', 'Markets close higher on bank shares', doc(`New Delhi: ${P}`, P));
  const lucknow = await publish('hi', 'politics', 'लखनऊ में नगर निगम ने बजट पास किया', doc('नगर निगम ने शुक्रवार को लंबी बहस के बाद संशोधित बजट को मंज़ूरी दी। सड़कों की मरम्मत और जल निकासी पर चर्चा हुई।', 'अधिकारियों ने बताया कि मानसून से पहले काम पूरा होगा और शहर में पानी की आपूर्ति सुधरेगी।'), 'लखनऊ नगर निगम का बजट मंज़ूर, सड़कों और पानी पर ज़ोर।');
  check('stories published (Super Admin, directly)', [pune, dateline, lucknow].every((a) => a?.status === 'PUBLISHED'), [pune, dateline, lucknow].map((a) => a?.status).join(','));

  let v = (await call('/videos', { method: 'POST', token: t, body: { language: 'en', title: 'Beach clean-up drive at Versova in Mumbai', url: 'https://youtu.be/dQw4w9WgXcQ' } })).json;
  const vp = await call(`/videos/${v.id}/transitions`, { method: 'POST', token: t, body: { action: 'publish' } });
  check('video published', vp.json?.status === 'PUBLISHED', JSON.stringify(vp.json).slice(0, 120));

  // ── Filed automatically (the worker reads each new or edited story within seconds) ──
  const cityEn = await until(async () => { const r = (await call('/public/category/en/city')).json; return r?.items?.some((c) => c.id === pune.id) && r.videos.length ? r : null; });
  check('City lists the Pune story (its own section stays National)', Boolean(cityEn) && cityEn.items.find((c) => c.id === pune.id)?.section.slug === 'national');
  check('City tabs show only cities with something to read', cityEn && cityEn.category.subcategories.map((s) => s.slug).sort().join() === 'mumbai,pune', cityEn?.category.subcategories.map((s) => s.slug).join());
  check('City shows the Mumbai video', cityEn?.videos.some((x) => x.id === v.id));
  const puneTab = (await call('/public/category/en/city?sub=pune')).json;
  check('City → Pune lists the story', puneTab.category.active === 'pune' && puneTab.category.activeName === 'Pune' && puneTab.items.some((c) => c.id === pune.id) && !puneTab.items.some((c) => c.id === dateline.id));
  const stateEn = (await call('/public/category/en/state')).json;
  check('State → Maharashtra (from the city) lists the story and the video', stateEn.category.subcategories.some((s) => s.slug === 'maharashtra') && stateEn.items.some((c) => c.id === pune.id) && stateEn.videos.some((x) => x.id === v.id));
  check('a "New Delhi:" dateline alone does not file a national-desk story under Delhi', !stateEn.items.some((c) => c.id === dateline.id) && !cityEn.items.some((c) => c.id === dateline.id));
  const hiCity = await until(async () => { const r = (await call('/public/category/hi/city?sub=lucknow')).json; return r?.items?.some((c) => c.id === lucknow.id) ? r : null; });
  check('Hindi story: City → लखनऊ (Hindi names recognised)', Boolean(hiCity) && hiCity.category.activeName === 'लखनऊ');
  check('Hindi story: State → उत्तर प्रदेश', (await call('/public/category/hi/state?sub=uttar-pradesh')).json.items.some((c) => c.id === lucknow.id));

  // ── Newsroom shows it ──
  const ed = (await call(`/articles/${pune.id}`, { token: t })).json;
  check('story editor shows where it was filed', ed.places?.some((p) => p.kind === 'city' && p.name === 'Pune') && ed.places?.some((p) => p.kind === 'state' && p.name === 'Maharashtra'), JSON.stringify(ed.places));

  // ── Edits re-file the story ──
  await call(`/articles/${pune.id}`, { method: 'PATCH', token: t, body: { expectedVersion: ed.version, headline: 'Water cut announced across Nagpur for two days' } });
  const moved = await until(async () => { const r = (await call('/public/category/en/city?sub=nagpur')).json; return r?.items?.some((c) => c.id === pune.id) ? r : null; });
  check('after an edit it moves from Pune to Nagpur', Boolean(moved) && !(await call('/public/category/en/city?sub=pune')).json.items.some((c) => c.id === pune.id));
  const story = (await call(`/articles/${pune.id}`, { token: t })).json;
  check('filing does not mark the story as edited (version unchanged by the worker)', story.version === ed.version + 1, `${ed.version} → ${story.version}`);

  // ── Website ──
  const page = await fetch(`${W}/en/city`).then((r) => r.text());
  check('website: City page lists the stories, the video and the city tabs', page.includes('Water cut announced across Nagpur') && page.includes('Beach clean-up drive at Versova') && page.includes('?sub=nagpur'));
  const tab = await fetch(`${W}/en/state?sub=maharashtra`).then((r) => r.text());
  check('website: State → Maharashtra page', tab.includes('Maharashtra') && tab.includes('Beach clean-up drive at Versova'));
  check('website: Hindi City page works', (await fetch(`${W}/hi/city`)).status === 200);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
