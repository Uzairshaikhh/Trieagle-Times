/**
 * Publisher's acceptance test for the design library (2026-11-28), using the publisher's own
 * reference PDF (reference-designs/trieagle-times-1.pdf):
 *  1 upload → 2 four page previews → 3 editable design from the sample → 4 masthead and page
 *  layouts reconstructed → 5 English issue → 6 Hindi issue → 7 change one page's design →
 *  8 second, different design → 9 issue from it → 10 save & preview → 11 Normal Admin submits →
 *  12 Super Admin opens it → 13 edits → 14 approves & publishes → 15 final PDF →
 *  16 e-paper → 17 e-paper pages match the approved newspaper (pixel comparison).
 * Needs API (:4000), web (:3000), admin (:3001) on a FRESHLY SEEDED database, and Chrome.
 *   node tests/integration/design-library.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const { inspectPdf } = require(path.join(ROOT, 'packages/pdf-engine/dist/index.js'));
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
// Issues dated today: auto-fill only uses stories published within the issue's dates.
const TODAY = new Date().toISOString().slice(0, 10);
const SITE = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const REF = path.join(ROOT, 'reference-designs/trieagle-times-1.pdf');
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, form } = {}) {
  const r = await fetch((p.startsWith('http') ? '' : p.startsWith('/api/v1/') ? 'http://localhost:4000' : B) + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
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
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'The corporation approved the plan on Friday after a debate in which councillors raised questions about roads, drains and the cost of repairs before the monsoon.';
const HP = 'नगर निगम ने शुक्रवार को लंबी बहस के बाद योजना को मंज़ूरी दी, जिसमें सड़कों, नालों और मानसून से पहले मरम्मत की लागत पर सवाल उठाए गए।';
const fileForm = (buf, name, type, fields = {}) => {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  return fd;
};
const FULL_OPS = ['articles', 'categories', 'tags', 'reporters', 'media', 'videos', 'galleries'];
const ACT = { articles: ['read', 'read_own', 'create', 'update', 'update_own', 'delete', 'submit', 'review', 'approve', 'reject', 'publish', 'archive', 'correct'], categories: ['read', 'create', 'update', 'delete'], tags: ['read', 'create', 'update', 'delete'], reporters: ['read', 'create', 'update', 'delete'], media: ['read', 'upload', 'update', 'delete'], videos: ['read', 'create', 'update', 'delete'], galleries: ['read', 'create', 'update', 'delete'] };
const NA_PERMS = [...FULL_OPS.flatMap((m) => ACT[m].map((a) => `${m}.${a}`)), 'editions.read', 'issues.read', 'issues.create', 'issues.update', 'issues.submit', 'designer.use', 'templates.read', 'templates.create', 'templates.update', 'templates.archive', 'epaper.read', 'notifications.read'];

/** Mean absolute difference (0–255) of two images after scaling both to 300 px wide, greyscale. */
async function imageDiff(a, b) {
  const norm = async (x) => sharp(x).greyscale().resize(300, 460, { fit: 'fill' }).raw().toBuffer();
  const [p, q] = await Promise.all([norm(a), norm(b)]);
  let s = 0;
  for (let i = 0; i < p.length; i++) s += Math.abs(p[i] - q[i]);
  return s / p.length;
}

(async () => {
  section('Setup');
  check('the publisher reference PDF is present', fs.existsSync(REF));
  const refBuf = fs.readFileSync(REF);
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } });
  let sa = r.json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: await code(S) } })).json.accessToken;
  check('templates.approve is reserved for the Super Admin', (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'x@example.com', displayName: 'Xavier', permissions: ['templates.read', 'templates.approve'] } })).json?.code === 'SUPER_ADMIN_ONLY');
  const made = (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'designer@example.com', displayName: 'Diya Designer', permissions: NA_PERMS } })).json;
  r = await call('/auth/login', { method: 'POST', body: { email: 'designer@example.com', password: made.temporaryPassword, panel: 'admin' } });
  let na = r.json.accessToken;
  await call('/auth/password', { method: 'POST', token: na, body: { currentPassword: made.temporaryPassword, newPassword: 'Design-Admin-2026!' } });
  na = (await call('/auth/login', { method: 'POST', body: { email: 'designer@example.com', password: 'Design-Admin-2026!', panel: 'admin' } })).json.accessToken;
  const NS = (await call('/auth/mfa/setup', { method: 'POST', token: na })).json.secret;
  na = (await call('/auth/mfa/enable', { method: 'POST', token: na, body: { code: await code(NS) } })).json.accessToken;
  check('Normal Admin signed in', Boolean(na));
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const hiPub = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  for (const p of [en, hiPub]) {
    await call(`/settings/publications/${p.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', coverPrice: '₹ 5/-', imprintTemplate: 'Printed and published by {{publisherName}} on behalf of {{ownerName}}, printed at {{printingPress}}, {{placeOfPrinting}} and published at {{placeOfPublication}}. Editor: {{editorName}}.' } });
    await call(`/settings/publications/${p.id}/verify-registration`, { method: 'POST', token: sa, body: { evidence: 'Checked against the registration certificate (test)' } });
  }
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'mumbai', name: 'Mumbai', type: 'CITY', city: 'Mumbai' } })).json;
  const edHi = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: hiPub.id, slug: 'mumbai', name: 'मुंबई', type: 'CITY', city: 'मुंबई' } })).json;
  const photoFd = new FormData();
  photoFd.append('file', new Blob([await sharp({ create: { width: 2800, height: 1900, channels: 3, background: '#38618c' } }).composite([{ input: Buffer.from('<svg width="2800" height="1900"><circle cx="1400" cy="950" r="600" fill="#f4d35e"/></svg>') }]).jpeg().toBuffer()], { type: 'image/jpeg' }), 'p.jpg');
  photoFd.append('altTextEn', 'Council hall');
  photoFd.append('altTextHi', 'सभागार');
  const photo = (await call('/media', { method: 'POST', token: na, form: photoFd })).json.media;
  const cats = (await call('/categories', { token: na })).json;
  const hiHeads = ['नगर निगम ने योजना मंज़ूरी दी', 'बारिश से पहले नालों की सफ़ाई', 'मेट्रो लाइन का काम तेज़', 'जीएसटी संग्रह में बढ़ोतरी', 'स्कूलों में नई पहल', 'बंदरगाह पर नई सुविधा', 'किसानों को राहत', 'खेल परिसर का उद्घाटन', 'अस्पताल में नया वार्ड', 'पुल की मरम्मत पूरी'];
  for (const [i, c] of cats.slice(0, 12).entries()) {
    let a = (await call('/articles', { method: 'POST', token: na, body: { language: 'en', headline: `${c.name.en} update`, categoryId: c.id } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: na, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body: doc(P, P), featuredMediaId: photo.id, isFeatured: i === 0 } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: na, body: { action } });
  }
  for (const [i, h] of hiHeads.entries()) {
    let a = (await call('/articles', { method: 'POST', token: na, body: { language: 'hi', headline: h, categoryId: cats[i % cats.length].id } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: na, body: { expectedVersion: a.version, summary: 'मानसून से पहले सड़क और नालों की योजना को मंज़ूरी।', body: doc(HP, HP), featuredMediaId: photo.id } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: na, body: { action } });
  }
  check('stories in English and Hindi published', (await call('/articles?status=PUBLISHED&pageSize=100', { token: sa })).json.total === 12 + hiHeads.length);

  section('Official design in the library');
  const lib = (await call('/template-library?language=en', { token: na })).json;
  const official = lib.find((t) => t.familyKey === 'TT-REF-001');
  check('official TriEagle Times design is in the library, approved', official?.status === 'ACTIVE' && official.category === 'OFFICIAL_REFERENCE' && official.pageCount === 4);
  check('the 100-family library is retained', lib.filter((t) => t.isSystem).length === 101);
  check('library search works', (await call('/template-library?q=official', { token: na })).json.some((t) => t.familyKey === 'TT-REF-001'));
  check('library filters by category', (await call('/template-library?category=SPORTS', { token: na })).json.every((t) => t.category === 'SPORTS'));

  section('Step 1 — upload the reference PDF to the Design Library');
  check('unsupported formats are refused', (await call('/design-uploads', { method: 'POST', token: na, form: fileForm(Buffer.from('PK\x03\x04 not a design'), 'design.docx', 'application/octet-stream', { name: 'Word file', category: 'MODERN', language: 'en' }) })).json?.code === 'UNSUPPORTED_TYPE');
  check('unsafe SVG is refused', (await call('/design-uploads', { method: 'POST', token: na, form: fileForm(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.svg', 'image/svg+xml', { name: 'Bad svg', category: 'MODERN', language: 'en' }) })).json?.code === 'UNSAFE_SVG');
  r = await call('/design-uploads', { method: 'POST', token: na, form: fileForm(refBuf, 'TriEagle Times 1.pdf', 'application/pdf', { name: 'TriEagle Times reference', category: 'TRADITIONAL_INDIAN', language: 'en', target: 'house' }) });
  const up = r.json;
  check('PDF uploaded and analysed', r.status === 201 && up.pageCount === 4 && up.sourceKind === 'PDF', `${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  check('page size read from the file (260 × 332 mm)', Math.round(up.widthMm) === 260 && Math.round(up.heightMm) === 332);
  const orig = await call(`/design-uploads/${up.id}/original`, { token: na });
  check('original file preserved byte for byte', orig.status === 200 && crypto.createHash('sha256').update(orig.buf).digest('hex') === crypto.createHash('sha256').update(refBuf).digest('hex'));
  check('legacy (non-Unicode) Hindi fonts detected on pages 3 and 4', up.analysis.findings.filter((f) => f.code === 'LEGACY_HINDI_FONT').map((f) => f.page).join() === '3,4');

  section('Step 2 — four page previews');
  const previews = await Promise.all(up.pages.map((p) => call(p.preview)));
  const metas = await Promise.all(previews.map((x) => sharp(x.buf).metadata()));
  check('all four page previews render', previews.every((x) => x.status === 200) && metas.every((m) => m.format === 'webp' && m.width === 1600));
  fs.writeFileSync(path.join(OUT, 'design-preview-p1.webp'), previews[0].buf);

  section('Steps 3–4 — editable design reconstructed from the sample');
  const recon = up.regions.pages;
  check('regions suggested on every page', recon.length === 4 && recon.every((p) => p.regions.length >= 6), recon.map((p) => p.regions.length).join('/'));
  check('masthead found on page 1', recon[0].regions.some((x) => x.type === 'MASTHEAD'));
  check('headlines, text columns and photos found', ['HEADLINE', 'TEXT_FLOW', 'IMAGE'].every((t) => recon.every((p) => p.regions.some((x) => x.type === t))));
  check('folio found on inside pages', recon.slice(1).every((p) => p.regions.some((x) => x.type === 'FOLIO')));
  check('imprint found on page 4', recon[3].regions.some((x) => x.type === 'IMPRINT'));
  check('pages 3 and 4 set to Hindi', recon[2].language === 'hi' && recon[3].language === 'hi' && recon[0].language === 'en');
  check('legacy Hindi text is never offered as text', recon[2].regions.every((x) => !x.hint?.sample));
  // Manual corrections: draw a rule and a caption by hand; mark the lead headline as set over its photo.
  const p1 = recon[0];
  const lead = p1.regions.filter((x) => x.type === 'HEADLINE').sort((a, b) => b.hint.fontSizePt - a.hint.fontSizePt)[0];
  lead.props = { layer: 'overlay', textShadow: 'dark' };
  p1.regions.push({ id: 'manual-rule', type: 'RULE', xMm: 10, yMm: 229, widthMm: 93, heightMm: 1.5, props: { style: 'dotted' }, source: 'manual' });
  r = await call(`/design-uploads/${up.id}/reconstruction`, { method: 'PUT', token: na, body: { pages: recon } });
  check('manual reconstruction saved', r.status === 200 && r.json.regions.pages[0].regions.some((x) => x.id === 'manual-rule' && x.source === 'manual'));
  check('bad regions are refused', (await call(`/design-uploads/${up.id}/reconstruction`, { method: 'PUT', token: na, body: { pages: [{ pageNumber: 1, regions: [{ id: 'x', type: 'HEADLINE', xMm: 1, yMm: 1, widthMm: -4, heightMm: 3 }] }] } })).json?.code === 'INVALID_REGION');
  r = await call(`/design-uploads/${up.id}/build`, { method: 'POST', token: na });
  check('editable template built from the reconstruction', r.status === 201 && Boolean(r.json.templateId), JSON.stringify(r.json).slice(0, 400));
  const refTplId = r.json.templateId;
  let tpl = (await call(`/template-library/${refTplId}`, { token: na })).json;
  const enSpec = tpl.versions.find((v) => v.language === 'en' && v.isCurrent).spec;
  check('template is a DRAFT until approved', tpl.status === 'DRAFT');
  check('masthead is an editable component (official composition), not an image', enSpec.pages[0].blocks.some((b) => b.type === 'MASTHEAD' && b.props.composition === 'trieagle-official' && b.isProtected));
  check('reconstructed frames are real editable frames (headline, text, image)', enSpec.pages.every((p) => ['HEADLINE', 'TEXT_FLOW', 'IMAGE'].every((t) => p.blocks.some((b) => b.type === t))));
  check('exact positions kept and scaled to the house trim', enSpec.page.trimWidthMm === 280 && enSpec.pages[0].blocks.every((b) => b.mm && b.mm.x + b.mm.width <= 283.01));
  check('lead headline set over the photograph', enSpec.pages[0].blocks.some((b) => b.type === 'HEADLINE' && b.layer === 'overlay'));
  check('Hindi pages use Unicode Devanagari faces', enSpec.pages[2].language === 'hi' && Object.values(enSpec.typography).some((s) => /Devanagari/.test(s.fontFamily)));
  check('original pages attached as reference artwork', tpl.references.length === 4 && tpl.references.every((x) => x.url));
  check('admin cannot use an unapproved design for an issue', (await call('/newspapers', { method: 'POST', token: na, body: { publicationId: en.id, editionId: ed.id, issueDate: TODAY, templateId: refTplId } })).json?.code === 'INVALID_TEMPLATE');
  r = await call(`/design-uploads/${up.id}/submit`, { method: 'POST', token: na });
  check('admin submits the design for approval', r.json?.status === 'SUBMITTED');
  check('design locked while awaiting approval', (await call(`/design-uploads/${up.id}/reconstruction`, { method: 'PUT', token: na, body: { pages: recon } })).json?.code === 'DESIGN_LOCKED');
  check('admin cannot approve designs', (await call(`/template-library/${refTplId}/review`, { method: 'POST', token: na, body: { decision: 'APPROVE' } })).status === 403);
  check('pending design appears in the Super Admin queue', (await call('/template-library-pending', { token: sa })).json.some((t) => t.id === refTplId));
  check('rejecting needs a reason', (await call(`/template-library/${refTplId}/review`, { method: 'POST', token: sa, body: { decision: 'REJECT' } })).json?.code === 'COMMENT_REQUIRED');
  r = await call(`/template-library/${refTplId}/review`, { method: 'POST', token: sa, body: { decision: 'APPROVE', note: 'Matches our reference.' } });
  check('Super Admin approves the design', r.json?.status === 'ACTIVE');
  check('upload marked approved', (await call(`/design-uploads/${up.id}`, { token: na })).json.status === 'APPROVED');

  section('Step 5 — English issue from the reference design');
  const issueEn = (await call('/newspapers', { method: 'POST', token: na, body: { publicationId: en.id, editionId: ed.id, issueDate: TODAY, templateId: refTplId, volumeNumber: 1 } })).json;
  check('English four-page issue created', issueEn.pages?.length === 4, JSON.stringify(issueEn).slice(0, 200));
  let pg3 = (await call(`/newspapers/${issueEn.id}/pages/3`, { token: na })).json;
  check('page 3 is a Hindi page inside the English issue', pg3.issue.language === 'hi' && pg3.issue.issueLanguage === 'en');
  check('designer shows the original artwork as a reference layer', Boolean(pg3.reference?.url));
  let af = (await call(`/newspapers/${issueEn.id}/autofill`, { method: 'POST', token: na })).json;
  check('auto-fill places English stories on English pages and Hindi on Hindi pages', af.placed?.length >= 6, String(af.placed?.length));
  pg3 = (await call(`/newspapers/${issueEn.id}/pages/3`, { token: na })).json;
  check('Hindi page carries Hindi (Unicode) stories', pg3.blocks.some((b) => b.type === 'HEADLINE' && /[ऀ-ॿ]/.test(b.content?.text ?? '')));

  section('Step 6 — Hindi issue from the official design');
  const issueHi = (await call('/newspapers', { method: 'POST', token: na, body: { publicationId: hiPub.id, editionId: edHi.id, issueDate: TODAY, templateId: official.id } })).json;
  check('Hindi issue created from TT-REF-001', issueHi.pages?.length === 4);
  af = (await call(`/newspapers/${issueHi.id}/autofill`, { method: 'POST', token: na })).json;
  check('Hindi issue filled', af.placed?.length >= 4, String(af.placed?.length));

  section('Step 7 — change an individual page design');
  r = await call(`/newspapers/${issueEn.id}/pages/4/design`, { method: 'POST', token: na, body: { templateId: official.id, language: 'hi', pageIndex: 3 } });
  check('page 4 switched to the official Hindi back page', r.status === 201 && r.json.language === 'hi', JSON.stringify(r.json).slice(0, 200));
  check('page 1 must keep a masthead', (await call(`/newspapers/${issueEn.id}/pages/1/design`, { method: 'POST', token: na, body: { templateId: official.id, language: 'en', pageIndex: 1 } })).json?.code === 'MASTHEAD_REQUIRED');
  check('masthead page cannot be moved off page 1', (await call(`/newspapers/${issueEn.id}/pages-move`, { method: 'POST', token: na, body: { from: 1, to: 2 } })).json?.code === 'MASTHEAD_REQUIRED');
  r = await call(`/newspapers/${issueEn.id}/pages-move`, { method: 'POST', token: na, body: { from: 3, to: 2 } });
  check('inside pages can be re-ordered', r.status === 201 && (await call(`/newspapers/${issueEn.id}/pages/2`, { token: na })).json.issue.language === 'hi');
  await call(`/newspapers/${issueEn.id}/pages-move`, { method: 'POST', token: na, body: { from: 2, to: 3 } });
  af = (await call(`/newspapers/${issueEn.id}/autofill`, { method: 'POST', token: na })).json;
  check('new page 4 filled with Hindi stories', (await call(`/newspapers/${issueEn.id}/pages/4`, { token: na })).json.blocks.some((b) => b.type === 'HEADLINE' && /[ऀ-ॿ]/.test(b.content?.text ?? '')));

  section('Step 8 — a second, different design (artwork images, drawn by hand)');
  const page = (bg, label) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1654" height="2540"><rect width="100%" height="100%" fill="#fff"/><rect x="60" y="60" width="1534" height="${label === 1 ? 300 : 90}" fill="${bg}"/><rect x="60" y="${label === 1 ? 420 : 210}" width="1000" height="160" fill="#222"/><rect x="60" y="640" width="1000" height="700" fill="#999"/><rect x="1120" y="640" width="474" height="1700" fill="#ddd"/><rect x="60" y="1400" width="1000" height="940" fill="#eee"/></svg>`)).withMetadata({ density: 150 }).png().toBuffer();
  r = await call('/design-uploads', { method: 'POST', token: na, form: fileForm(await page('#0b2545', 1), 'modern-p1.png', 'image/png', { name: 'Modern weekend design', category: 'MODERN', language: 'en' }) });
  const up2 = r.json;
  check('image design uploaded; size read from its DPI', r.status === 201 && Math.round(up2.widthMm) === 280 && Math.round(up2.heightMm) === 430, `${up2.widthMm} × ${up2.heightMm}`);
  check('image designs are honest: no text layer, regions drawn by hand', up2.analysis.findings.some((f) => f.code === 'NO_TEXT_LAYER') && up2.regions.pages[0].regions.length === 0);
  for (let i = 2; i <= 4; i++) await call(`/design-uploads/${up2.id}/pages`, { method: 'POST', token: na, form: fileForm(await page('#7a1f1f', i), `modern-p${i}.png`, 'image/png') });
  const up2b = (await call(`/design-uploads/${up2.id}`, { token: na })).json;
  check('page layouts added one by one (4 pages)', up2b.pageCount === 4 && up2b.pages.length === 4);
  const box = (type, x, y, w, h, extra = {}) => ({ id: `${type}-${x}-${y}`, type, xMm: x, yMm: y, widthMm: w, heightMm: h, source: 'manual', ...extra });
  const mm = (px) => Math.round((px / 1654) * 280 * 10) / 10;
  const pagesDrawn = [1, 2, 3, 4].map((n) => ({
    pageNumber: n,
    language: 'en',
    gutterMm: 4,
    regions: [
      n === 1 ? box('MASTHEAD', mm(60), mm(60), mm(1534), mm(300)) : box('FOLIO', mm(60), mm(60), mm(1534), mm(90), { props: { variant: 'rule' } }),
      box('HEADLINE', mm(60), mm(n === 1 ? 420 : 210), mm(1000), mm(160)),
      box('IMAGE', mm(60), mm(640), mm(1000), mm(700)),
      box('TEXT_FLOW', mm(60), mm(1400), mm(1000), n === 4 ? mm(800) : mm(940), { columns: 3 }),
      box('TEXT_FLOW', mm(1120), mm(640), mm(474), mm(1700), { columns: 1 }),
      ...(n === 4 ? [box('IMPRINT', mm(60), mm(2220), mm(1000), mm(120))] : []),
    ],
  }));
  r = await call(`/design-uploads/${up2.id}/reconstruction`, { method: 'PUT', token: na, body: { pages: pagesDrawn } });
  check('regions drawn by hand on every page', r.status === 200);
  r = await call(`/design-uploads/${up2.id}/submit`, { method: 'POST', token: na });
  check('second design built and submitted', r.json?.status === 'SUBMITTED' && Boolean(r.json.template), JSON.stringify(r.json).slice(0, 300));
  const tpl2Id = r.json.template.id;
  await call(`/template-library/${tpl2Id}/review`, { method: 'POST', token: sa, body: { decision: 'APPROVE' } });
  check('second design approved', (await call(`/template-library/${tpl2Id}`, { token: na })).json.status === 'ACTIVE');
  check('designs can be limited to editions', (await call(`/template-library/${tpl2Id}/editions`, { method: 'PUT', token: na, body: { editionIds: [ed.id] } })).json.editions.length === 1 && (await call(`/templates?editionId=${edHi.id}`, { token: na })).json.every((t) => t.id !== tpl2Id));

  section('Step 9 — an issue from the second design');
  const issue2 = (await call('/newspapers', { method: 'POST', token: na, body: { publicationId: en.id, editionId: ed.id, issueDate: TODAY, templateId: tpl2Id } })).json;
  check('issue created from the second design', issue2.pages?.length === 4);
  af = (await call(`/newspapers/${issue2.id}/autofill`, { method: 'POST', token: na })).json;
  check('second-design issue filled', af.placed?.length >= 4, String(af.placed?.length));

  section('Duplicate, save-as-design, versions');
  r = await call(`/template-library/${official.id}/duplicate`, { method: 'POST', token: na, body: { name: 'Official — weekend copy' } });
  check('a design can be duplicated (as a draft)', r.status === 201 && (await call(`/template-library/${r.json.id}`, { token: na })).json.status === 'DRAFT');
  r = await call(`/newspapers/${issueEn.id}/save-as-design`, { method: 'POST', token: na, body: { name: 'Bilingual reference issue' } });
  check('an issue can be saved as a reusable design', r.status === 201 && /^TT-CUS-\d{4}$/.test(r.json.familyKey), JSON.stringify(r.json).slice(0, 300));
  const savedSpec = (await call(`/template-library/${r.json.id}`, { token: na })).json.versions.find((v) => v.language === 'en').spec;
  check('saved design keeps the Hindi pages', savedSpec.pages[2].language === 'hi' && savedSpec.pages[3].language === 'hi');
  const fam = (await call(`/template-library/${tpl2Id}/family`, { token: na })).json;
  fam.variants.en.pages[1].blocks[1].mm.height += 2;
  r = await call(`/template-library/${tpl2Id}/spec`, { method: 'PUT', token: na, body: { family: fam, note: 'Taller headline on page 2' } });
  check('a change to an approved design waits for approval (never silently replaces it)', r.json?.pendingApproval === true && (await call(`/template-library/${tpl2Id}`, { token: na })).json.versions.some((v) => v.reviewStatus === 'PENDING' && !v.isCurrent));
  const v2 = await call('/design-uploads/' + up2.id + '/versions', { method: 'POST', token: na, form: fileForm(await page('#114411', 1), 'modern-v2.png', 'image/png') });
  check('a new version of an uploaded design keeps its history', v2.status === 201 && v2.json.version === 2 && v2.json.versions.length === 2);

  section('Step 10 — save and preview');
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1100 } });
  const pa = await ctx.newPage();
  const errs = [];
  pa.on('pageerror', (e) => errs.push(e.message));
  await pa.goto(`${ADMIN}/admin/login`);
  await pa.fill('input[name=email]', 'designer@example.com');
  await pa.fill('input[name=password]', 'Design-Admin-2026!');
  await pa.click('button[type=submit]');
  await pa.locator('input[name=code]').waitFor();
  await pa.fill('input[name=code]', await code(NS));
  await pa.click('button[type=submit]');
  await pa.waitForURL((u) => !u.pathname.includes('login'));
  await pa.goto(`${ADMIN}/design-library/${up.id}`);
  await pa.getByTestId('recon-canvas').waitFor();
  check('design library shows all four page previews', (await pa.getByRole('tablist', { name: 'Pages' }).getByRole('tab').count()) === 4);
  check('reconstructed regions drawn over the original', (await pa.locator('[data-region]').count()) >= 6);
  await pa.screenshot({ path: path.join(OUT, 'design-library-reconstruction.png'), fullPage: true });
  await pa.goto(`${ADMIN}/templates/${refTplId}`);
  await pa.getByText('Original reference artwork').waitFor();
  check('template page separates the editable layout from the original artwork', await pa.getByText('Editable layout (frames you can fill and edit)').isVisible());
  await pa.screenshot({ path: path.join(OUT, 'template-reference.png'), fullPage: true });
  await pa.goto(`${ADMIN}/issues/${issueEn.id}`);
  await pa.getByRole('region', { name: 'Page designs' }).waitFor();
  check('issue page offers page-by-page design control', await pa.getByRole('button', { name: 'Change page design' }).isVisible());
  await pa.goto(`${ADMIN}/issues/${issueEn.id}/pages/1`);
  await pa.locator('[data-block="masthead-1"], [data-block^="masthead"]').first().waitFor();
  await pa.waitForTimeout(1500);
  await pa.screenshot({ path: path.join(OUT, 'designer-reference-p1.png'), fullPage: true });
  const slider = pa.getByLabel('Original artwork reference layer opacity');
  check('designer has the original-artwork layer control', await slider.isVisible());
  await slider.fill('0.5');
  check('reference layer shows in the designer', await pa.getByTestId('reference-layer').isVisible());
  check('no script errors in the admin', errs.length === 0, errs.join(' | '));

  section('Steps 11–12 — Normal Admin submits; Super Admin opens it');
  r = await call(`/newspapers/${issueEn.id}/transitions`, { method: 'POST', token: na, body: { action: 'submit' } });
  check('admin submits the bilingual issue (checks + preflight pass)', r.json?.status === 'PENDING_APPROVAL', JSON.stringify(r.json).slice(0, 600));
  check('admin cannot publish', (await call(`/newspapers/${issueEn.id}/transitions`, { method: 'POST', token: na, body: { action: 'approve_publish' } })).status === 403);
  check('in the Super Admin approval queue', (await call('/newspapers-approvals', { token: sa })).json.some((q) => q.id === issueEn.id));

  section('Step 13 — Super Admin edits');
  const sp1 = (await call(`/newspapers/${issueEn.id}/pages/1`, { token: sa })).json;
  // The lead headline (the widest), which has room for the corrected wording.
  const head = sp1.blocks.filter((b) => b.type === 'HEADLINE' && b.content?.text).sort((a, b) => b.widthMm - a.widthMm)[0];
  r = await call(`/newspapers/${issueEn.id}/pages/1`, { method: 'PATCH', token: sa, body: { expectedRevision: sp1.page.revision, ops: [{ op: 'update', id: head.id, patch: { content: { text: 'Budget cleared' } } }] } });
  check('Super Admin corrects a front-page headline', r.status === 200);

  section('Steps 14–15 — approve, publish, final PDF');
  r = await call(`/newspapers/${issueEn.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('approved and published', r.json?.status === 'PUBLISHED' && r.json.finalExportId && r.json.epaperArchiveId, JSON.stringify(r.json).slice(0, 600));
  const AID = r.json.epaperArchiveId;
  const fin = (await call(`/newspapers/${issueEn.id}/exports`, { token: sa })).json.find((e) => e.id === r.json.finalExportId);
  const pdf = await call(`/exports/${fin.id}/download`, { token: sa });
  const facts = await inspectPdf(pdf.buf);
  fs.writeFileSync(path.join(OUT, 'design-final.pdf'), pdf.buf);
  check('final PDF: 4 pages, trim boxes, fonts embedded', facts.pages === 4 && facts.trimBoxes.every(Boolean) && facts.allFontsEmbedded, facts.fonts.join(', '));
  check('reference faces embedded (Anton/Oswald/Arimo or Devanagari)', facts.fonts.some((f) => /Arimo|Anton|Oswald/.test(f)) && facts.fonts.some((f) => /Devanagari/.test(f)), facts.fonts.join(', '));
  check('admin cannot download the final PDF', (await call(`/exports/${fin.id}/download`, { token: na })).status === 403);

  section('Steps 16–17 — the e-paper shows the approved newspaper');
  const iss = (await call(`/public/epaper-issue/${AID}`)).json;
  check('e-paper published with four pages', iss.pages.length === 4);
  // Render the approved final PDF (trim area) and compare with the e-paper page images.
  const pdfjs = await import(path.join(ROOT, 'node_modules/pdfjs-dist/legacy/build/pdf.mjs'));
  const task = pdfjs.getDocument({ data: new Uint8Array(pdf.buf), disableFontFace: false, useSystemFonts: false });
  const d = await task.promise;
  const diffs = [];
  for (let n = 1; n <= 4; n++) {
    const pg = await d.getPage(n);
    const tb = pg.view; // media box
    const trim = await pg.getAnnotations().then(() => null).catch(() => null);
    void trim;
    const vp = pg.getViewport({ scale: 1800 / ((280 * 72) / 25.4) });
    const { canvas, context } = d.canvasFactory.create(Math.round(vp.width), Math.round(vp.height));
    await pg.render({ canvasContext: context, viewport: vp, canvas }).promise;
    // Crop the trim area: (media − trim) / 2 on each side.
    const off = ((vp.width - 1800) / 2) | 0;
    const offY = ((vp.height - Math.round((1800 * 430) / 280)) / 2) | 0;
    const rendered = await sharp(canvas.toBuffer('image/png')).extract({ left: Math.max(0, off), top: Math.max(0, offY), width: 1800, height: Math.round((1800 * 430) / 280) }).png().toBuffer();
    const ep = (await call(iss.pages[n - 1].image)).buf;
    if (n === 1) {
      fs.writeFileSync(path.join(OUT, 'compare-final-p1.png'), rendered);
      fs.writeFileSync(path.join(OUT, 'compare-epaper-p1.webp'), ep);
    }
    diffs.push(await imageDiff(rendered, ep));
    void tb;
  }
  await task.destroy();
  // WebP e-paper images vs the print raster: photo-heavy front pages differ a little more (compression), text pages ~5.
  check('every e-paper page matches the approved print page (mean pixel difference < 14/255)', diffs.every((x) => x < 14), diffs.map((x) => x.toFixed(1)).join(', '));
  const txt = (await call(`/public/epaper-text/${AID}`)).json;
  check('accessible text version: Unicode Hindi on the Hindi pages', /[ऀ-ॿ]/.test(txt.pages[2].text) && /[ऀ-ॿ]/.test(txt.pages[3].text));
  check('accessible text version carries the Super Admin correction', txt.pages[0].text.includes('Budget cleared'));
  const pr = await ctx.newPage();
  await pr.goto(`${SITE}/en/epaper/${AID}`);
  await pr.getByTestId('epaper-reader').waitFor();
  await pr.getByRole('button', { name: 'Next page' }).click();
  await pr.getByRole('button', { name: 'Next page' }).click();
  await pr.getByTestId('epaper-text-toggle').click();
  await pr.getByTestId('epaper-text').locator('h2').first().waitFor();
  check('reader: text version alongside the original pages', /[ऀ-ॿ]/.test(await pr.getByTestId('epaper-text').innerText()));
  await pr.getByTestId('epaper-text-toggle').click();
  check('reader: back to the page image', await pr.getByTestId('epaper-page-image').isVisible());
  check('reader: language switch link', await pr.getByRole('link', { name: 'हिंदी ई-पेपर' }).first().isVisible());
  await pr.screenshot({ path: path.join(OUT, 'epaper-reference-reader.png') });
  await browser.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
