/**
 * Phase 9 print production suite: preflight, proof/print PDFs, print boxes, fonts, the
 * print-ready gate and render-token security. Needs API (:4000) and admin (:3001) on a
 * FRESHLY SEEDED database, and Chrome for the renderer.   node tests/integration/print.e2e.cjs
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
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, form, raw } = {}) {
  const r = await fetch((raw ? '' : B) + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, headers: r.headers, json: ct.includes('json') ? await r.json().catch(() => null) : null, buf: ct.includes('json') ? null : Buffer.from(await r.arrayBuffer()) };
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
const P = 'The corporation approved the plan on Friday after a debate in which councillors raised questions about roads and drains.';

(async () => {
  section('Setup');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const dsU = (await call('/users', { method: 'POST', token: sa, body: { email: 'ds9@example.com', displayName: 'Dina Designer', roleIds: [roles.find((r) => r.key === 'NEWSPAPER_DESIGNER').id] } })).json;
  const ds = await enrol('ds9@example.com', dsU.temporaryPassword, 'Print-Designer-Nine-26');
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  await call(`/settings/publications/${en.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} on behalf of {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
  await call(`/settings/publications/${en.id}/verify-registration`, { method: 'POST', token: sa, body: { evidence: 'Checked against the registration certificate (test)' } });
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'kalyan', name: 'Kalyan', type: 'CITY' } })).json;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const fd = new FormData();
  fd.append('file', new Blob([await sharp({ create: { width: 3600, height: 2400, channels: 3, background: '#2d4a6b' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'big.jpg');
  fd.append('altTextEn', 'Council hall');
  const photo = (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  const mk = async (cat, headline, paras, featured) => {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline, categoryId: cats[cat] } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A summary long enough to publish.', body: doc(...paras), featuredMediaId: photo.id, featuredCaption: 'Councillors on Friday', isFeatured: Boolean(featured) } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return a;
  };
  const lead = await mk('national', 'Budget passed', [P, P], true);
  for (const [cat, h] of [['national', 'Rail plan'], ['politics', 'Polls set'], ['city', 'Tax camp'], ['sports', 'Hosts win'], ['business', 'Sales rise'], ['state', 'Dams full'], ['legal', 'Court notice']]) await mk(cat, h, [P]);
  const tpl = (await call('/templates', { token: sa })).json.find((t) => t.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-04', templateId: tpl.id } })).json;
  await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: ds });

  section('Render tokens');
  check('print data needs a token', (await call(`/print-data/${issue.id}`)).status === 403);
  check('a forged token is refused', (await call(`/print-data/${issue.id}?token=eyJpIjoieCJ9.forged`)).status === 403);

  section('New headline fonts and colours print');
  {
    const pg = (await call(`/newspapers/${issue.id}/pages/1`, { token: ds })).json;
    const heads = pg.blocks.filter((b) => ['HEADLINE', 'KICKER', 'SECTION_LABEL', 'SUBHEADLINE', 'CAPTION', 'BYLINE'].includes(b.type) && (b.content?.text ?? '').trim()).sort((a, b) => (a.type === 'HEADLINE' ? 0 : 1) - (b.type === 'HEADLINE' ? 0 : 1));
    const pick = [['Abril Fatface', 400, '#c8102e'], ['Bebas Neue', 400, '#0b2545'], ['Rozha One', 400, '#15803d']];
    const ops = heads.slice(0, 3).map((b, i) => ({ op: 'update', id: b.id, patch: { style: { fontFamily: pick[i][0], fontWeight: pick[i][1], color: pick[i][2] } } }));
    const r0 = await call(`/newspapers/${issue.id}/pages/1`, { method: 'PATCH', token: ds, body: { expectedRevision: pg.page.revision, ops } });
    check('three headlines set in new fonts and colours', r0.status === 200 && ops.length === 3, `${r0.status} ${heads.length} with text`);
  }

  section('Preflight');
  const t0 = Date.now();
  let r = await call(`/newspapers/${issue.id}/preflight`, { method: 'POST', token: ds });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  check('designer runs preflight', r.status === 201 && r.json?.id, `${r.status} ${JSON.stringify(r.json).slice(0, 300)}`);
  const rep = r.json;
  const items = rep?.results?.items ?? [];
  const errs = items.filter((i) => i.level === 'error');
  check('preflight passes for a clean issue', rep?.passed === true, `${secs}s · ${errs.map((e) => e.message).join(' | ').slice(0, 400)}`);
  // The publisher's high-resolution logo (2101 px wide) is sharp enough at masthead size: no warning.
  check('high-resolution masthead logo: no low-resolution warning', !items.some((i) => i.code === 'LOGO-RESOLUTION' && i.level === 'warning'), JSON.stringify(items.find((i) => i.code === 'LOGO-RESOLUTION')));
  check('empty frames reported as warnings', items.some((i) => i.code === 'EMPTY-FRAME' && i.level === 'warning'));
  check('colour output stated honestly (RGB, not PDF/X)', items.some((i) => i.code === 'COLOUR_RGB' && /not described as PDF\/X/.test(i.message)));
  check('report records PDF facts', rep?.results?.pdf?.pages === 4 && rep.results.pdf.allFontsEmbedded === true, JSON.stringify(rep?.results?.pdf?.fonts));

  section('Proof PDF');
  let ex = (await call(`/newspapers/${issue.id}/exports`, { token: ds })).json;
  const proof = ex.find((e) => e.kind === 'PROOF' && e.status === 'SUCCEEDED');
  check('preflight leaves a proof PDF', Boolean(proof));
  const dl = await call(`/exports/${proof.id}/download`, { token: ds });
  check('proof downloads as PDF', dl.status === 200 && dl.headers.get('content-type') === 'application/pdf' && dl.buf.subarray(0, 5).toString() === '%PDF-');
  fs.writeFileSync(path.join(OUT, 'proof.pdf'), dl.buf);
  // Direct download link (what the admin's Download button uses): short-lived, signed, no login header needed.
  const lk = await call(`/exports/${proof.id}/link`, { method: 'POST', token: ds });
  check('a download link is issued', lk.status === 201 || lk.status === 200, JSON.stringify(lk.json).slice(0, 200));
  const viaLink = await call(lk.json.url.replace(/^\/api\/v1/, ''), {});
  check('the link downloads the same PDF without a login header', viaLink.status === 200 && viaLink.headers.get('content-type') === 'application/pdf' && viaLink.buf.length === dl.buf.length && /attachment; filename=".+\.pdf"/.test(viaLink.headers.get('content-disposition') ?? ''));
  check('a tampered link is refused', (await call(lk.json.url.replace(/^\/api\/v1/, '').replace(/sig=(.)/, (_, c) => `sig=${c === 'x' ? 'y' : 'x'}`), {})).status === 403);
  check('a link without signature is refused', (await call(`/exports/${proof.id}/file`, {})).status === 403);
  const facts = await inspectPdf(dl.buf);
  const mm = (pt) => pt / (72 / 25.4);
  check('four pages at trim + bleed + slug (254×381 + 2×(3+10) mm)', facts.pages === 4 && facts.sizesPt.every((s) => Math.abs(mm(s.width) - 280) < 0.5 && Math.abs(mm(s.height) - 407) < 0.5), facts.sizesPt.map((s) => `${mm(s.width).toFixed(1)}×${mm(s.height).toFixed(1)}`).join(','));
  check('TrimBox and BleedBox on every page', facts.trimBoxes.every(Boolean) && facts.bleedBoxes.every(Boolean), String(facts.trimBoxes[0]));
  const trim = String(facts.trimBoxes[0]).match(/[\d.]+/g).map(Number);
  check('TrimBox is exactly 254 × 381 mm (10 × 15 in)', Math.abs(mm(trim[2] - trim[0]) - 254) < 0.2 && Math.abs(mm(trim[3] - trim[1]) - 381) < 0.2, trim.map((x) => mm(x).toFixed(1)).join(','));
  check('fonts embedded (Source Serif, Inter)', facts.allFontsEmbedded && facts.fonts.some((f) => /SourceSerif/i.test(f)) && facts.fonts.some((f) => /Inter/i.test(f)), facts.fonts.join(','));
  check('the new headline fonts are embedded in the PDF (Abril Fatface, Bebas Neue, Rozha One)', facts.allFontsEmbedded && [/AbrilFatface/i, /BebasNeue/i, /RozhaOne/i].every((re) => facts.fonts.some((f) => re.test(f))), facts.fonts.join(','));
  check('proof is labelled in the metadata', /PROOF/.test(facts.title ?? ''));

  section('Print rendition');
  // The proof must embed photos from the full-resolution print rendition, not the 2000 px web rendition.
  const widths = [...dl.buf.toString('latin1').matchAll(/\/Width\s+(\d+)/g)].map((m) => Number(m[1]));
  check('photos are embedded at full resolution, not the 2000 px web size', Math.max(...widths) >= 3000, `max image width ${Math.max(...widths)} px`);

  section('Print PDF: only through Super Admin approval');
  check('print PDF refused before approval', (await call(`/newspapers/${issue.id}/exports`, { method: 'POST', token: sa, body: { kind: 'PRINT' } })).json.code === 'NOT_APPROVED');
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: ds, body: { action: 'submit' } });
  check('designer submits (preflight runs again and passes)', r.json.status === 'PENDING_APPROVAL', JSON.stringify(r.json).slice(0, 300));
  check('designers cannot approve', (await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: ds, body: { action: 'approve_publish' } })).status === 403);
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('Super Admin approves and publishes; the final PDF is produced', r.json.status === 'PUBLISHED' && Boolean(r.json.finalExportId), JSON.stringify(r.json).slice(0, 200));
  check('designers cannot make print files', (await call(`/newspapers/${issue.id}/exports`, { method: 'POST', token: ds, body: { kind: 'PRINT' } })).status === 403);
  const pdl = await call(`/exports/${r.json.finalExportId}/download`, { token: sa });
  check('designers cannot download print files', (await call(`/exports/${r.json.finalExportId}/download`, { token: ds })).status === 403);
  check('designers cannot get a link to print files', (await call(`/exports/${r.json.finalExportId}/link`, { method: 'POST', token: ds })).status === 403);
  const pf = await inspectPdf(pdl.buf);
  check('print PDF: 4 pages, boxes, fonts, no proof label', pf.pages === 4 && pf.trimBoxes.every(Boolean) && pf.allFontsEmbedded && !/PROOF/.test(pf.title ?? ''));
  fs.writeFileSync(path.join(OUT, 'print.pdf'), pdl.buf);
  r = await call(`/newspapers/${issue.id}/exports`, { method: 'POST', token: sa, body: { kind: 'PRINT' } });
  check('Super Admin can regenerate the final PDF of a published issue', r.json?.status === 'SUCCEEDED', JSON.stringify(r.json).slice(0, 200));
  check('downloads are audit-logged', JSON.stringify((await call('/audit?action=issue.export.download', { token: sa })).json).includes('issue.export.download'));

  section('A failing preflight blocks submission');
  const issue2 = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-08', templateId: tpl.id } })).json;
  await call(`/newspapers/${issue2.id}/autofill`, { method: 'POST', token: ds });
  const long = await mk('national', 'An extremely long headline that cannot possibly fit into the small slot it is placed in on the front page of tomorrow’s edition', Array.from({ length: 30 }, () => P));
  const q1 = (await call(`/newspapers/${issue2.id}/pages/1`, { token: ds })).json;
  await call(`/newspapers/${issue2.id}/pages/1/unplace`, { method: 'POST', token: ds, body: { group: 'brief', expectedRevision: q1.page.revision } });
  const q1b = (await call(`/newspapers/${issue2.id}/pages/1`, { token: ds })).json;
  r = await call(`/newspapers/${issue2.id}/pages/1/place`, { method: 'POST', token: ds, body: { group: 'brief', articleId: long.id, expectedRevision: q1b.page.revision } });
  check('long story placed in a small slot', r.status === 201, String(r.status));
  r = await call(`/newspapers/${issue2.id}/preflight`, { method: 'POST', token: ds });
  const bad = r.json;
  check('preflight fails on overset text', bad.passed === false && bad.results.items.some((i) => i.code === 'PRINT-NO-OVERFLOW' && i.page === 1), JSON.stringify(bad.results.items.filter((i) => i.level === 'error')).slice(0, 300));
  check('preflight fails on a headline that cannot fit', bad.results.items.some((i) => /does not fit even at/.test(i.message)));
  r = await call(`/newspapers/${issue2.id}/transitions`, { method: 'POST', token: ds, body: { action: 'submit' } });
  check('submission refused while preflight fails', r.status === 409 && r.json.code === 'PREFLIGHT_FAILED' && r.json.details.length > 0);
  check('the issue stays in design', (await call(`/newspapers/${issue2.id}`, { token: ds })).json.status === 'IN_DESIGN');

  console.log(`\nPDFs: ${OUT}\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
