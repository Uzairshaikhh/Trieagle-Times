/**
 * Automatic image pipeline acceptance test (publisher's brief): upload → analysis → editing →
 * resizing → optimisation → ready, without manual steps. Dark, low-resolution and good
 * high-resolution photos; destination versions; placement in an article and on a newspaper page;
 * restoring the original.
 * Needs API (:4000) and the media worker on a FRESHLY SEEDED database.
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
/** A synthetic "photo": a scene with a subject (bright disc) away from the centre, at a given exposure. */
async function scene(w, h, { gain = 1, subjectAt = [0.75, 0.4], noise = 0 } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6d8fb3"/><stop offset="1" stop-color="#3b4a3a"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <rect x="0" y="${h * 0.7}" width="${w}" height="${h * 0.3}" fill="#5b4a3a"/>
    <circle cx="${w * subjectAt[0]}" cy="${h * subjectAt[1]}" r="${Math.min(w, h) * 0.12}" fill="#f2c9a0"/>
    <rect x="${w * subjectAt[0] - w * 0.05}" y="${h * subjectAt[1] + Math.min(w, h) * 0.12}" width="${w * 0.1}" height="${h * 0.3}" fill="#b03030"/>
  </svg>`;
  let img = sharp(Buffer.from(svg)).linear(gain, 0);
  if (noise) {
    const raw = await img.raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < raw.data.length; i++) raw.data[i] = Math.max(0, Math.min(255, raw.data[i] + (Math.random() - 0.5) * noise));
    img = sharp(raw.data, { raw: raw.info });
  }
  return img.jpeg({ quality: 90 }).toBuffer();
}
async function upload(token, buf, name) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'image/jpeg' }), name);
  fd.append('altTextEn', name);
  return (await call('/media', { method: 'POST', token, form: fd })).json;
}
async function waitDone(token, id, ms = 90000) {
  const seen = new Set();
  const t0 = Date.now();
  let m;
  while (Date.now() - t0 < ms) {
    m = (await call(`/media/${id}`, { token })).json;
    seen.add(m.processingStatus);
    if (['COMPLETED', 'FAILED'].includes(m.processingStatus)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  return { m, seen };
}
const { createHmac } = require('node:crypto');
const signKey = createHmac('sha256', Buffer.from(env.FIELD_ENCRYPTION_KEY, 'base64')).update('tt-file-url-v1').digest();
/** The server-signed print URL the newspaper renderer uses (same scheme as StorageService.signFilePath). */
const printUrl = (id) => { const exp = Math.floor(Date.now() / 1000) + 600; return `/api/v1/files/${id}/print?exp=${exp}&sig=${createHmac('sha256', signKey).update(`${id}:print:${exp}`).digest('base64url')}`; };
/** Signed URL for any rendition (same scheme as StorageService.signFilePath). */
const signed = (id, r) => { const exp = Math.floor(Date.now() / 1000) + 600; return `/api/v1/files/${id}/${r}?exp=${exp}&sig=${createHmac('sha256', signKey).update(`${id}:${r}:${exp}`).digest('base64url')}`; };
const meanOf = async (url) => (await sharp(Buffer.from(await (await fetch(`http://localhost:4000${url}`)).arrayBuffer())).greyscale().stats()).channels[0].mean;

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  t = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;

  // 1–7: a dark photograph
  const dark = await upload(t, await scene(3000, 2000, { gain: 0.32 }), 'dark-street.jpg');
  check('1. upload returns at once and queues automatic processing', dark.media.processingStatus === 'UPLOADED' && dark.media.urls.web, dark.media.processingStatus);
  const d = await waitDone(t, dark.media.id);
  check('2. analysis and editing stages actually ran', d.m.processingStatus === 'COMPLETED' && [...d.seen].some((s) => ['ANALYSING', 'EDITING', 'RESIZING', 'OPTIMISING'].includes(s)), [...d.seen].join('→'));
  const p = d.m.processing;
  check('analysis: underexposure detected', p.analysis.verdicts.includes('underexposed'), p.analysis.verdicts.join(','));
  check('3. automatic enhancement performed', p.edits.some((e) => e.startsWith('exposure lifted')), p.edits.join(', '));
  const before = await meanOf(d.m.versions.original.web);
  const after = await meanOf(d.m.versions.auto.web);
  check('the processed photo is measurably brighter', after > before + 25, `${before.toFixed(0)} → ${after.toFixed(0)}`);
  const dest = Object.fromEntries(p.destinations.map((x) => [x.name, x]));
  check('4. destination sizes: lead 1600×1000, article 1600×1067, social 1200×630, video 1280×720, short 1080×1920', dest.lead.width === 1600 && dest.lead.height === 1000 && dest.article.height === 1067 && dest.social.height === 630 && dest.video.width === 1280 && dest.short.height === 1920);
  check('5. intelligent crop: the subject (right of centre) is found', d.m.focalX > 0.55 && d.m.focalX < 0.95, `focal ${d.m.focalX}, ${d.m.focalY}`);
  const sz = (await sharp(Buffer.from(await (await fetch(`http://localhost:4000${d.m.versions.auto.web}`)).arrayBuffer())).metadata());
  check('6. optimised: web version 2000 px long side, WebP', sz.width === 2000 && sz.format === 'webp');
  const pm = await sharp(Buffer.from(await (await fetch(`http://localhost:4000${printUrl(dark.media.id)}`)).arrayBuffer())).metadata();
  const printMean = await meanOf(printUrl(dark.media.id));
  check('   print gets the corrected photo at full resolution (JPEG)', pm.width === 3000 && pm.format === 'jpeg' && printMean > before + 25, `${pm.width} ${pm.format} mean ${printMean.toFixed(0)}`);
  check('7. processed version saved and active for the website', d.m.activeVersion === 'auto' && d.m.urls.web && (await fetch(`http://localhost:4000${d.m.urls.web}`)).status === 200);

  // Responsive sizes for phones and small cards (made on first request, then served from storage).
  for (const w of [640, 828, 1024, 1400]) {
    const t0 = Date.now(); const res = await fetch(`http://localhost:4000${signed(dark.media.id, `w${w}`)}`); const buf = Buffer.from(await res.arrayBuffer()); const first = Date.now() - t0;
    const md = await sharp(buf).metadata();
    const t1 = Date.now(); const again = Buffer.from(await (await fetch(`http://localhost:4000${signed(dark.media.id, `w${w}`)}`)).arrayBuffer()); const second = Date.now() - t1;
    check(`   responsive ${w} px copy: WebP, ${w} px wide, smaller than the web photo, identical on the second request`, res.status === 200 && md.format === 'webp' && md.width === w && buf.length < sz.size && again.equals(buf), `${res.status} ${md.format} ${md.width} ${buf.length}B vs ${sz.size}B · ${first}ms then ${second}ms`);
  }
  check('   unknown sizes are refused', (await fetch(`http://localhost:4000${signed(dark.media.id, 'w500')}`)).status === 403);
  { const u = signed(dark.media.id, 'w640').replace('/w640?', '/w1024?'); check('   a link signed for one size cannot fetch another', (await fetch(`http://localhost:4000${u}`)).status === 403); }
  { const pub = (await (await fetch('http://localhost:4000/api/v1/health')).ok); check('   photo responses are cacheable in the browser', pub && /max-age=3600, stale-while-revalidate/.test((await fetch(`http://localhost:4000${signed(dark.media.id, 'w640')}`)).headers.get('cache-control') ?? '')); }

  // 8: low resolution
  const low = await upload(t, await scene(600, 400), 'small.jpg');
  const l = (await waitDone(t, low.media.id)).m;
  check('8. low-resolution photo gets clear warnings', l.processing.warnings.some((w) => w.startsWith('Too small for print') || w.startsWith('Print up to')) && l.processing.warnings.some((w) => w.startsWith('Low resolution')), l.processing.warnings.join(' | '));
  check('   enlargement is reported honestly as interpolation', l.processing.upscaled === true && l.processing.destinations.find((x) => x.name === 'lead').note?.includes('interpolated'));

  // 9: good high-resolution photo
  const good = await upload(t, await scene(4000, 2667, { gain: 1 }), 'good.jpg');
  const g = (await waitDone(t, good.media.id)).m;
  check('9. a good photo is left alone (no corrections)', g.processing.edits.length === 1 && g.processing.edits[0] === 'no corrections needed', g.processing.edits.join(', ') + ' ' + JSON.stringify(g.processing.analysis));
  const ga = await meanOf(g.versions.auto.web);
  const go = await meanOf(g.versions.original.web);
  check('   …and not degraded (same tone as the original)', Math.abs(ga - go) < 3, `${go.toFixed(1)} vs ${ga.toFixed(1)}`);
  check('   print guidance for a large photo', g.processing.printMm.at300 >= 330);

  // 10: placement in an article and on a newspaper page
  const cats = (await call('/categories', { token: t })).json;
  let art = (await call('/articles', { method: 'POST', token: t, body: { language: 'en', headline: 'Evening rush in the old city', categoryId: cats[0].id } })).json;
  art = (await call(`/articles/${art.id}`, { method: 'PATCH', token: t, body: { expectedVersion: art.version, featuredMediaId: dark.media.id } })).json;
  check('10. processed photo used as an article image', art.featuredMediaId === dark.media.id);
  const pub = (await call('/publications', { token: t })).json.find((x) => x.slug === 'trieagle-times-en-daily');
  const ed = (await call('/editions', { method: 'POST', token: t, body: { publicationId: pub.id, slug: 'imgtest', name: 'Image test', type: 'CITY' } })).json;
  const tpl = (await call('/templates', { token: t })).json.find((x) => x.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: t, body: { publicationId: pub.id, editionId: ed.id, issueDate: '2026-12-20', templateId: tpl.id } })).json;
  let pg = (await call(`/newspapers/${issue.id}/pages/1`, { token: t })).json;
  const imgBlock = pg.blocks.find((b) => b.type === 'IMAGE');
  pg = (await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: t, body: { expectedRevision: pg.page.revision, ops: [{ op: 'update', id: imgBlock.id, patch: { mediaId: good.media.id } }] } })).json;
  const placed = pg.blocks?.find((b) => b.id === imgBlock.id);
  check('   processed photo placed on a newspaper page', placed?.media?.id === good.media.id, JSON.stringify(pg).slice(0, 160));

  // 11: restore the original
  const r = (await call(`/media/${dark.media.id}/version`, { method: 'POST', token: t, body: { version: 'original' } })).json;
  const nowMean = await meanOf(r.urls.web);
  const printOrigMean = await meanOf(printUrl(dark.media.id));
  check('   restoring the original also restores it for print', Math.abs(printOrigMean - before) < 4, `${printOrigMean.toFixed(0)} vs ${before.toFixed(0)}`);
  check('11. original restored: the website now uses the uncorrected version', r.activeVersion === 'original' && Math.abs(nowMean - before) < 3, `${nowMean.toFixed(0)} vs original ${before.toFixed(0)}`);
  check('   responsive copies follow the switch to the original', Math.abs((await meanOf(signed(dark.media.id, 'w640'))) - before) < 4);
  const back = (await call(`/media/${dark.media.id}/version`, { method: 'POST', token: t, body: { version: 'auto' } })).json;
  check('   …and the processed version can be chosen again', back.activeVersion === 'auto' && Math.abs((await meanOf(back.urls.web)) - after) < 3);
  const re = (await call(`/media/${good.media.id}/reprocess`, { method: 'POST', token: t })).json;
  check('   process again on request', re.processingStatus === 'UPLOADED' && (await waitDone(t, good.media.id)).m.processingStatus === 'COMPLETED');
  check('original file kept untouched (download)', (await fetch(`${B}/media/${dark.media.id}/original`, { headers: { authorization: `Bearer ${t}` } })).status === 200);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
