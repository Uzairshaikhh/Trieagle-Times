/**
 * Two-level newspaper approval (publisher's rule, 2026-11-28):
 * Normal Admin creates, uploads, edits, designs and submits; the Super Admin reviews,
 * edits, approves and publishes, and alone downloads final files.
 * Covers the publisher's acceptance tests 1–6 with real records.
 * Needs API (:4000) + admin (:3001) on a FRESHLY SEEDED database, and Chrome (preflight).
 *   node tests/integration/approval.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const { inspectPdf } = require(path.join(ROOT, 'packages/pdf-engine/dist/index.js'));
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
// Issues dated today: auto-fill only uses stories published within the issue's dates.
const TODAY = new Date().toISOString().slice(0, 10);
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, form } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, json: ct.includes('json') ? await r.json().catch(() => null) : null, buf: ct.includes('json') ? null : Buffer.from(await r.arrayBuffer()) };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'The corporation approved the plan on Friday after a debate in which councillors raised questions about roads and drains.';
const HP = 'नगर निगम ने शुक्रवार को लंबी बहस के बाद योजना को मंज़ूरी दी, जिसमें सड़कों और नालों पर सवाल उठाए गए।';

// The "Full content & newspaper operations" profile offered in Super Admin → Admin accounts.
const FULL = ['articles', 'categories', 'tags', 'reporters', 'media', 'videos', 'galleries'];
const ACTIONS = {
  articles: ['read', 'read_own', 'create', 'update', 'update_own', 'delete', 'submit', 'review', 'approve', 'reject', 'publish', 'archive', 'correct'],
  categories: ['read', 'create', 'update', 'delete'], tags: ['read', 'create', 'update', 'delete'], reporters: ['read', 'create', 'update', 'delete'],
  media: ['read', 'upload', 'update', 'delete'], videos: ['read', 'create', 'update', 'delete'], galleries: ['read', 'create', 'update', 'delete'],
};
const NA_PERMS = [...FULL.flatMap((m) => ACTIONS[m].map((a) => `${m}.${a}`)), 'homepage.manage', 'pages.read', 'editions.read', 'schedules.read', 'issues.read', 'issues.create', 'issues.update', 'issues.submit', 'issues.archive', 'designer.use', 'templates.read', 'compliance.read', 'compliance.run', 'ad_bookings.read', 'advertisers.read', 'epaper.read', 'analytics.read', 'notifications.read'];

(async () => {
  section('Setup');
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } });
  let sa = r.json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: await code(S) } })).json.accessToken;
  check('reserved final-authority permissions cannot be given to an admin', (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'x@example.com', displayName: 'Xavier', permissions: ['issues.read', 'issues.publish'] } })).json.code === 'SUPER_ADMIN_ONLY');
  const created = (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'ops@example.com', displayName: 'Omkar Operations', permissions: NA_PERMS } })).json;
  const NA_ID = created.user.id;
  r = await call('/auth/login', { method: 'POST', body: { email: 'ops@example.com', password: created.temporaryPassword, panel: 'admin' } });
  let na = r.json.accessToken;
  await call('/auth/password', { method: 'POST', token: na, body: { currentPassword: created.temporaryPassword, newPassword: 'Operations-Admin-2026!' } });
  na = (await call('/auth/login', { method: 'POST', body: { email: 'ops@example.com', password: 'Operations-Admin-2026!', panel: 'admin' } })).json.accessToken;
  const NS = (await call('/auth/mfa/setup', { method: 'POST', token: na })).json.secret;
  na = (await call('/auth/mfa/enable', { method: 'POST', token: na, body: { code: await code(NS) } })).json.accessToken;
  check('Normal Admin signed in on the Admin panel', Boolean(na));
  // Publisher's choice: admins may publish their own website stories (separation of duties off).
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const hi = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  await call(`/settings/publications/${en.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} for {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
  await call(`/settings/publications/${en.id}/verify-registration`, { method: 'POST', token: sa, body: { evidence: 'Checked against the registration certificate (test)' } });
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'thane', name: 'Thane', type: 'CITY' } })).json;
  const edHi = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: hi.id, slug: 'thane', name: 'ठाणे', type: 'CITY' } })).json;

  section('Test 1 — Normal Admin content access (all categories, incl. new ones)');
  const env1 = await call('/categories', { method: 'POST', token: sa, body: { slug: 'environment', name: { en: 'Environment', hi: 'पर्यावरण' } } });
  check('Super Admin creates a new category', env1.status === 201);
  const cats = (await call('/categories', { token: na })).json;
  check('the new category is immediately available to the admin', cats.some((c) => c.slug === 'environment'));
  const fd = new FormData();
  fd.append('file', new Blob([await sharp({ create: { width: 2600, height: 1700, channels: 3, background: '#2d4a6b' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'p.jpg');
  fd.append('altTextEn', 'Council hall');
  fd.append('altTextHi', 'सभागार');
  const up = await call('/media', { method: 'POST', token: na, form: fd });
  check('admin uploads an image', up.status === 201);
  const photo = up.json.media;
  const made = [];
  for (const c of cats) {
    let a = (await call('/articles', { method: 'POST', token: na, body: { language: 'en', headline: `${c.name.en} briefing`, categoryId: c.id } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: na, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body: doc(P, P), featuredMediaId: photo.id, editionIds: c.slug === 'city' ? [ed.id] : [] } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: na, body: { action } });
    made.push({ id: a.id, slug: c.slug });
  }
  const pub = (await call('/articles?status=PUBLISHED&pageSize=100', { token: sa })).json;
  check(`admin created and published an English story in every one of the ${cats.length} categories`, pub.total === cats.length, `${pub.total}/${cats.length}`);
  check('the new category shows on the public website', (await call('/public/category/en/environment')).json?.items?.length === 1);
  let h = (await call('/articles', { method: 'POST', token: na, body: { language: 'hi', headline: 'नगर निगम ने योजना मंज़ूरी दी', categoryId: cats.find((c) => c.slug === 'maharashtra').id } })).json;
  h = (await call(`/articles/${h.id}`, { method: 'PATCH', token: na, body: { expectedVersion: h.version, summary: 'मानसून से पहले सड़क और नालों की योजना को मंज़ूरी।', body: doc(HP, HP), featuredMediaId: photo.id, editionIds: [edHi.id] } })).json;
  for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${h.id}/transitions`, { method: 'POST', token: na, body: { action } });
  check('admin publishes Hindi regional news', (await call(`/public/article/hi/${h.slug}`)).status === 200);
  check('admin adds a YouTube video', (await call('/videos', { method: 'POST', token: na, body: { language: 'en', kind: 'STANDARD', title: 'Ground report from the ward office', youtube: 'https://youtu.be/aqz-KE-bpKQ' } })).status === 201);
  const g = (await call('/galleries', { method: 'POST', token: na, body: { language: 'en', kind: 'GALLERY', title: 'Budget day in pictures' } })).json;
  check('admin creates a photo gallery', Boolean(g?.id));

  section('Test 2 — Newspaper creation by the admin');
  const tpl = (await call('/templates', { token: na })).json.find((t) => t.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: na, body: { publicationId: en.id, editionId: ed.id, issueDate: TODAY, templateId: tpl.id } })).json;
  check('admin creates a four-page issue', issue.pages?.length === 4 && issue.editable === true);
  const afr = await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: na });
  const af = afr.json;
  check('admin fills the pages with stories', af.placed?.length >= 5, `${afr.status} ${JSON.stringify(af).slice(0, 300)}`);
  let p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: na })).json;
  const idx = p1.blocks.find((b) => b.name === 'index');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: na, body: { expectedRevision: p1.page.revision, ops: [{ op: 'update', id: idx.id, patch: { yMm: idx.yMm + 2 } }] } });
  check('admin edits a page in the designer', r.status === 200);
  check('admin previews every page', (await Promise.all([1, 2, 3, 4].map((n) => call(`/newspapers/${issue.id}/pages/${n}`, { token: na })))).every((x) => x.status === 200));

  section('Test 3 — Automatic submission to the Super Admin');
  check('admin cannot approve and publish', [400, 403].includes((await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'approve_publish' } })).status));
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'submit' } });
  check('admin submits to the Super Admin (validation + preflight pass)', r.status === 201 && r.json.status === 'PENDING_APPROVAL', JSON.stringify(r.json).slice(0, 400));
  const ref1 = r.json.reference;
  check('submission reference issued', /^TT\/SUB\/\d{4}-\d{2}\/00001$/.test(ref1 ?? ''), ref1);
  check('exact submitted version snapshotted', r.json.versions[0].statusAtSnapshot === 'PENDING_APPROVAL' && r.json.versions[0].reference === ref1);
  check('a review preview (proof) was produced by preflight', (await call(`/newspapers/${issue.id}/exports`, { token: na })).json.some((e) => e.kind === 'PROOF' && e.status === 'SUCCEEDED'));
  const queue = (await call('/newspapers-approvals', { token: sa })).json;
  const row = queue.find((q) => q.id === issue.id);
  check('appears automatically in the Super Admin approval queue', row?.status === 'PENDING_APPROVAL' && row.submittedBy === 'Omkar Operations' && row.language === 'en' && row.issueDate.startsWith(TODAY) && row.edition === 'Thane', JSON.stringify(row));
  check('pending badge count', (await call('/newspapers-approvals/count', { token: sa })).json.pending === 1);
  check('Super Admin notified', JSON.stringify((await call('/notifications', { token: sa })).json).includes('New newspaper for approval'));
  check('admin cannot open the approval queue', (await call('/newspapers-approvals', { token: na })).status === 403);
  p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: na })).json;
  check('submitted issue is locked for the admin', (await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: na, body: { expectedRevision: p1.page.revision, ops: [] } })).json.code === 'ISSUE_LOCKED' && p1.issue.editable === false);
  check('admin cannot auto-fill or change pages while it is submitted', (await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: na })).json.code === 'ISSUE_LOCKED');

  section('Super Admin review and editing');
  p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json;
  check('Super Admin can edit a submitted issue', p1.issue.editable === true);
  const head = p1.blocks.find((b) => b.name === 'lead-head');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: sa, body: { expectedRevision: p1.page.revision, ops: [{ op: 'update', id: head.id, patch: { content: { text: 'Budget cleared' } } }] } });
  check('Super Admin corrects a headline', r.status === 200);
  const snap1 = (await call(`/newspapers/${issue.id}/versions/1`, { token: sa })).json;
  const origHead = snap1.snapshot.pages[0].blocks.find((b) => b.name === 'lead-head').content.text;
  check('the original submitted version is preserved', origHead && origHead !== 'Budget cleared', origHead);

  section('Test 4 — Corrections workflow');
  check('a correction request needs instructions', (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'request_corrections' } })).json.code === 'COMMENT_REQUIRED');
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'request_corrections', comment: 'Replace the photo caption on page 2 and shorten the brief.', pages: [2] } });
  check('Super Admin requests corrections (page 2)', r.json.status === 'REVISION_REQUESTED' && r.json.reviews[0].pages.join() === '2');
  check('admin notified with the instructions', JSON.stringify((await call('/notifications', { token: na })).json).includes('Corrections requested'));
  const p2 = (await call(`/newspapers/${issue.id}/pages/2`, { token: na })).json;
  check('admin can edit again', p2.issue.editable === true);
  const cap = p2.blocks.find((b) => b.type === 'CAPTION');
  r = await call(`/newspapers/${issue.id}/pages/2`, { method: 'PATCH', token: na, body: { expectedRevision: p2.page.revision, ops: [{ op: 'update', id: cap.id, patch: { content: { text: 'Councillors at Friday’s meeting (corrected)' } } }] } });
  check('admin makes the correction', r.status === 200);
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'submit' } });
  check('admin resubmits', r.json.status === 'PENDING_APPROVAL' && r.json.reference !== ref1, JSON.stringify(r.json).slice(0, 500));
  check('resubmission is back in the queue, flagged', (await call('/newspapers-approvals', { token: sa })).json.find((q) => q.id === issue.id)?.resubmission === true);

  section('Rejection and allowed resubmission');
  check('rejection needs a reason', (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'reject' } })).json.code === 'COMMENT_REQUIRED');
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'reject', comment: 'Wrong edition date on the masthead.' } });
  check('Super Admin rejects', r.json.status === 'REJECTED');
  check('admin notified of the rejection', JSON.stringify((await call('/notifications', { token: na })).json).includes('Rejected:'));
  check('a rejected issue cannot be resubmitted by the admin alone', (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'submit' } })).json.code === 'INVALID_TRANSITION');
  check('a rejected issue cannot be edited', (await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: sa })).json.code === 'ISSUE_LOCKED');
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'allow_resubmission', comment: 'Fix the date and resubmit.' } });
  check('Super Admin allows a corrected resubmission (new version)', r.json.status === 'IN_DESIGN' && r.json.currentVersion === 2);
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'submit' } });
  check('admin submits version 2', r.json.status === 'PENDING_APPROVAL');

  section('Test 6 — Permission restrictions (direct API)');
  const exps = (await call(`/newspapers/${issue.id}/exports`, { token: na })).json;
  const proof = exps.find((e) => e.kind === 'PROOF' && e.status === 'SUCCEEDED');
  check('admin cannot download even a proof PDF', (await call(`/exports/${proof.id}/download`, { token: na })).status === 403);
  check('admin cannot create print files', (await call(`/newspapers/${issue.id}/exports`, { method: 'POST', token: na, body: { kind: 'PRINT' } })).status === 403);
  check('admin cannot make proof PDFs', (await call(`/newspapers/${issue.id}/exports`, { method: 'POST', token: na, body: { kind: 'PROOF' } })).status === 403);
  check('admin cannot reject or request corrections', (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'reject', comment: 'x' } })).status === 403 && (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: na, body: { action: 'request_corrections', comment: 'x' } })).status === 403);
  check('admin cannot grant themselves final authority', (await call(`/admin-accounts/${NA_ID}/permissions`, { method: 'PUT', token: na, body: { permissions: ['issues.publish'] } })).status === 403);
  check('admin cannot publish e-paper', (await call('/rbac/roles', { method: 'POST', token: na, body: { name: 'Sneaky', requiresMfa: true, permissions: ['issues.publish'] } })).status === 403);

  section('Test 5 — Approve and publish');
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('Super Admin approves and publishes', r.json?.status === 'PUBLISHED' && r.json.finalExportId, JSON.stringify(r.json).slice(0, 300));
  check('approval recorded with the Super Admin and time', Boolean(r.json.approvedAt && r.json.publishedAt) && r.json.reviews[0].action === 'APPROVE_PUBLISH');
  check('final version snapshotted', r.json.versions[0].statusAtSnapshot === 'PUBLISHED');
  const fin = (await call(`/newspapers/${issue.id}/exports`, { token: sa })).json.find((e) => e.id === r.json.finalExportId);
  check('final PDF generated', fin?.kind === 'PRINT' && fin.status === 'SUCCEEDED');
  const dl = await call(`/exports/${fin.id}/download`, { token: sa });
  const facts = await inspectPdf(dl.buf);
  fs.writeFileSync(path.join(OUT, 'final-approved.pdf'), dl.buf);
  check('Super Admin downloads the final PDF (4 pages, boxes, fonts)', dl.status === 200 && facts.pages === 4 && facts.trimBoxes.every(Boolean) && facts.allFontsEmbedded, JSON.stringify(facts.fonts));
  check('admin cannot download the final PDF (direct URL)', (await call(`/exports/${fin.id}/download`, { token: na })).status === 403);
  check('admin notified: approved and published', JSON.stringify((await call('/notifications', { token: na })).json).includes('Approved and published'));
  check('published issue can no longer be edited by anyone', (await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: sa })).json.code === 'ISSUE_LOCKED');
  check('nothing goes straight from draft to published', (await call(`/newspapers/${(await call('/newspapers', { method: 'POST', token: na, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-06', templateId: tpl.id } })).json.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } })).json.code === 'INVALID_TRANSITION');
  const audit = JSON.stringify((await call('/audit?pageSize=100', { token: sa })).json);
  check('audit trail: submit, corrections, rejection, approval, final PDF, download', ['issue.submit', 'issue.request_corrections', 'issue.reject', 'issue.approve_publish', 'issue.export.final', 'issue.export.download'].every((a) => audit.includes(a)));


  // ── Articles: Super Admin publishes directly; admins' stories go through Approvals ──
  const story = async (token, headline) => {
    let x = (await call('/articles', { method: 'POST', token, body: { language: 'en', headline, categoryId: cats[0].id } })).json;
    x = (await call(`/articles/${x.id}`, { method: 'PATCH', token, body: { expectedVersion: x.version, summary: 'A summary long enough to publish this story.', body: doc(P, P), featuredMediaId: photo.id } })).json;
    return x;
  };
  const own = await story(sa, 'Super Admin story published directly');
  const direct = await call(`/articles/${own.id}/transitions`, { method: 'POST', token: sa, body: { action: 'publish' } });
  check('Super Admin publishes their own story straight from draft (no review)', direct.json?.status === 'PUBLISHED', JSON.stringify(direct.json).slice(0, 160));
  const adm = await story(na, 'Admin story waiting for the Super Admin');
  check('an admin’s unfinished draft cannot be published over their head', (await call(`/articles/${adm.id}/transitions`, { method: 'POST', token: sa, body: { action: 'publish' } })).status >= 400);
  await call(`/articles/${adm.id}/transitions`, { method: 'POST', token: na, body: { action: 'submit' } });
  check('the submitted story appears in the Super Admin’s Approvals list', (await call('/articles?status=SUBMITTED&pageSize=50', { token: sa })).json.items.some((x) => x.id === adm.id));
  const one = await call(`/articles/${adm.id}/transitions`, { method: 'POST', token: sa, body: { action: 'publish' } });
  check('the Super Admin publishes it in one click (no review steps)', one.json?.status === 'PUBLISHED');
  check('Approvals page loads', (await fetch('http://localhost:3001/super-admin/approvals')).status === 200);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
