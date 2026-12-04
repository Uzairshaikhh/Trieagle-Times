/**
 * Media library: folders, organisation fields and filters, bulk move, usage tracking (article
 * embeds, featured images, galleries, video thumbnails), deletion protection, replace in place,
 * audio uploads; plus the Opinion homepage section.
 * Needs API (:4000) on a FRESHLY SEEDED database.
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
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token, form } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const img = (color, w = 1600, h = 1000) => sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer();
async function upload(token, buf, name, type, meta = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  for (const [k, v] of Object.entries(meta)) fd.append(k, v);
  return call('/media', { method: 'POST', token, form: fd });
}

(async () => {
  let token = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token })).json.secret;
  token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: authenticator.generate(S) } })).json.accessToken;
  const cats = (await call('/categories', { token })).json;

  // Folders
  const photos = (await call('/media/folders', { method: 'POST', token, body: { name: 'Photos 2026' } })).json;
  const sub = (await call('/media/folders', { method: 'POST', token, body: { name: 'Monsoon', parentId: photos.id } })).json;
  check('folders and a sub-folder created', photos.id && sub.parentId === photos.id);
  check('duplicate folder names refused in the same place', (await call('/media/folders', { method: 'POST', token, body: { name: 'Photos 2026' } })).json?.code === 'FOLDER_EXISTS');

  // Uploads with organisation fields
  const a = (await upload(token, await img('#2d4a6b'), 'rain.jpg', 'image/jpeg', { folderId: sub.id, tags: 'monsoon, rain, monsoon', language: 'en', altTextEn: 'Rain over the city' })).json.media;
  check('upload straight into a folder with tags (de-duplicated) and language', a.folderId === sub.id && a.tags.join(',') === 'monsoon,rain' && a.language === 'en' && a.assetType === 'PHOTO', JSON.stringify({ f: a.folderId, t: a.tags, l: a.language, at: a.assetType }));
  const b = (await upload(token, await img('#7a1f1f'), 'chart.jpg', 'image/jpeg', { altTextEn: 'Rainfall chart' })).json.media;
  await call(`/media/${b.id}`, { method: 'PATCH', token, body: { assetType: 'INFOGRAPHIC', categoryId: cats[0].id, language: 'hi', tags: ['data'] } });
  check('filter by folder', (await call(`/media?folder=${sub.id}`, { token })).json.items.map((m) => m.id).join() === a.id);
  check('filter by "no folder"', (await call('/media?folder=none', { token })).json.items.some((m) => m.id === b.id));
  check('filter by asset type', (await call('/media?assetType=INFOGRAPHIC', { token })).json.items.map((m) => m.id).join() === b.id);
  check('filter by tag', (await call('/media?tag=rain', { token })).json.items.map((m) => m.id).join() === a.id);
  check('filter by language', (await call('/media?language=hi', { token })).json.items.map((m) => m.id).join() === b.id);
  const today = new Date().toISOString().slice(0, 10);
  check('filter by date range', (await call(`/media?from=${today}&to=${today}`, { token })).json.total >= 2 && (await call('/media?to=2020-01-01', { token })).json.total === 0);
  const moved = (await call('/media/move', { method: 'POST', token, body: { ids: [a.id, b.id], folderId: photos.id } })).json;
  check('bulk move to a folder', moved.moved === 2 && (await call(`/media?folder=${photos.id}`, { token })).json.total === 2);
  const tree = (await call('/media/folders', { token })).json;
  check('folder list shows counts', tree.find((x) => x.id === photos.id)?.count === 2 && tree.find((x) => x.id === sub.id)?.count === 0);

  // Audio
  const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.from([4, 0, 0, 0, 0, 0, 0]), Buffer.alloc(4000, 0x55)]);
  const au = await upload(token, mp3, 'interview.mp3', 'audio/mpeg');
  check('audio upload accepted (MP3 by content) and typed as audio', au.json?.media?.kind === 'AUDIO' && au.json.media.assetType === 'AUDIO' && au.json.media.urls.audio, JSON.stringify(au.json).slice(0, 120));
  const ar = await fetch(`http://localhost:4000${au.json.media.urls.audio}`);
  check('audio plays through a signed link', ar.status === 200 && (ar.headers.get('content-type') ?? '').startsWith('audio/'));
  check('renamed non-media file still refused', (await upload(token, Buffer.from('MZ' + 'x'.repeat(500)), 'track.mp3', 'audio/mpeg')).json?.code === 'UNSUPPORTED_TYPE');

  // Usage tracking and deletion protection
  const fresh = (await upload(token, await img('#335533'), 'unused.jpg', 'image/jpeg', { altTextEn: 'Unused' })).json.media;
  check('unused file: nothing listed', (await call(`/media/${fresh.id}/usage`, { token })).json.total === 0);
  let art = (await call('/articles', { method: 'POST', token, body: { language: 'en', headline: 'Rain plan in pictures', categoryId: cats[0].id } })).json;
  art = (await call(`/articles/${art.id}`, { method: 'PATCH', token, body: { expectedVersion: art.version, featuredMediaId: b.id, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Text.' }] }, { type: 'image', attrs: { mediaId: a.id, caption: 'Rain' } }] } } })).json;
  const g = (await call('/galleries', { method: 'POST', token, body: { language: 'en', kind: 'GALLERY', title: 'Monsoon gallery' } })).json;
  await call(`/galleries/${g.id}/items`, { method: 'PUT', token, body: { items: [{ mediaId: fresh.id, caption: 'Flooded street' }] } });
  let u = (await call(`/media/${a.id}/usage`, { token })).json;
  check('usage: image embedded in an article body', u.articles.some((x) => x.id === art.id && x.how === 'in the story'), JSON.stringify(u).slice(0, 200));
  u = (await call(`/media/${b.id}/usage`, { token })).json;
  check('usage: featured image', u.articles.some((x) => x.id === art.id && x.how === 'featured image'));
  u = (await call(`/media/${fresh.id}/usage`, { token })).json;
  check('usage: gallery photo', u.galleries.some((x) => x.id === g.id), JSON.stringify(u).slice(0, 160));
  let r = await call(`/media/${a.id}`, { method: 'DELETE', token });
  check('a file used in a story cannot be deleted', r.status === 409 && r.json.code === 'MEDIA_IN_USE' && r.json.details.total >= 1);

  // Replace in place
  const fd = new FormData();
  fd.append('file', new Blob([await img('#c60202', 2400, 1600)], { type: 'image/jpeg' }), 'rain-v2.jpg');
  r = await call(`/media/${a.id}/replace`, { method: 'POST', token, form: fd });
  check('replace keeps the same id with the new file', r.json?.id === a.id && r.json.widthPx === 2400 && r.json.originalName === 'rain-v2.jpg', JSON.stringify(r.json).slice(0, 160));
  const fd2 = new FormData();
  fd2.append('file', new Blob([mp3], { type: 'audio/mpeg' }), 'x.mp3');
  check('replace refuses a different kind of file', (await call(`/media/${a.id}/replace`, { method: 'POST', token, form: fd2 })).json?.code === 'KIND_MISMATCH');
  const thumb = await fetch(`http://localhost:4000${r.json.urls.thumb}`);
  check('new renditions served after replace', thumb.status === 200);

  // Deleting a folder keeps its files
  await call(`/media/folders/${photos.id}`, { method: 'DELETE', token });
  check('deleting a folder keeps the files (moved to “No folder”)', (await call(`/media/${a.id}`, { token })).json.folderId === null && (await call('/media/folders', { token })).json.length === 0);

  // Opinion section on the homepage
  const op = cats.find((c) => c.slug === 'opinion');
  await call('/settings/editorial', { method: 'PUT', token, body: { allowSelfApproval: true } });
  let oa = (await call('/articles', { method: 'POST', token, body: { language: 'en', headline: 'Why the city needs a drainage plan', categoryId: op.id } })).json;
  oa = (await call(`/articles/${oa.id}`, { method: 'PATCH', token, body: { expectedVersion: oa.version, summary: 'A columnist argues for long-term planning.', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Every monsoon the same streets flood, and every year the city promises a plan that never quite arrives. It is time to treat drainage as infrastructure that needs a long-term budget, not an annual emergency.' }] }] } } })).json;
  for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${oa.id}/transitions`, { method: 'POST', token, body: { action } });
  const home = (await call('/public/home/en')).json;
  const sec = home.sections.find((s) => s.type === 'OPINION');
  check('homepage has an Opinion section with the column', sec && sec.items.some((i) => i.headline === 'Why the city needs a drainage plan'), JSON.stringify(home.sections.map((s) => s.type)));
  check('no newsletter section exists', !home.sections.some((s) => s.type === 'NEWSLETTER'));
  check('Shorts rail links to the Shorts player', !home.sections.some((s) => s.type === 'SHORT_VIDEOS') || home.sections.find((s) => s.type === 'SHORT_VIDEOS').viewAll === '/en/shorts');

  const audit = JSON.stringify((await call('/audit?action=media.&pageSize=100', { token })).json);
  check('audit: folder, move, replace', ['media.folder.create', 'media.move', 'media.replace', 'media.folder.delete'].every((x) => audit.includes(x)));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
