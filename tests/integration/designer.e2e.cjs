/**
 * Phase 6 designer API suite against a RUNNING API on a FRESHLY SEEDED database.
 *   node tests/integration/designer.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = (process.env.API_URL ?? 'http://localhost:4000') + '/api/v1';

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, form } = {}) {
  const h = { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) };
  const r = await fetch(B + p, { method, headers: h, body: form ?? (body ? JSON.stringify(body) : undefined) });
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
  if ((await call('/auth/me', { token })).json.mustChangePassword) await call('/auth/password', { method: 'POST', token, body: { currentPassword: password, newPassword } });
  if (r.json.status === 'MFA_ENROLLMENT_REQUIRED') {
    const s = await call('/auth/mfa/setup', { method: 'POST', token });
    token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } })).json.accessToken;
  }
  return token;
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

(async () => {
  section('Setup');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const role = (k) => roles.find((r) => r.key === k).id;
  const dsU = (await call('/users', { method: 'POST', token: sa, body: { email: 'design6@example.com', displayName: 'Dia Designer', roleIds: [role('NEWSPAPER_DESIGNER')] } })).json;
  const ds = await enrol('design6@example.com', dsU.temporaryPassword, 'Page-Designer-Six-2026');
  const repU = (await call('/users', { method: 'POST', token: sa, body: { email: 'rep6@example.com', displayName: 'Raj Rep', roleIds: [role('REPORTER')] } })).json;
  const rep = await enrol('rep6@example.com', repU.temporaryPassword, 'Field-Reporter-Six-26');
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const hi = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  const mumbai = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'mumbai', name: 'Mumbai', type: 'CITY' } })).json;
  const mumbaiHi = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: hi.id, slug: 'mumbai', name: 'मुंबई', type: 'CITY' } })).json;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));

  section('Template library');
  const tpls = (await call('/templates', { token: ds })).json;
  const ledger = tpls.find((t) => t.familyKey === 'TT-CLE-001');
  check('reference family synced to the database with EN and HI versions', ledger && ledger.variants.length === 2, JSON.stringify(tpls?.map((t) => t.familyKey)));
  check('reporters cannot list templates', (await call('/templates', { token: rep })).status === 403);

  section('Creating issues');
  check('designers cannot create issues (editors do)', (await call('/newspapers', { method: 'POST', token: ds, body: { publicationId: en.id, editionId: mumbai.id, issueDate: '2026-11-28', templateId: ledger.id } })).status === 403);
  check('edition must belong to the publication', (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: mumbaiHi.id, issueDate: '2026-11-28', templateId: ledger.id } })).json.code === 'INVALID_EDITION');
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: mumbai.id, issueDate: '2026-11-28', templateId: ledger.id, volumeNumber: 1 } })).json;
  check('English issue created with 4 pages', issue.pages?.length === 4 && issue.issueNumber === 1 && issue.language === 'en', JSON.stringify(issue).slice(0, 200));
  check('pinned to the exact template version', issue.templateVersion?.template.familyKey === 'TT-CLE-001');
  check('next issue number is automatic', (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: mumbai.id, issueDate: '2026-11-29', templateId: ledger.id } })).json.issueNumber === 2);
  check('duplicate issue number refused', (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: mumbai.id, issueDate: '2026-11-30', templateId: ledger.id, issueNumber: 1 } })).json.code === 'DUPLICATE_ISSUE_NUMBER');
  const hiIssue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: hi.id, editionId: mumbaiHi.id, issueDate: '2026-11-28', templateId: ledger.id } })).json;
  check('Hindi issue built from the Hindi variant', hiIssue.language === 'hi' && hiIssue.pages.length === 4);

  section('Pages');
  let p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: ds })).json;
  const blk = (name, page = p1) => page.blocks.find((b) => b.name === name);
  check('front page: masthead, lead group, ad zone', blk('masthead') && blk('lead-head') && blk('lead-image') && blk('ad-front-strip'));
  check('masthead and ad zone are protected', blk('masthead').isProtected && blk('ad-front-strip').isProtected);
  check('lead text thread linked (frame 1 → frame 2)', blk('lead-text-1').nextBlockId === blk('lead-text-2').id);
  check('page dimensions from the template (254 × 381 mm = 10 × 15 in, 3 mm bleed)', p1.page.widthMm === 254 && p1.page.heightMm === 381 && p1.page.bleedMm === 3);
  check('text styles copied onto blocks', blk('lead-head').style.text.fontFamily === 'Source Serif 4' && blk('lead-head').style.text.fit.minSizePt === 25);
  check('typography and palette returned for rendering', p1.typography.bodyText && p1.palette.accent === '#C60202');
  const hp1 = (await call(`/newspapers/${hiIssue.id}/pages/1`, { token: ds })).json;
  check('Hindi page uses Devanagari body type', /Devanagari|Mukta|Hind|Tiro/.test(hp1.typography.bodyText.fontFamily), hp1.typography.bodyText.fontFamily);
  const p4 = (await call(`/newspapers/${issue.id}/pages/4`, { token: ds })).json;
  check('back page carries the protected imprint', p4.blocks.some((b) => b.type === 'IMPRINT' && b.isProtected));

  section('Editing');
  const rev0 = p1.page.revision;
  const head = blk('lead-head');
  let r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: rev0, ops: [{ op: 'update', id: head.id, patch: { yMm: head.yMm + 2 } }] } });
  check('designer moves a block; revision advances', r.status === 200 && r.json.page.revision === rev0 + 1 && blk('lead-head', r.json).yMm === head.yMm + 2);
  check('issue moved to "In design"', (await call(`/newspapers/${issue.id}`, { token: ds })).json.status === 'IN_DESIGN');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: rev0, ops: [{ op: 'update', id: head.id, patch: { yMm: head.yMm } }] } });
  check('stale revision refused (no lost updates)', r.status === 409 && r.json.code === 'REVISION_CONFLICT' && r.json.currentRevision === rev0 + 1);
  p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: ds })).json;
  const mast = blk('masthead');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'update', id: mast.id, patch: { yMm: mast.yMm + 5 } }] } });
  check('designer cannot move the protected masthead', r.status === 403 && r.json.code === 'PROTECTED_ZONE');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'delete', id: mast.id }] } });
  check('designer cannot delete the protected masthead', r.status === 403 && r.json.code === 'PROTECTED_ZONE');
  check('a refused batch changes nothing (atomic)', (await call(`/newspapers/${issue.id}/pages/1`, { token: ds })).json.page.revision === p1.page.revision);
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: sa, body: { expectedRevision: p1.page.revision, ops: [{ op: 'update', id: mast.id, patch: { heightMm: mast.heightMm + 1 } }] } });
  check('Super Admin may adjust a protected zone', r.status === 200);
  const audit = (await call('/audit?action=designer.protected_zone.edit', { token: sa })).json;
  check('protected-zone edit is audit-logged', JSON.stringify(audit).includes('designer.protected_zone.edit'));
  p1 = r.json;
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'update', id: head.id, patch: { xMm: 270, widthMm: 50 } }] } });
  check('blocks cannot leave the page and bleed', r.status === 400 && r.json.code === 'OUT_OF_BOUNDS');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'update', id: head.id, patch: { isLocked: true } }] } });
  p1 = r.json;
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'update', id: head.id, patch: { xMm: head.xMm + 1 } }] } });
  check('locked block cannot move', r.status === 409 && r.json.code === 'BLOCK_LOCKED');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'update', id: head.id, patch: { isLocked: false, xMm: head.xMm } }] } });
  check('unlock and move in one step', r.status === 200);
  p1 = r.json;
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'create', type: 'TEXT_FLOW', name: 'extra-frame', xMm: 20, yMm: 300, widthMm: 40, heightMm: 30, styleKey: 'bodyText' }, { op: 'create', type: 'MASTHEAD', name: 'x', xMm: 0, yMm: 0, widthMm: 10, heightMm: 10 }] } });
  check('a second masthead cannot be created', r.status === 400 && r.json.code === 'INVALID_OPERATION');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'create', type: 'TEXT_FLOW', name: 'extra-frame', xMm: 20, yMm: 300, widthMm: 40, heightMm: 30, styleKey: 'bodyText' }] } });
  check('designer adds a text frame with a template style', r.status === 200 && blk('extra-frame', r.json)?.style.text.fontFamily === 'Source Serif 4');
  p1 = r.json;
  const t2 = blk('lead-text-2');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'link', id: t2.id, nextId: blk('extra-frame').id }] } });
  check('thread extended into the new frame', r.status === 200 && blk('lead-text-2', r.json).nextBlockId === blk('extra-frame', r.json).id);
  p1 = r.json;
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'link', id: blk('extra-frame').id, nextId: blk('lead-text-1').id }] } });
  check('threads cannot loop', r.status === 400 && r.json.code === 'THREAD_CYCLE');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'delete', id: t2.id }] } });
  check('deleting a middle frame keeps the thread joined', r.status === 200 && blk('lead-text-1', r.json).nextBlockId === blk('extra-frame', r.json).id);
  p1 = r.json;
  check('malformed operations refused', (await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'update', id: head.id, patch: { fontSize: 99 } }] } })).json.code === 'INVALID_OPERATION');
  check('reporters cannot edit pages', (await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: rep, body: { expectedRevision: p1.page.revision, ops: [] } })).status === 403);

  section('Placing stories');
  const fd = new FormData();
  fd.append('file', new Blob([await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#335577' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'lead.jpg');
  fd.append('altTextEn', 'Council hall during the budget debate');
  fd.append('credit', 'Trieagle Times');
  const photo = (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  const BODY = Array.from({ length: 8 }, (_, i) => `Paragraph ${i + 1}: the municipal corporation approved the revised budget on Friday after a four-hour debate in which councillors from all parties raised questions about road repairs, drainage and water supply before the monsoon.`);
  let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: 'Civic body approves revised budget after four-hour debate', categoryId: cats.national } })).json;
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'Road repairs and drainage get the largest increase ahead of the monsoon.', body: doc(...BODY), featuredMediaId: photo.id, featuredCaption: 'Councillors during the debate on Friday' } })).json;
  const draft = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: 'A draft that is not ready', categoryId: cats.national } })).json;
  for (const action of ['submit', 'start_review', 'approve']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
  let hiA = (await call('/articles', { method: 'POST', token: sa, body: { language: 'hi', headline: 'नगर निगम ने बजट को मंज़ूरी दी', categoryId: cats.national } })).json;

  const stories = (await call(`/newspapers/${issue.id}/stories`, { token: ds })).json;
  check('story list: approved English stories only', stories.some((s) => s.id === a.id) && !stories.some((s) => s.id === draft.id || s.id === hiA.id));
  check('drafts cannot be placed', (await call(`/newspapers/${issue.id}/pages/1/place`, { method: 'POST', token: ds, body: { group: 'lead', articleId: draft.id, expectedRevision: p1.page.revision } })).json.code === 'NOT_APPROVED');
  check('Hindi story refused in an English issue', (await call(`/newspapers/${issue.id}/pages/1/place`, { method: 'POST', token: ds, body: { group: 'lead', articleId: hiA.id, expectedRevision: p1.page.revision } })).json.code === 'LANGUAGE_MISMATCH');
  check('unknown slot refused', (await call(`/newspapers/${issue.id}/pages/1/place`, { method: 'POST', token: ds, body: { group: 'nope', articleId: a.id, expectedRevision: p1.page.revision } })).json.code === 'GROUP_NOT_FOUND');
  r = await call(`/newspapers/${issue.id}/pages/1/place`, { method: 'POST', token: ds, body: { group: 'lead', articleId: a.id, expectedRevision: p1.page.revision } });
  check('story placed into the lead slot', r.status === 201 || r.status === 200, String(r.status));
  p1 = r.json;
  check('headline, kicker and caption filled', blk('lead-head').content.text === a.headline && blk('lead-kicker').content.text === 'National' && blk('lead-caption').content.text.startsWith('Councillors during'));
  check('photo placed with a signed screen URL', blk('lead-image').media?.id === photo.id && /\/api\/v1\/files\//.test(blk('lead-image').media.url));
  check('body text goes to the head of the thread only', blk('lead-text-1').content.paragraphs.length === 8 && !blk('extra-frame').content.paragraphs);
  r = await call(`/newspapers/${issue.id}/pages/2/place`, { method: 'POST', token: ds, body: { group: 'top', articleId: a.id, expectedRevision: (await call(`/newspapers/${issue.id}/pages/2`, { token: ds })).json.page.revision } });
  check('placing the same story twice warns', r.json.warnings?.some((w) => w.includes('page 1')), JSON.stringify(r.json.warnings));
  check('story list shows where a story is used', (await call(`/newspapers/${issue.id}/stories`, { token: ds })).json.find((s) => s.id === a.id).onPages.join() === '1,2');
  const cur = (await call(`/articles/${a.id}`, { token: sa })).json;
  await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: cur.version, headline: 'Civic body approves revised budget after long debate' } });
  p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: ds })).json;
  check('page flags a story edited after placement', blk('lead-head').article.changedSincePlacement === true);
  check('placed text is a snapshot (page unchanged until re-placed)', blk('lead-head').content.text === a.headline);
  r = await call(`/newspapers/${issue.id}/pages/1/unplace`, { method: 'POST', token: ds, body: { group: 'lead', expectedRevision: p1.page.revision } });
  check('story removed from the slot', !blk('lead-head', r.json).content.text && !blk('lead-image', r.json).media && !blk('lead-head', r.json).articleId);

  section('Deleting an advertisement space');
  p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: ds })).json;
  const adz = blk('ad-front-strip');
  r = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: p1.page.revision, ops: [{ op: 'delete', id: adz.id }] } });
  check('the designer deletes an (unbooked) advertisement space', r.status === 200 && !r.json.blocks.some((b) => b.id === adz.id), `${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  check('the masthead is still there and protected', r.json.blocks.some((b) => b.type === 'MASTHEAD' && b.isProtected));
  check('the deletion is audit-logged', JSON.stringify((await call('/audit?action=designer.protected_zone.edit', { token: sa })).json).includes('ad-front-strip'));

  section('House text size and colour blocks');
  {
    const pg = (await call(`/newspapers/${issue.id}/pages/3`, { token: ds })).json;
    const rr = await call(`/newspapers/${issue.id}/pages/3`, { method: 'PATCH', token: ds, body: { expectedRevision: pg.page.revision, ops: [
      { op: 'create', type: 'TEXT_FLOW', name: 'house-text', xMm: 10, yMm: 40, widthMm: 55, heightMm: 60, styleKey: 'bodyText' },
      { op: 'create', type: 'BOX', name: 'colour-col2', xMm: 69.5, yMm: 12, widthMm: 55.5, heightMm: 357, zIndex: -5, content: { props: { fill: '#f3e7c9', background: true, border: false } } },
    ] } });
    const ht = rr.json?.blocks?.find((b) => b.name === 'house-text');
    check('a new text frame is 9.5 pt on 11.5 pt line spacing', ht?.style?.text?.fontSizePt === 9.5 && ht?.style?.text?.leadingPt === 11.5, JSON.stringify(ht?.style?.text ?? rr.json).slice(0, 200));
    const cb = rr.json?.blocks?.find((b) => b.name === 'colour-col2');
    check('a colour block is created behind the page (layer −5) with its colour', cb?.zIndex === -5 && cb?.content?.props?.fill === '#f3e7c9');
    const tpl2 = (await call(`/template-library/${(await call('/templates', { token: sa })).json[0].id}`, { token: sa })).json;
    const ty = tpl2?.versions?.find((v) => v.isCurrent && v.language === 'en')?.spec?.typography?.bodyText;
    check('designs set text frames at 9.5 / 11.5', ty?.fontSizePt === 9.5 && ty?.leadingPt === 11.5, JSON.stringify(ty));
  }

  section('A blank page to design by hand');
  r = await call(`/newspapers/${issue.id}/pages/1/blank`, { method: 'POST', token: ds });
  check('page 1 made blank', r.status === 200 && r.json.removed > 0, JSON.stringify(r.json));
  let pb = (await call(`/newspapers/${issue.id}/pages/1`, { token: ds })).json;
  check('the masthead stays (and nothing else but the essentials)', pb.blocks.some((b) => b.type === 'MASTHEAD') && pb.blocks.every((b) => ['MASTHEAD', 'FOLIO', 'IMPRINT', 'CORRECTIONS'].includes(b.type)), pb.blocks.map((b) => b.type).join(','));
  check('Auto mode is off on the blank page', pb.page.autoLayout === false);
  check('its stories were taken off and are available again', !(await call(`/newspapers/${issue.id}/stories`, { token: ds })).json.some((s) => (s.onPages ?? []).includes(1)));
  const lastN = (await call(`/newspapers/${issue.id}`, { token: ds })).json.pageCount;
  r = await call(`/newspapers/${issue.id}/pages/${lastN}/blank`, { method: 'POST', token: ds });
  pb = (await call(`/newspapers/${issue.id}/pages/${lastN}`, { token: ds })).json;
  check('the last page keeps its imprint and page strip', pb.blocks.some((b) => b.type === 'IMPRINT') && pb.blocks.some((b) => b.type === 'FOLIO'), pb.blocks.map((b) => b.type).join(','));
  r = await call(`/newspapers/${issue.id}/pages`, { method: 'POST', token: ds, body: { count: 1, after: 1, kind: 'blank' } });
  pb = (await call(`/newspapers/${issue.id}/pages/2`, { token: ds })).json;
  check('“Blank after” adds an empty page with its page strip, Auto mode off', pb.blocks.some((b) => b.type === 'FOLIO') && pb.blocks.every((b) => ['FOLIO', 'CORRECTIONS'].includes(b.type)) && pb.page.autoLayout === false, pb.blocks.map((b) => b.type).join(','));
  // Designing by hand: a headline and a text frame drawn on the page, put in one story space, take a story.
  r = await call(`/newspapers/${issue.id}/pages/2`, { method: 'PATCH', token: ds, body: { expectedRevision: pb.page.revision, ops: [
    { op: 'create', type: 'HEADLINE', name: 'my-head', xMm: 10, yMm: 30, widthMm: 120, heightMm: 20, styleKey: 'headline', content: { slot: { group: 'story-1', kind: 'secondary', priority: 5 } } },
    { op: 'create', type: 'TEXT_FLOW', name: 'my-text', xMm: 10, yMm: 52, widthMm: 120, heightMm: 120, styleKey: 'bodyText', content: { slot: { group: 'story-1', kind: 'secondary', priority: 5 } } },
  ] } });
  check('frames drawn by hand saved in one story space', r.status === 200, JSON.stringify(r.json).slice(0, 200));
  r = await call(`/newspapers/${issue.id}/pages/2/place`, { method: 'POST', token: ds, body: { group: 'story-1', articleId: a.id, expectedRevision: r.json.page.revision } });
  const hand = r.json?.blocks ?? [];
  check('a story from Articles goes into the hand-drawn frames', hand.find((b) => b.name === 'my-head')?.content?.text && (hand.find((b) => b.name === 'my-text')?.content?.paragraphs?.length ?? 0) > 0, `${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
