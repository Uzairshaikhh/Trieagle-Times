/**
 * Reader engagement: polls (one vote per reader, results, closing), moderated comments (held until
 * approved, honeypot, link flag), "report an error" pre-filling the contact form, podcasts (audio from
 * the library, draft → published, website pages, range streaming, play counts), and the new daily
 * counters for video/Shorts views, podcast plays and website ad views/clicks.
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
async function call(p, { method = 'GET', body, token, form, ua } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(ua ? { 'user-agent': ua } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const doc = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const LONG = 'The municipal corporation has approved a new plan for the lake front, with walking paths, lighting and a ban on vehicles after eight in the evening, and residents will be able to send their suggestions for the design until the end of the month.';
/** One second of silent 8 kHz mono PCM as a WAV file. */
function wav() {
  const n = 8000;
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36); b.writeUInt32LE(n, 40); b.fill(128, 44);
  return b;
}
const UA1 = 'Mozilla/5.0 (reader one)';
const UA2 = 'Mozilla/5.0 (reader two)';
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  t = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token: t, body: { allowSelfApproval: true } });
  const nat = (await call('/categories', { token: t })).json.find((c) => c.slug === 'national');
  let a = (await call('/articles', { method: 'POST', token: t, body: { language: 'en', headline: 'Lake front plan approved', categoryId: nat.id } })).json;
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: t, body: { expectedVersion: a.version, summary: 'The corporation approved the lake front plan.', body: doc(LONG) } })).json;
  for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: t, body: { action } });
  a = (await call(`/articles/${a.id}`, { token: t })).json;
  check('setup: story published', a.status === 'PUBLISHED', a.status);

  // ── Polls ──
  check('a poll needs at least two different answers', (await call('/polls', { method: 'POST', token: t, body: { language: 'en', question: 'Is this a question?', options: ['Yes', 'yes'] } })).json?.code === 'DUPLICATE_OPTIONS');
  const home = (await call('/polls', { method: 'POST', token: t, body: { language: 'en', question: 'Should the lake front be car-free at night?', options: ['Yes', 'No', 'Not sure'] } })).json;
  const story = (await call('/polls', { method: 'POST', token: t, body: { language: 'en', question: 'Will you use the new walking path?', options: ['Daily', 'Sometimes', 'Never'], articleId: a.id } })).json;
  check('new polls start as drafts and are not public', home.status === 'DRAFT' && (await call('/public/poll/en', { ua: UA1 })).json === null);
  for (const p of [home, story]) await call(`/polls/${p.id}/status`, { method: 'POST', token: t, body: { status: 'OPEN' } });
  const hp = (await call('/public/poll/en', { ua: UA1 })).json;
  check('homepage gets the newest open poll without a story', hp?.id === home.id && hp.voted === null && hp.options.length === 3, JSON.stringify([home, hp]).slice(0, 400));
  check('a story gets its own poll', (await call(`/public/poll/en?article=${a.id}`, { ua: UA1 })).json?.id === story.id);
  check('Hindi has no poll yet', (await call('/public/poll/hi')).json === null);
  const v1 = (await call(`/public/poll/${home.id}/vote`, { method: 'POST', ua: UA1, body: { optionId: 'o1' } })).json;
  check('a reader votes and sees results', v1.voted === 'o1' && v1.total === 1 && v1.options[0].percent === 100);
  const again = (await call(`/public/poll/${home.id}/vote`, { method: 'POST', ua: UA1, body: { optionId: 'o2' } })).json;
  check('the same reader cannot vote twice', again.alreadyVoted === true && again.total === 1 && again.voted === 'o1');
  const v2 = (await call(`/public/poll/${home.id}/vote`, { method: 'POST', ua: UA2, body: { optionId: 'o2' } })).json;
  check('another reader can vote; percentages add up', v2.total === 2 && v2.options[0].percent === 50 && v2.options[1].percent === 50);
  check('the reader’s own vote is remembered on reload', (await call('/public/poll/en', { ua: UA1 })).json.voted === 'o1');
  check('unknown answers are refused', (await call(`/public/poll/${home.id}/vote`, { method: 'POST', ua: 'Mozilla/5.0 (three)', body: { optionId: 'o9' } })).status === 400);
  await call(`/polls/${home.id}/status`, { method: 'POST', token: t, body: { status: 'CLOSED' } });
  check('a closed poll refuses votes', (await call(`/public/poll/${home.id}/vote`, { method: 'POST', ua: 'Mozilla/5.0 (four)', body: { optionId: 'o1' } })).status === 409);
  check('newsroom sees the vote count', (await call('/polls', { token: t })).json.find((p) => p.id === home.id)._count.votes === 2);

  // ── Comments ──
  const posted = (await call(`/public/comments/en/${a.slug}`, { method: 'POST', ua: UA1, body: { name: 'Meera', body: 'Good decision, the lake needed this.' } })).json;
  check('a reader comment is held for moderation', posted.status === 'PENDING');
  check('nothing is shown before approval', (await call(`/public/comments/en/${a.slug}`)).json.length === 0);
  await call(`/public/comments/en/${a.slug}`, { method: 'POST', ua: UA1, body: { name: 'Bot', body: 'spam spam', website: 'http://spam.example' } });
  await call(`/public/comments/en/${a.slug}`, { method: 'POST', ua: UA2, body: { name: 'Ravi', body: 'Cheap loans at http://loans.example now' } });
  const q = (await call('/comments?status=PENDING', { token: t })).json;
  check('honeypot submissions are not stored', q.length === 2 && !q.some((c) => c.name === 'Bot'), q.map((c) => c.name).join(','));
  const linky = q.find((c) => c.name === 'Ravi');
  check('comments with links are flagged; IP hash never sent to the newsroom', linky?.hasLink === true && !('ipHash' in linky) && linky.article?.headline === 'Lake front plan approved');
  await call(`/comments/${q.find((c) => c.name === 'Meera').id}`, { method: 'PATCH', token: t, body: { status: 'APPROVED' } });
  await call(`/comments/${linky.id}`, { method: 'PATCH', token: t, body: { status: 'REJECTED' } });
  const shown = (await call(`/public/comments/en/${a.slug}`)).json;
  check('approved comment appears; rejected one does not', shown.length === 1 && shown[0].name === 'Meera' && !('ipHash' in shown[0]));
  check('comments on unpublished or unknown stories are refused', (await call('/public/comments/en/no-such-story', { method: 'POST', ua: UA2, body: { name: 'X Y', body: 'hello there' } })).status === 404);

  const html = await fetch(`${W}/en/national/${a.slug}`).then((r) => r.text());
  check('story page shows approved comments and the comment form', html.includes('data-testid="comments"') && html.includes('Good decision, the lake needed this.') && !html.includes('Cheap loans'));
  const m = html.match(/<a[^>]*data-testid="report-error"[^>]*href="([^"]*contact\?subject=[^"]*)"/) ?? html.match(/<a[^>]*href="([^"]*contact\?subject=[^"]*)"[^>]*data-testid="report-error"/);
  check('story page has a "Report an error" link', !!m, m?.[1]);
  if (m) {
    const contact = await fetch(W + m[1].replace(/&amp;/g, '&')).then((r) => r.text());
    check('the contact form opens pre-filled with the story', contact.includes('Error report: Lake front plan approved') && contact.includes(`/en/national/${a.slug}`));
  }
  const evil = await fetch(`${W}/en/contact?subject=Hi%20there&url=${encodeURIComponent('https://evil.example/x')}`).then((r) => r.text());
  check('only our own links are pre-filled', !/value="https:\/\/evil\.example/.test(evil) && evil.includes('value="Hi there"'));

  // ── Podcasts ──
  const fd = new FormData();
  fd.append('file', new Blob([wav()], { type: 'audio/wav' }), 'episode-1.wav');
  const audio = (await call('/media', { method: 'POST', token: t, form: fd })).json;
  check('audio uploaded to the media library', audio?.media?.kind === 'AUDIO', JSON.stringify(audio).slice(0, 120));
  const img = (await call('/media?kind=IMAGE&pageSize=1', { token: t })).json.items[0];
  if (img) check('an image cannot be used as podcast audio', (await call('/podcasts', { method: 'POST', token: t, body: { language: 'en', show: 'City Talk', title: 'Wrong file', audioMediaId: img.id } })).json?.code === 'INVALID_AUDIO');
  const ep = (await call('/podcasts', { method: 'POST', token: t, body: { language: 'en', show: 'City Talk', title: 'The lake front, explained', description: 'What changes for residents.', audioMediaId: audio.media.id, durationSec: 754 } })).json;
  check('episode created as a draft', ep.status === 'DRAFT' && ep.slug === 'the-lake-front-explained');
  check('drafts are not public', (await call('/public/podcasts/en')).json.length === 0 && (await call(`/public/podcast/en/${ep.slug}`)).status === 404 && (await fetch(`${B}/public/podcast-audio/${ep.id}`)).status === 404);
  await call(`/podcasts/${ep.id}/status`, { method: 'POST', token: t, body: { status: 'PUBLISHED' } });
  const list = (await call('/public/podcasts/en')).json;
  check('published episode is listed', list.length === 1 && list[0].title === 'The lake front, explained' && list[0].path === `/en/podcasts/${ep.slug}`);
  const ranged = await fetch(`${W}/api/v1/public/podcast-audio/${ep.id}`, { headers: { range: 'bytes=0-99' } });
  check('audio streams through the website with seeking (HTTP 206)', ranged.status === 206 && (await ranged.arrayBuffer()).byteLength === 100, String(ranged.status));
  const listHtml = await fetch(`${W}/en/podcasts`).then((r) => r.text());
  check('website podcast page lists the show and episode', listHtml.includes('City Talk') && listHtml.includes('The lake front, explained') && listHtml.includes('12:34'));
  const epHtml = await fetch(`${W}/en/podcasts/${ep.slug}`).then((r) => r.text());
  check('episode page has an audio player', epHtml.includes('data-testid="podcast-audio"') && epHtml.includes(`/api/v1/public/podcast-audio/${ep.id}`));
  check('header links to podcasts', listHtml.includes('href="/en/podcasts"'));
  for (let i = 0; i < 3; i++) await call(`/public/podcast-play/${ep.id}`, { method: 'POST' });
  check('plays are counted', (await call('/podcasts', { token: t })).json.find((e) => e.id === ep.id).playCount === 3);

  // ── Analytics: video, Shorts, podcast, ads ──
  const v = (await call('/videos', { method: 'POST', token: t, body: { language: 'en', title: 'Lake front walk-through', url: 'https://youtu.be/dQw4w9WgXcQ' } })).json;
  await call(`/videos/${v.id}/transitions`, { method: 'POST', token: t, body: { action: 'publish' } });
  const sh = (await call('/videos', { method: 'POST', token: t, body: { language: 'en', kind: 'SHORT', title: 'Lake in 30 seconds', url: 'https://youtu.be/dQw4w9WgXcQ' } })).json;
  await call(`/videos/${sh.id}/transitions`, { method: 'POST', token: t, body: { action: 'publish' } });
  for (let i = 0; i < 2; i++) await call(`/public/video-view/${v.id}`, { method: 'POST' });
  await call(`/public/video-view/${sh.id}`, { method: 'POST' });
  const adv = (await call('/advertisers', { method: 'POST', token: t, body: { companyName: 'Lakeview Homes' } })).json;
  const bk = (await call('/ad-bookings', { method: 'POST', token: t, body: { advertiserId: adv.id, channel: 'WEB', adType: 'WEBSITE_BANNER', webSlot: 'home-top-banner', webStartAt: new Date(Date.now() - 3600000).toISOString(), webEndAt: new Date(Date.now() + 86400000).toISOString(), flatRate: '1000.00', gstRatePercent: 18 } })).json.bookings?.[0];
  check('setup: website ad booking', !!bk?.id);
  for (let i = 0; i < 4; i++) await fetch(`${B}/public/analytics/ad`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA1 }, body: JSON.stringify({ bookingId: bk.id, type: 'view', language: 'en' }) });
  await fetch(`${B}/public/analytics/ad`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA1 }, body: JSON.stringify({ bookingId: bk.id, type: 'click', language: 'en' }) });
  await fetch(`${B}/public/analytics/ad`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'Googlebot/2.1' }, body: JSON.stringify({ bookingId: bk.id, type: 'view', language: 'en' }) });
  await fetch(`${B}/public/analytics/ad`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA1 }, body: JSON.stringify({ bookingId: '3f1c2b9e-1111-4aaa-8bbb-123456789abc', type: 'view', language: 'en' }) });
  const ov = (await call(`/analytics/overview?from=${today}&to=${today}&language=all`, { token: t })).json;
  const md = ov.media;
  check('analytics: video and Shorts views', md.totals.videoViews === 2 && md.totals.shortViews === 1 && md.videos[0].video.title === 'Lake front walk-through' && md.shorts[0].video.title === 'Lake in 30 seconds', JSON.stringify(md.totals));
  check('analytics: podcast plays', md.totals.podcastPlays === 3 && md.podcasts[0].episode.show === 'City Talk');
  const ad = md.ads.find((x) => x.bookingId === bk.id);
  check('analytics: ad views, clicks and click rate (bots and unknown bookings ignored)', md.totals.adViews === 4 && ad?.clicks === 1 && ad.ctr === 25 && ad.advertiser === 'Lakeview Homes', JSON.stringify(md.ads));
  const en = (await call(`/analytics/overview?from=${today}&to=${today}&language=en`, { token: t })).json.media.totals;
  const hi = (await call(`/analytics/overview?from=${today}&to=${today}&language=hi`, { token: t })).json.media.totals;
  check('analytics: English vs Hindi split', en.videoViews === 2 && en.podcastPlays === 3 && hi.videoViews === 0 && hi.podcastPlays === 0);

  for (const p of ['/polls', '/comments', '/podcasts']) check(`newsroom page ${p} loads`, (await fetch(`http://localhost:3001${p}`)).status === 200);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
