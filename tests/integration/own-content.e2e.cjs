/**
 * Own content on the page: a Normal Admin writes a story straight into a story slot, uploads
 * the photo there, adds the paper's own advertisement (no booking), and submits; the Super
 * Admin publishes. No Article, Media Library visit or Ad Booking is needed.
 * Needs API (:4000) + admin (:3001) on a FRESHLY SEEDED database, and Chrome (preflight).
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
const section = (s) => console.log(`\n── ${s}`);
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
async function upload(token, buf, name, type) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  fd.append('altTextEn', 'Uploaded on the page (test)');
  return (await call('/media', { method: 'POST', token, form: fd })).json?.media;
}

(async () => {
  section('Setup');
  let sa = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: await code(S) } })).json.accessToken;
  const perms = ['issues.read', 'issues.create', 'issues.update', 'issues.submit', 'designer.use', 'media.read', 'media.upload', 'templates.read', 'editions.read', 'compliance.read'];
  const made = (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'desk@example.com', displayName: 'Desk Admin', permissions: perms } })).json;
  let na = (await call('/auth/login', { method: 'POST', body: { email: 'desk@example.com', password: made.temporaryPassword, panel: 'admin' } })).json.accessToken;
  await call('/auth/password', { method: 'POST', token: na, body: { currentPassword: made.temporaryPassword, newPassword: 'Desk-Admin-Password-2026!' } });
  na = (await call('/auth/login', { method: 'POST', body: { email: 'desk@example.com', password: 'Desk-Admin-Password-2026!', panel: 'admin' } })).json.accessToken;
  const NS = (await call('/auth/mfa/setup', { method: 'POST', token: na })).json.secret;
  na = (await call('/auth/mfa/enable', { method: 'POST', token: na, body: { code: await code(NS) } })).json.accessToken;
  const en = (await call('/publications', { token: sa })).json.find((p) => p.slug === 'trieagle-times-en-daily');
  await call(`/settings/publications/${en.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} for {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
  await call(`/settings/publications/${en.id}/verify-registration`, { method: 'POST', token: sa, body: { evidence: 'Checked against the registration certificate (test)' } });
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'kalyan', name: 'Kalyan', type: 'CITY' } })).json;
  const tpl = (await call('/templates', { token: na })).json.find((t) => t.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: na, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-08', templateId: tpl.id } })).json;
  check('Normal Admin creates the issue', Boolean(issue?.id), JSON.stringify(issue).slice(0, 160));

  section('Write a story on the page');
  let p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: na })).json;
  const lead = p1.blocks.find((b) => b.content?.slot?.kind === 'lead')?.content.slot.group;
  const photo = await upload(na, await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#3b5d7a' } }).jpeg().toBuffer(), 'my-photo.jpg', 'image/jpeg');
  check('photo uploaded by the Normal Admin', Boolean(photo?.id));
  let r = await call(`/newspapers/${issue.id}/pages/1/write`, { method: 'POST', token: na, body: { group: lead, expectedRevision: p1.page.revision } });
  check('an empty story is refused', r.json?.code === 'EMPTY_STORY');
  r = await call(`/newspapers/${issue.id}/pages/1/write`, { method: 'POST', token: na, body: { group: lead, expectedRevision: p1.page.revision, headline: 'Ward offices open on Saturdays', mediaId: '00000000-0000-4000-8000-000000000000' } });
  check('an unknown photo is refused', r.json?.code === 'INVALID_MEDIA');
  const body = 'Residents can now pay property tax at ward offices on Saturdays, the civic body said on Monday.\n\nThe offices will stay open from 10 am to 2 pm.\n## Online option\nPayments can also be made on the civic portal.';
  r = await call(`/newspapers/${issue.id}/pages/1/write`, { method: 'POST', token: na, body: { group: lead, expectedRevision: p1.page.revision, headline: 'Ward offices open on Saturdays', kicker: 'Civic', byline: 'Staff Reporter', body, mediaId: photo.id, caption: 'A ward office in Kalyan (test photo).' } });
  p1 = r.json;
  const g = p1.blocks.filter((b) => b.content?.slot?.group === lead);
  const flow = g.find((b) => b.type === 'TEXT_FLOW' && b.content?.paragraphs?.length);
  check('headline written on the page', g.some((b) => b.type === 'HEADLINE' && b.content.text === 'Ward offices open on Saturdays'), r.status + ' ' + JSON.stringify(r.json).slice(0, 160));
  check('story text split into paragraphs, crosshead kept', flow?.content.paragraphs.length === 4 && flow.content.paragraphs[2].kind === 'h' && flow.content.paragraphs[2].text === 'Online option');
  check('photo placed in the slot', g.some((b) => b.type === 'IMAGE' && b.media?.id === photo.id));
  check('no Article involved', g.every((b) => !b.articleId));

  section('Own advertisement');
  let adPage = null, zone = null;
  for (let n = 1; n <= issue.pageCount && !zone; n++) {
    const pg = (await call(`/newspapers/${issue.id}/pages/${n}`, { token: na })).json;
    zone = pg.blocks.find((b) => b.type === 'AD_ZONE');
    if (zone) adPage = pg;
  }
  if (!zone) {
    adPage = (await call(`/newspapers/${issue.id}/pages/2`, { token: na })).json;
    adPage = (await call(`/newspapers/${issue.id}/pages/2`, { method: 'PATCH', token: na, body: { expectedRevision: adPage.page.revision, ops: [{ op: 'create', type: 'AD_ZONE', name: 'own-ad-1', xMm: 20, yMm: 300, widthMm: 120, heightMm: 60 }] } })).json;
    zone = adPage.blocks.find((b) => b.name === 'own-ad-1');
  }
  check('an advertisement space is available (template or added)', Boolean(zone), JSON.stringify(adPage).slice(0, 160));
  const adSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1200"><rect width="100%" height="100%" fill="#7a1f1f"/><text x="1200" y="650" text-anchor="middle" font-family="Arial" font-size="140" fill="#fff">SHARMA JEWELLERS (test)</text></svg>';
  const adImg = await upload(na, await sharp(Buffer.from(adSvg)).png().toBuffer(), 'my-ad.png', 'image/png');
  r = await call(`/newspapers/${issue.id}/own-ads/place`, { method: 'POST', token: na, body: { blockId: zone.id, mediaId: adImg.id, advertiser: 'S' } });
  check('advertiser name is required', r.status === 400);
  r = await call(`/newspapers/${issue.id}/own-ads/place`, { method: 'POST', token: na, body: { blockId: zone.id, mediaId: adImg.id, advertiser: 'Sharma Jewellers' } });
  check('own advertisement placed without a booking', r.json?.ok === true, JSON.stringify(r.json).slice(0, 160));
  let pg = (await call(`/newspapers/${issue.id}/pages/${adPage.page.pageNumber}`, { token: na })).json;
  let z = pg.blocks.find((b) => b.id === zone.id);
  check('it carries the image, the advertiser and the ADVERTISEMENT label', z.media?.id === adImg.id && z.content.props.advertiser === 'Sharma Jewellers' && z.content.props.label === 'ADVERTISEMENT');
  r = await call(`/newspapers/${issue.id}/print-ads/unplace`, { method: 'POST', token: na, body: { blockId: zone.id } });
  pg = (await call(`/newspapers/${issue.id}/pages/${adPage.page.pageNumber}`, { token: na })).json;
  check('own advertisement can be removed', r.json?.ok === true && !pg.blocks.find((b) => b.id === zone.id).media);
  await call(`/newspapers/${issue.id}/own-ads/place`, { method: 'POST', token: na, body: { blockId: zone.id, mediaId: adImg.id, advertiser: 'Sharma Jewellers' } });

  section('Own text in a free text frame');
  let p2 = (await call(`/newspapers/${issue.id}/pages/2`, { token: na })).json;
  p2 = (await call(`/newspapers/${issue.id}/pages/2`, { method: 'PATCH', token: na, body: { expectedRevision: p2.page.revision, ops: [{ op: 'create', tempId: 't1', type: 'TEXT_FLOW', name: 'my-note', xMm: 20, yMm: 60, widthMm: 80, heightMm: 60, styleKey: 'bodyText' }] } })).json;
  const note = p2.blocks.find((b) => b.name === 'my-note');
  p2 = (await call(`/newspapers/${issue.id}/pages/2`, { method: 'PATCH', token: na, body: { expectedRevision: p2.page.revision, ops: [{ op: 'update', id: note.id, patch: { content: { paragraphs: [{ text: 'A note typed straight into a text frame.', kind: 'p' }] } } }] } })).json;
  check('text typed into a free text frame is kept', p2.blocks.find((b) => b.id === note.id)?.content?.paragraphs?.[0]?.text === 'A note typed straight into a text frame.');

  section('Auto-fill never overwrites own content');
  await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: na });
  p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: na })).json;
  check('written story still on the page after auto-fill', p1.blocks.some((b) => b.type === 'HEADLINE' && b.content?.text === 'Ward offices open on Saturdays'));

  section('Submit and publish');
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'submit' } });
  check('Normal Admin submits (preflight passes)', r.json?.status === 'PENDING_APPROVAL', JSON.stringify(r.json).slice(0, 400));
  const rep = r.json?.compliance?.id ? (await call(`/compliance/reports/${r.json.compliance.id}`, { token: sa })).json : null;
  const adRule = rep?.results?.find((x) => x.ruleKey === 'AD-IDENTIFIED');
  check('compliance: own advertisement counts as labelled', adRule?.outcome === 'PASS', JSON.stringify(adRule ?? rep?.results?.map((x) => x.ruleKey)).slice(0, 300));
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'approve_publish' } });
  check('Normal Admin cannot publish', r.status === 403 || r.status === 400);
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('Super Admin publishes', r.json?.status === 'PUBLISHED', JSON.stringify(r.json).slice(0, 300));
  const list = await fetch(`${B}/public/epaper/en`).then((x) => x.json()).catch(() => null);
  const arch = [...(list?.latest ?? []), ...(list?.items ?? [])][0];
  const txt = arch ? await fetch(`${B}/public/epaper-text/${arch.id}`).then((x) => x.json()).catch(() => null) : null;
  check('the written story is in the free e-paper (text version)', JSON.stringify(txt ?? '').includes('Ward offices open on Saturdays') && JSON.stringify(txt).includes('Online option'));
  const audit = JSON.stringify((await call('/audit?pageSize=100', { token: sa })).json);
  check('audit: story written, own advertisement placed', audit.includes('issue.story.write') && audit.includes('issue.ad.own.place'));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
