/**
 * Phase 8 issue builder API suite (workflow, versions, assignment, pages, auto-fill,
 * print ads, schedules) against a RUNNING API on a FRESHLY SEEDED database.
 *   node tests/integration/issues.e2e.cjs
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
const P = 'The corporation approved the plan on Friday after a long debate in which councillors raised questions about roads, drains and water supply before the monsoon season begins in earnest.';

// Dates relative to today (India time), so the test never books in the past.
const dayFromNow = (n) => new Date(Date.now() + 330 * 60000 + n * 86400000).toISOString().slice(0, 10);
const D1 = dayFromNow(30);
const D2 = dayFromNow(37);
const DL = dayFromNow(29);

(async () => {
  section('Setup');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const role = (k) => roles.find((r) => r.key === k).id;
  const mk = async (email, name, key, pw) => {
    const u = (await call('/users', { method: 'POST', token: sa, body: { email, displayName: name, roleIds: [role(key)] } })).json;
    return { id: u.user?.id ?? u.id, token: await enrol(email, u.temporaryPassword, pw) };
  };
  const eic = await mk('eic8@example.com', 'Esha EIC', 'EDITOR_IN_CHIEF', 'Chief-Editor-Eight-2026');
  const ds = await mk('ds8@example.com', 'Dev Designer', 'NEWSPAPER_DESIGNER', 'Page-Designer-Eight-26');
  const rep = await mk('rep8@example.com', 'Ria Reporter', 'REPORTER', 'Field-Reporter-Eight-26');
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'thane', name: 'Thane', type: 'CITY' } })).json;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const tpl = (await call('/templates', { token: sa })).json.find((t) => t.familyKey === 'TT-CLE-001');
  const fd = new FormData();
  fd.append('file', new Blob([await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#335577' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'p.jpg');
  fd.append('altTextEn', 'Council hall');
  const photo = (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  const stories = {};
  for (const [cat, n, flags] of [['national', 3, { isFeatured: true }], ['politics', 2], ['city', 3], ['sports', 2], ['business', 2], ['state', 1]]) {
    for (let i = 0; i < n; i++) {
      let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: `${cat[0].toUpperCase()}${cat.slice(1)} news ${i + 1}`, categoryId: cats[cat] } })).json;
      a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body: doc(P, 'Officials said work would begin next week.'), featuredMediaId: photo.id, ...(i === 0 ? flags ?? {} : {}), editionIds: cat === 'city' ? [ed.id] : [] } })).json;
      for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
      (stories[cat] ??= []).push(a);
    }
  }
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: D1, templateId: tpl.id } })).json;
  check('issue created', issue.pages?.length === 4);

  section('Assignment');
  const badAssign = await call(`/newspapers/${issue.id}`, { method: 'PATCH', token: sa, body: { assignedDesignerId: rep.id } });
  check('a reporter cannot be the designer', badAssign.json?.code === 'INVALID_ASSIGNEE', JSON.stringify(badAssign.json).slice(0, 200));
  const wf0 = (await call(`/newspapers/${issue.id}`, { method: 'PATCH', token: sa, body: { assignedDesignerId: ds.id, assignedEditorId: eic.id, deadlineAt: `${DL}T17:00:00.000Z` } })).json;
  check('designer, editor and deadline assigned', wf0.assignedDesigner?.id === ds.id && wf0.assignedEditor?.id === eic.id && wf0.deadlineAt?.startsWith(DL));
  const notes = (await call('/notifications', { token: ds.token })).json;
  check('designer notified of the assignment', JSON.stringify(notes).includes('assigned to an issue'), JSON.stringify(notes).slice(0, 200));

  section('Auto-fill');
  const af = (await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: ds.token })).json;
  check('auto-fill places stories into empty slots', af.placed?.length >= 5, String(af.placed?.length));
  const p1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: ds.token })).json;
  check('front lead is the featured story', p1.blocks.find((b) => b.name === 'lead-head').articleId === stories.national[0].id);
  const p3 = (await call(`/newspapers/${issue.id}/pages/3`, { token: ds.token })).json;
  const p3arts = new Set(p3.blocks.filter((b) => b.articleId).map((b) => b.articleId));
  check('city page prefers the edition’s city stories', stories.city.some((a) => p3arts.has(a.id)));
  const p4 = (await call(`/newspapers/${issue.id}/pages/4`, { token: ds.token })).json;
  check('back page gets sports/business', p4.blocks.some((b) => [...stories.sports, ...stories.business].some((a) => a.id === b.articleId)));
  const all = [];
  for (const n of [1, 2, 3, 4]) all.push(...(await call(`/newspapers/${issue.id}/pages/${n}`, { token: ds.token })).json.blocks.filter((b) => b.type === 'HEADLINE' && b.articleId).map((b) => b.articleId));
  check('no story placed twice', new Set(all).size === all.length);
  const af2 = (await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: ds.token })).json;
  check('auto-fill never overwrites placed stories', (await call(`/newspapers/${issue.id}/pages/1`, { token: ds.token })).json.blocks.find((b) => b.name === 'lead-head').articleId === stories.national[0].id, `${af2.placed.length} more`);

  section('Pages');
  let r = await call(`/newspapers/${issue.id}/pages`, { method: 'POST', token: ds.token, body: { count: 4 } });
  const got = (await call(`/newspapers/${issue.id}`, { token: ds.token })).json;
  check('four inside pages added before the back page', r.json.pageCount === 8 && got.pages.map((p) => p.role).join() === 'FRONT,NATIONAL_STATE,CITY_REGIONAL,INSIDE,INSIDE,INSIDE,INSIDE,BACK');
  check('back page kept its stories', (await call(`/newspapers/${issue.id}/pages/8`, { token: ds.token })).json.blocks.some((b) => b.articleId));
  check('no more than the page limit (96)', (await call(`/newspapers/${issue.id}/pages`, { method: 'POST', token: ds.token, body: { count: 90 } })).json.code === 'PAGE_COUNT');
  r = await call(`/newspapers/${issue.id}/pages?count=4`, { method: 'DELETE', token: ds.token });
  check('added pages removed again', r.json.pageCount === 4 && (await call(`/newspapers/${issue.id}`, { token: ds.token })).json.pages[3].role === 'BACK');
  check('the front and back pages always stay', (await call(`/newspapers/${issue.id}/pages?count=4`, { method: 'DELETE', token: ds.token })).json.code === 'PAGE_COUNT');

  section('Print advertisements');
  const adv = (await call('/advertisers', { method: 'POST', token: sa, body: { companyName: 'Thane Motors Pvt Ltd' } })).json;
  const bk = (await call('/ad-bookings', { method: 'POST', token: sa, body: { advertiserId: adv.id, channel: 'PRINT', adType: 'FRONT_PAGE', editionId: ed.id, publishDates: [D1], pageNumber: 1, placement: 'front-bottom-strip', widthColumns: 6, heightCm: 5.5, flatRate: '25000.00', gstRatePercent: 5 } })).json.bookings?.[0];
  check('print booking created', Boolean(bk), JSON.stringify(bk).slice(0, 120));
  const cf = new FormData();
  cf.append('file', new Blob([await sharp({ create: { width: 2600, height: 520, channels: 3, background: '#183451' } }).png().toBuffer()], { type: 'image/png' }), 'ad.png');
  const cr = (await call(`/ad-bookings/${bk.id}/creatives`, { method: 'POST', token: sa, form: cf })).json;
  await call(`/ad-bookings/${bk.id}/status`, { method: 'POST', token: sa, body: { status: 'CONFIRMED' } });
  let ads = (await call(`/newspapers/${issue.id}/print-ads`, { token: ds.token })).json;
  check('issue lists the confirmed booking for its edition and date', ads.bookings.length === 1 && ads.bookings[0].hasApprovedCreative === false);
  const zone = ads.zones.find((z) => z.pageNumber === 1);
  check('unapproved creative cannot be placed', (await call(`/newspapers/${issue.id}/print-ads/place`, { method: 'POST', token: ds.token, body: { blockId: zone.id, bookingId: bk.id } })).json.code === 'CREATIVE_NOT_APPROVED');
  await call(`/ad-creatives/${cr.creatives[0].id}/review`, { method: 'POST', token: sa, body: { decision: 'APPROVE' } });
  check('unplaced booking shows as a warning', (await call(`/newspapers/${issue.id}/checks`, { token: ds.token })).json.some((c) => c.code === 'AD_NOT_PLACED' && c.level === 'warning'));
  r = await call(`/newspapers/${issue.id}/print-ads/place`, { method: 'POST', token: ds.token, body: { blockId: zone.id, bookingId: bk.id } });
  check('advertisement placed in the zone', r.json?.ok === true, JSON.stringify(r.json));
  check('booking moved to PLACED', (await call(`/ad-bookings/${bk.id}`, { token: sa })).json.status === 'PLACED');
  check('zone shows the creative on the page', (await call(`/newspapers/${issue.id}/pages/1`, { token: ds.token })).json.blocks.find((b) => b.id === zone.id).media?.url);
  check('a booking cannot be placed twice', (await call(`/newspapers/${issue.id}/print-ads/place`, { method: 'POST', token: ds.token, body: { blockId: ads.zones.find((z) => z.id !== zone.id).id, bookingId: bk.id } })).json.code === 'ALREADY_PLACED');
  { const del = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds.token, body: { expectedRevision: (await call(`/newspapers/${issue.id}/pages/1`, { token: ds.token })).json.page.revision, ops: [{ op: 'delete', id: zone.id }] } });
    check('a space holding a booked advertisement cannot be deleted (remove the booking first)', del.status === 409 && del.json?.code === 'AD_BOOKED', JSON.stringify(del.json)); }

  section('Workflow (two-level: admins submit, the Super Admin approves)');
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: ds.token, body: { action: 'submit' } });
  check('cannot submit with an incomplete imprint', r.status === 409 && r.json.code === 'ISSUE_CHECKS_FAILED' && JSON.stringify(r.json.details).includes('Imprint incomplete'));
  await call(`/settings/publications/${en.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Trieagle Media Pvt Ltd (test)', publisherName: 'Test Publisher', printerName: 'Test Printer', printingPress: 'Test Press, Thane', placeOfPrinting: 'Thane', placeOfPublication: 'Mumbai', editorName: 'Test Editor', imprintTemplate: 'Owned by {{ownerName}}, printed by {{printerName}} at {{printingPress}}, {{placeOfPrinting}}, published by {{publisherName}} from {{placeOfPublication}}. Editor: {{editorName}}.' } });
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: ds.token, body: { action: 'submit' } });
  check('designer submits to the Super Admin (preflight passes; unverified registration does not block submission)', r.status === 201 && r.json.status === 'PENDING_APPROVAL', JSON.stringify(r.json).slice(0, 300));
  check('snapshot 1 stored with a reference', r.json.versions.length === 1 && r.json.versions[0].statusAtSnapshot === 'PENDING_APPROVAL' && /^TT\/SUB\//.test(r.json.versions[0].reference ?? ''));
  check('pages are locked for the designer', (await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds.token, body: { expectedRevision: (await call(`/newspapers/${issue.id}/pages/1`, { token: ds.token })).json.page.revision, ops: [] } })).json.code === 'ISSUE_LOCKED');
  check('auto-fill also locked', (await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: ds.token })).json.code === 'ISSUE_LOCKED');
  check('designer cannot approve', [400, 403].includes((await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: ds.token, body: { action: 'approve_publish' } })).status));
  check('the Editor-in-Chief cannot approve either (Super Admin only)', (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: eic.token, body: { action: 'approve_publish' } })).status === 403);
  check('the Super Admin is notified', JSON.stringify((await call('/notifications', { token: sa })).json).includes('New newspaper for approval'));
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'request_corrections', comment: 'Swap the second story on page 2', pages: [2] } });
  check('Super Admin requests corrections', r.json.status === 'REVISION_REQUESTED');
  check('designer sees the instructions', JSON.stringify((await call('/notifications', { token: ds.token })).json).includes('Swap the second story'));
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: ds.token, body: { action: 'submit' } });
  check('designer resubmits', r.json.status === 'PENDING_APPROVAL');
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('final approval blocked while registration is unverified', r.status === 409 && JSON.stringify(r.json).includes('not been verified'));
  await call(`/settings/publications/${en.id}/verify-registration`, { method: 'POST', token: sa, body: { evidence: 'Checked against the certificate (test)' } });
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('Super Admin approves and publishes after verification', r.json.status === 'PUBLISHED' && Boolean(r.json.finalExportId), JSON.stringify(r.json).slice(0, 300));
  check('snapshots: two submissions and the published version', r.json.versions.length === 3, String(r.json.versions.length));
  const snap = (await call(`/newspapers/${issue.id}/versions/1`, { token: ds.token })).json;
  check('snapshot holds the pages as they were', snap.snapshot.pages.length === 4 && snap.snapshot.pages[0].blocks.some((b) => b.name === 'lead-head' && b.articleId));

  section('Withdrawn stories');
  const issue2 = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: D2, templateId: tpl.id } })).json;
  const af2b = await call(`/newspapers/${issue2.id}/autofill`, { method: 'POST', token: ds.token });
  let leadId = null, leadPage = null;
  for (const n of [1, 2, 3, 4]) {
    const b = (await call(`/newspapers/${issue2.id}/pages/${n}`, { token: ds.token })).json.blocks.find((x) => x.type === 'HEADLINE' && x.article?.status === 'PUBLISHED');
    if (b) { leadId = b.articleId; leadPage = n; break; }
  }
  const unp = await call(`/articles/${leadId}/transitions`, { method: 'POST', token: sa, body: { action: 'unpublish', comment: 'Legal hold' } });
  check('a published story placed in the issue is unpublished (legal hold)', unp.status < 300, JSON.stringify(unp.json).slice(0, 200));
  const ch = (await call(`/newspapers/${issue2.id}/checks`, { token: ds.token })).json;
  check('a withdrawn story on a page is an error', ch.some((c) => c.code === 'STORY_WITHDRAWN' && c.level === 'error' && c.page === leadPage), `lead ${leadId} · ${JSON.stringify(ch).slice(0, 300)}`);
  check('and blocks submission', (await call(`/newspapers/${issue2.id}/transitions`, { method: 'POST', token: ds.token, body: { action: 'submit' } })).json.code === 'ISSUE_CHECKS_FAILED');

  section('Schedules');
  check('designers cannot manage schedules', (await call('/schedules', { method: 'POST', token: ds.token, body: {} })).status === 403);
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  r = await call('/schedules', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, templateId: tpl.id, daysOfWeek: [1, 2, 3, 4, 5, 6], deadlineTime: '22:30', effectiveFrom: today } });
  check('schedule saved (Mon–Sat)', r.status === 201);
  const g1 = (await call('/schedules/generate', { method: 'POST', token: sa, body: { days: 7 } })).json;
  const expected = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(today + 'T00:00:00Z') + (i + 1) * 86400000)).filter((d) => d.getUTCDay() !== 0 && ![D1, D2].includes(d.toISOString().slice(0, 10))).length; // issues created above already exist
  check('draft issues created for the next week’s publishing days (skipping Sunday and existing issues)', g1.created.length === expected, `${g1.created.length} vs ${expected}`);
  check('generation is idempotent', (await call('/schedules/generate', { method: 'POST', token: sa, body: { days: 7 } })).json.created.length === 0);
  const gen = (await call(`/newspapers/${g1.created[0]}`, { token: sa })).json;
  check('generated issue has four pages from the template', gen.pages.length === 4 && gen.templateVersion.template.familyKey === 'TT-CLE-001');
  const list = (await call(`/newspapers?editionId=${ed.id}`, { token: sa })).json;
  check('generated issues carry deadlines the evening before (22:30 IST)', list.filter((n) => g1.created.includes(n.id)).every((n) => n.deadlineAt && new Date(n.deadlineAt).toISOString().endsWith('17:00:00.000Z')));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
