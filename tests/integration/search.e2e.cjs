/**
 * Site search across stories, videos, shorts, galleries, live blogs and the e-paper, with type,
 * section and date filters; and the website search page.
 * Needs API (:4000) and web (:3000) on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const doc = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const LONG = 'The flamingo season has begun at the creek, with thousands of birds arriving earlier than last year according to naturalists who count them every week through the winter months, and the forest department has asked visitors to keep their distance.';

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  t = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token: t, body: { allowSelfApproval: true } });
  const cats = (await call('/categories', { token: t })).json;
  const nat = cats.find((c) => c.slug === 'national');
  const spo = cats.find((c) => c.slug === 'sports');
  const story = async (headline, cat) => {
    let a = (await call('/articles', { method: 'POST', token: t, body: { language: 'en', headline, categoryId: cat.id } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: t, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body: doc(LONG) } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: t, body: { action } });
    return a;
  };
  await story('Flamingos return to the creek', nat);
  await story('Flamingo mascot for the city marathon', spo);
  const v = (await call('/videos', { method: 'POST', token: t, body: { language: 'en', title: 'Flamingos at sunrise', url: 'https://youtu.be/dQw4w9WgXcQ' } })).json;
  await call(`/videos/${v.id}/transitions`, { method: 'POST', token: t, body: { action: 'publish' } });
  const sh = (await call('/videos', { method: 'POST', token: t, body: { language: 'en', kind: 'SHORT', title: 'Flamingo flock in 30 seconds', url: 'https://vimeo.com/76979871' } })).json;
  await call(`/videos/${sh.id}/transitions`, { method: 'POST', token: t, body: { action: 'publish' } });
  const lb = (await call('/liveblogs', { method: 'POST', token: t, body: { language: 'en', title: 'Bird count day' } })).json;
  await call(`/liveblogs/${lb.id}/updates`, { method: 'POST', token: t, body: { body: 'Volunteers counted 12,000 flamingos by noon.' } });
  await call(`/liveblogs/${lb.id}/status`, { method: 'POST', token: t, body: { status: 'LIVE' } });
  const draftVideo = (await call('/videos', { method: 'POST', token: t, body: { language: 'en', title: 'Flamingo draft clip', url: 'https://youtu.be/dQw4w9WgXcQ' } })).json;

  const all = (await call('/public/search/en?q=flamingo')).json;
  check('stories found', all.total === 2, String(all.total));
  check('videos, shorts and live blogs found alongside', all.others.counts.videos === 1 && all.others.counts.shorts === 1 && all.others.counts.live === 1 && all.others.videos[0].title === 'Flamingos at sunrise', JSON.stringify(all.others.counts));
  check('live blog matched by an update’s text', all.others.live[0].slug === lb.slug);
  check('unpublished videos never appear', !JSON.stringify(all).includes(draftVideo.title));
  check('section filter', (await call('/public/search/en?q=flamingo&section=sports')).json.total === 1);
  check('date filter', (await call('/public/search/en?q=flamingo&to=2020-01-01')).json.total === 0);
  const vids = (await call('/public/search/en?q=flamingo&type=videos')).json;
  check('type=videos pages only videos', vids.type === 'videos' && vids.items.length === 1 && vids.total === 1);
  check('type=shorts', (await call('/public/search/en?q=flamingo&type=shorts')).json.items[0]?.title === 'Flamingo flock in 30 seconds');
  check('type=epaper works (nothing published yet)', (await call('/public/search/en?q=flamingo&type=epaper')).json.total === 0);
  check('Hindi search is separate', (await call('/public/search/hi?q=flamingo')).json.total === 0);
  check('one-letter queries return nothing', (await call('/public/search/en?q=f')).json.total === 0);

  const html = await fetch('http://localhost:3000/en/search?q=flamingo').then((r) => r.text());
  check('website search page: tabs and every result type', html.includes('data-testid="search-tabs"') && html.includes('Flamingos return to the creek') && html.includes('Flamingos at sunrise') && html.includes('Bird count day'));
  const vHtml = await fetch('http://localhost:3000/en/search?q=flamingo&type=shorts').then((r) => r.text());
  check('website search page: Shorts tab', vHtml.includes('Flamingo flock in 30 seconds') && !vHtml.includes('Flamingos return to the creek'));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
