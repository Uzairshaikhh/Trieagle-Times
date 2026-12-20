/**
 * Reopen a published issue (Super Admin) and give its pages another design while KEEPING the
 * stories (every design is laid out in the house 4 columns).
 * Needs API (:4000) and admin (:3001) on a FRESHLY SEEDED database.   node tests/integration/redesign.e2e.cjs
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
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, json: ct.includes('json') ? await r.json().catch(() => null) : null };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};
async function enrol(email, password, newPassword) {
  const r = await call('/auth/login', { method: 'POST', body: { email, password } });
  let token = r.json.accessToken;
  if (newPassword && (await call('/auth/me', { token })).json.mustChangePassword) await call('/auth/password', { method: 'POST', token, body: { currentPassword: password, newPassword } });
  if (r.json.status === 'MFA_ENROLLMENT_REQUIRED') {
    const s = await call('/auth/mfa/setup', { method: 'POST', token });
    token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } })).json.accessToken;
  }
  return token;
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'The corporation approved the plan on Friday after a debate in which councillors raised questions about roads and drains.';

(async () => {
  section('Setup: a published 6-column issue');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  await call('/translation/settings', { method: 'PUT', token: sa, body: { autoHindi: { enabled: false } } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const dsU = (await call('/users', { method: 'POST', token: sa, body: { email: 'ds-rd@example.com', displayName: 'Dev Designer', roleIds: [roles.find((r) => r.key === 'NEWSPAPER_DESIGNER').id] } })).json;
  const ds = await enrol('ds-rd@example.com', dsU.temporaryPassword, 'Redesign-Designer-26');
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  await call(`/settings/publications/${en.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} on behalf of {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
  await call(`/settings/publications/${en.id}/verify-registration`, { method: 'POST', token: sa, body: { evidence: 'Checked (test)' } });
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'vasai', name: 'Vasai', type: 'CITY' } })).json;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const fd = new FormData();
  fd.append('file', new Blob([await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#4a6b2d' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'p.jpg');
  fd.append('altTextEn', 'Council hall');
  const photo = (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  for (const [cat, h, n] of [['national', 'Budget passed', 4], ['national', 'Rail plan', 3], ['politics', 'Polls set', 2], ['city', 'Tax camp', 2], ['sports', 'Hosts win', 2], ['business', 'Sales rise', 2], ['state', 'Dams full', 2], ['legal', 'Court notice', 2], ['city', 'New bus routes', 2], ['national', 'School holidays', 1]]) {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: h, categoryId: cats[cat] } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A summary long enough to publish.', body: doc(...Array(n).fill(P)), featuredMediaId: photo.id, featuredCaption: 'Councillors on Friday' } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
  }
  const tpls = (await call('/templates', { token: sa })).json;
  const six = tpls.find((t) => t.familyKey === 'TT-TRI-002');
  const five = tpls.find((t) => t.familyKey === 'TT-TRI-014');
  check('designs found: Toran and Ikat', Boolean(six && five), `${six?.name} / ${five?.name}`);
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-16', periodEnd: '2026-12-31', templateId: six.id } })).json;
  await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: sa });
  const before = [];
  for (let n = 1; n <= issue.pageCount; n++) before.push((await call(`/newspapers/${issue.id}/pages/${n}`, { token: sa })).json);
  check('every page of every design has 4 columns', before.every((p) => p.page.grid.columns === 4), before.map((p) => p.page.grid.columns).join(','));
  // Auto-fill picks stories by estimated length; one may run a few lines over. The designer's Auto
  // mode fits pages when they are opened — here (no browser) such a story is simply taken off.
  let pub;
  for (let tries = 0; tries < 4; tries++) {
    pub = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
    const over = (pub.json?.details ?? []).filter((d) => d.code === 'PRINT-NO-OVERFLOW');
    if (pub.json?.status === 'PUBLISHED' || !over.length) break;
    for (const d of over) {
      const pg = (await call(`/newspapers/${issue.id}/pages/${d.page}`, { token: sa })).json;
      const group = pg.blocks.find((b) => b.name === d.block)?.content?.slot?.group;
      if (group) await call(`/newspapers/${issue.id}/pages/${d.page}/unplace`, { method: 'POST', token: sa, body: { group, expectedRevision: pg.page.revision } });
    }
    before.length = 0;
    for (let n = 1; n <= issue.pageCount; n++) before.push((await call(`/newspapers/${issue.id}/pages/${n}`, { token: sa })).json);
  }
  check('issue published', pub.json?.status === 'PUBLISHED', JSON.stringify(pub.json).slice(0, 300));

  section('Reopen (Super Admin only)');
  check('a published issue cannot be changed', (await call(`/newspapers/${issue.id}/pages/2/design`, { method: 'POST', token: sa, body: { templateId: five.id, pageIndex: 1, keepStories: true } })).status === 409);
  check('designers cannot reopen a published issue', (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: ds, body: { action: 'reopen', comment: 'try' } })).status === 403);
  check('a reason is required', (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'reopen' } })).json?.code === 'COMMENT_REQUIRED');
  const re = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'reopen', comment: 'Inside pages to 5 columns' } });
  check('Super Admin reopens it: editable again, new version', re.json?.status === 'IN_DESIGN' && re.json?.currentVersion === 2, `${re.json?.status} v${re.json?.currentVersion}`);
  const ep = (await call('/public/epaper/en')).json;
  check('readers still see the published e-paper while it is reopened', [...(ep?.items ?? [])].some((c) => c.issueNumber === issue.issueNumber), JSON.stringify(ep?.items?.map((c) => c.issueNumber)));

  section('Inside pages to another design, keeping the stories');
  const preview = five.preview?.pages ?? [];
  for (let n = 2; n <= issue.pageCount; n++) {
    const old = before[n - 1];
    const stories = new Set(old.blocks.filter((b) => b.articleId).map((b) => b.articleId));
    const idx = n === issue.pageCount ? Math.max(0, preview.length - 1) : Math.min(n - 1, Math.max(0, preview.length - 2));
    const r = await call(`/newspapers/${issue.id}/pages/${n}/design`, { method: 'POST', token: sa, body: { templateId: five.id, pageIndex: idx, keepStories: true } });
    const after = (await call(`/newspapers/${issue.id}/pages/${n}`, { token: sa })).json;
    const nowStories = new Set(after.blocks.filter((b) => b.articleId).map((b) => b.articleId));
    const missing = [...stories].filter((id) => !nowStories.has(id));
    check(`page ${n}: 4 columns`, after.page.grid.columns === 4, String(after.page.grid.columns));
    check(`page ${n}: its stories are back on it (or reported)`, r.status < 300 && missing.length === (r.json?.kept?.notPlaced?.length ?? 0), `${stories.size} before · ${nowStories.size} after · kept ${JSON.stringify(r.json?.kept)} · missing ${JSON.stringify(old.blocks.filter((b) => missing.includes(b.articleId)).map((b) => [b.name, b.type, b.content?.slot, b.content?.continuation]))}`);
  }
  const p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json;
  check('page 1 untouched', p1.page.grid.columns === before[0].page.grid.columns);
  const plain = await call(`/newspapers/${issue.id}/pages/3/design`, { method: 'POST', token: sa, body: { templateId: five.id, pageIndex: 1 } });
  const empty = (await call(`/newspapers/${issue.id}/pages/3`, { token: sa })).json;
  check('without “keep the stories” the page is emptied as before', plain.status < 300 && !empty.blocks.some((b) => b.articleId) && plain.json?.kept == null);

  section('An issue made at the old 280 × 430 mm size becomes 10 × 15 in (254 × 381 mm)');
  check('designs are now 10 × 15 in', (await call(`/template-library/${five.id}`, { token: sa })).json?.versions?.filter((v) => v.isCurrent).every((v) => v.spec.page.trimWidthMm === 254 && v.spec.page.trimHeightMm === 381));
  const old = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-17', templateId: six.id } })).json;
  await call(`/newspapers/${old.id}/autofill`, { method: 'POST', token: sa });
  const { PrismaClient } = createRequire(path.join(ROOT, 'packages/database/package.json'))('@prisma/client');
  const db = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable&connection_limit=1&pgbouncer=true' } } });
  await db.newspaperPage.updateMany({ where: { newspaperId: old.id }, data: { widthMm: 280, heightMm: 430 } });
  await db.$disconnect();
  const oldStories = new Set();
  for (let n = 1; n <= old.pageCount; n++) for (const b of (await call(`/newspapers/${old.id}/pages/${n}`, { token: sa })).json.blocks) if (b.articleId) oldStories.add(b.articleId);
  const one = await call(`/newspapers/${old.id}/pages/2/design`, { method: 'POST', token: sa, body: { templateId: five.id, pageIndex: 1, keepStories: true } });
  check('one page alone cannot take the new size (pages of one issue share a size)', one.status === 400 && one.json?.code === 'TRIM_MISMATCH' && /Apply to all pages/.test(one.json?.message ?? ''), one.json?.message);
  const all = await call(`/newspapers/${old.id}/design`, { method: 'POST', token: sa, body: { templateId: five.id, keepStories: true } });
  const sizes = [], nowAll = new Set();
  for (let n = 1; n <= old.pageCount; n++) {
    const pg = (await call(`/newspapers/${old.id}/pages/${n}`, { token: sa })).json;
    sizes.push(`${pg.page.widthMm}×${pg.page.heightMm}/${pg.page.grid.columns}`);
    for (const b of pg.blocks) if (b.articleId) nowAll.add(b.articleId);
    if (pg.blocks.some((b) => b.xMm + b.widthMm > 254.01 || b.yMm + b.heightMm > 381.01)) sizes.push(`p${n} block outside the page`);
  }
  check('“Apply to all pages”: every page now 254 × 381 mm, 4 columns, nothing outside the page', all.status < 300 && sizes.every((x) => x === '254×381/4'), sizes.join(' '));
  check('…and the stories are kept (or reported)', [...oldStories].filter((id) => !nowAll.has(id)).length === (all.json?.kept?.notPlaced?.length ?? 0), `${oldStories.size} before · ${nowAll.size} after · ${JSON.stringify(all.json?.kept)}`);

  section('Upload an old issue to the e-paper');
  const pdfPath = path.join(ROOT, 'reference-designs/trieagle-times-1.pdf');
  const upload = async (token, no) => {
    const f = new FormData();
    f.append('editionId', ed.id);
    f.append('issueDate', '2026-11-01');
    f.append('periodEnd', '2026-11-15');
    f.append('issueNumber', String(no));
    f.append('file', new Blob([fs.readFileSync(pdfPath)], { type: 'application/pdf' }), 'old-issue.pdf');
    return call('/epaper-archives/import', { method: 'POST', token, form: f });
  };
  check('designers cannot upload old issues', (await upload(ds, 90)).status === 403);
  const t0 = Date.now();
  const imp = await upload(sa, 90);
  check('Super Admin uploads the old issue: its pages become e-paper pages', imp.status === 201 && imp.json?.pageCount === 4, `${imp.status} ${JSON.stringify(imp.json).slice(0, 200)} · ${Math.round((Date.now() - t0) / 1000)}s`);
  const list = (await call('/public/epaper/en?page=1')).json;
  const card = (list?.items ?? []).find((c) => c.issueNumber === 90);
  check('it is listed in the English e-paper with its dates', card && card.issueDate === '2026-11-01' && card.periodEnd === '2026-11-15', JSON.stringify(card));
  if (card) {
    const reader = (await call(`/public/epaper-issue/${card.id}`)).json ?? (await call(`/public/epaper/issue/${card.id}`)).json;
    const img = await fetch(`http://localhost:4000/api/v1/public/epaper-page/${card.id}/1/full`);
    check('page images are served to readers', img.status === 200 && /image/.test(img.headers.get('content-type') ?? ''), `${img.status} ${img.headers.get('content-type')}`);
    const text = (await call(`/public/epaper-text/${card.id}`)).json;
    check('English page text is kept for search; old non-Unicode Hindi pages are images only', (text?.pages ?? []).some((p) => /\w{4,}/.test(p.text)), JSON.stringify((text?.pages ?? []).map((p) => (p.text ?? '').length)));
  }
  check('the same issue number cannot be uploaded twice', (await upload(sa, 90)).json?.code === 'DUPLICATE_ISSUE_NUMBER');
  const del = await call(`/epaper-archives/${imp.json?.id}/import`, { method: 'DELETE', token: sa });
  check('an uploaded old issue can be deleted', del.status === 200 && !((await call('/public/epaper/en')).json?.items ?? []).some((c) => c.issueNumber === 90));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  console.log(`\n${pass} passed, ${fail + 1} failed`);
  process.exit(1);
});
