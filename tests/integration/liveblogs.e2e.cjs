/**
 * Live blogs: create, first update, go live, updates (pinned / key event / photo), polling with
 * `since`, edit and remove, end, homepage LIVE strip, reader pages, permissions.
 * Needs API (:4000) and web (:3000) on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token, form } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};

(async () => {
  let sa = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: await code(S) } })).json.accessToken;
  const made = (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'live.writer@example.com', displayName: 'Live Writer', permissions: ['liveblogs.read', 'liveblogs.create', 'liveblogs.update', 'media.read'] } })).json;
  let w = (await call('/auth/login', { method: 'POST', body: { email: 'live.writer@example.com', password: made.temporaryPassword, panel: 'admin' } })).json.accessToken;
  await call('/auth/password', { method: 'POST', token: w, body: { currentPassword: made.temporaryPassword, newPassword: 'Live-Writer-Password-2026!' } });
  w = (await call('/auth/login', { method: 'POST', body: { email: 'live.writer@example.com', password: 'Live-Writer-Password-2026!', panel: 'admin' } })).json.accessToken;
  const WS = (await call('/auth/mfa/setup', { method: 'POST', token: w })).json.secret;
  w = (await call('/auth/mfa/enable', { method: 'POST', token: w, body: { code: await code(WS) } })).json.accessToken;

  const b = (await call('/liveblogs', { method: 'POST', token: w, body: { language: 'en', title: 'Heavy rain in Mumbai: live updates', summary: 'Waterlogging, train services and advisories.', isBreaking: true } })).json;
  check('live blog created as a draft', b.status === 'DRAFT' && b.slug === 'heavy-rain-in-mumbai-live-updates');
  check('a draft is not public', (await call(`/public/live/en/${b.slug}`)).status === 404);
  let r = await call(`/liveblogs/${b.id}/status`, { method: 'POST', token: sa, body: { status: 'LIVE' } });
  check('cannot go live without a first update', r.json?.code === 'NO_UPDATES');
  const photo = (await (async () => { const fd = new FormData(); fd.append('file', new Blob([await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#234' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'rain.jpg'); fd.append('altTextEn', 'Rain'); return call('/media', { method: 'POST', token: sa, form: fd }); })()).json.media;
  const u1 = (await call(`/liveblogs/${b.id}/updates`, { method: 'POST', token: w, body: { headline: 'Local trains delayed', body: 'Central line services are running 20 minutes late.', isKeyEvent: true, mediaId: photo.id } })).json;
  await call(`/liveblogs/${b.id}/updates`, { method: 'POST', token: w, body: { body: 'Helpline numbers: 1916 for civic emergencies.', isPinned: true } });
  check('writer without publish permission cannot go live', (await call(`/liveblogs/${b.id}/status`, { method: 'POST', token: w, body: { status: 'LIVE' } })).status === 403);
  check('editor goes live', (await call(`/liveblogs/${b.id}/status`, { method: 'POST', token: sa, body: { status: 'LIVE' } })).json?.status === 'LIVE');

  let pub = (await call(`/public/live/en/${b.slug}`)).json;
  check('public page has the updates, newest first, with photo and flags', pub.isLive && pub.updates.length === 2 && pub.updates[1].isKeyEvent && pub.updates[1].image && pub.updates[0].isPinned, JSON.stringify(pub).slice(0, 200));
  const since = pub.serverTime;
  await new Promise((res) => setTimeout(res, 1100));
  await call(`/liveblogs/${b.id}/updates`, { method: 'POST', token: w, body: { body: 'Schools in the island city closed for the day.' } });
  const poll = (await call(`/public/live/en/${b.slug}?since=${encodeURIComponent(since)}`)).json;
  check('polling with “since” returns only the new update', poll.updates.length === 1 && poll.updates[0].body.startsWith('Schools'));
  await call(`/liveblogs/${b.id}/updates/${u1.id}`, { method: 'PATCH', token: w, body: { body: 'Central line services are running 30 minutes late.' } });
  await call(`/liveblogs/${b.id}/updates/${u1.id}`, { method: 'DELETE', token: w });
  pub = (await call(`/public/live/en/${b.slug}`)).json;
  check('removed updates disappear for readers', pub.updates.length === 2 && !pub.updates.some((x) => x.id === u1.id));

  const home = (await call('/public/home/en')).json;
  check('homepage lists the running live blog', home.live?.some((x) => x.slug === b.slug));
  const html = await fetch(`${WEB}/en/live/${b.slug}`).then((x) => x.text());
  check('reader page renders with the LIVE badge and updates', html.includes('data-testid="live-badge"') && html.includes('Schools in the island city closed'));
  check('reader page has live-blog structured data', html.includes('LiveBlogPosting'));
  const homeHtml = await fetch(`${WEB}/en?t=${Date.now()}`).then((x) => x.text());
  check('homepage shows the LIVE strip', homeHtml.includes('data-testid="home-live"') && homeHtml.includes('Heavy rain in Mumbai'));
  const list = (await call('/public/live/en')).json;
  check('live coverage list', list[0]?.slug === b.slug && list[0].isLive);

  check('editor ends it', (await call(`/liveblogs/${b.id}/status`, { method: 'POST', token: sa, body: { status: 'ENDED' } })).json?.status === 'ENDED');
  pub = (await call(`/public/live/en/${b.slug}`)).json;
  check('an ended live blog stays readable as a record', pub && !pub.isLive && pub.endedAt);
  check('ended blogs leave the homepage strip', !(await call('/public/home/en')).json.live?.some((x) => x.slug === b.slug));
  const audit = JSON.stringify((await call('/audit?action=liveblog.&pageSize=50', { token: sa })).json);
  check('audit: create, post, live, edit, remove, ended', ['liveblog.create', 'liveblog.post', 'liveblog.live', 'liveblog.update.edit', 'liveblog.update.remove', 'liveblog.ended'].every((x) => audit.includes(x)));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
