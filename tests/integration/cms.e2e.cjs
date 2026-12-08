/**
 * Phase 2 CMS end-to-end suite against a RUNNING API on a FRESHLY SEEDED database.
 *
 *   npm run db:deploy && npm run db:seed && npm run start -w @trieagle/api
 *   node tests/integration/cms.e2e.cjs
 *
 * Covers users (no privilege escalation, forced password change), the editorial
 * workflow end to end, ownership scoping, optimistic locking, versions, corrections,
 * Hindi slugs, story groups, media (type sniffing, EXIF/GPS stripping, signed URLs),
 * taxonomy, settings and the audit trail. Takes ~1–2 minutes (TOTP steps).
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const BASE = process.env.API_URL ?? 'http://localhost:4000';
const B = BASE + '/api/v1';

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`); };
const section = (s) => console.log(`\n── ${s}`);

async function call(path, { method = 'GET', body, token, form } = {}) {
  const h = { 'x-tt-csrf': '1' };
  if (token) h.authorization = `Bearer ${token}`;
  if (body) h['content-type'] = 'application/json';
  const res = await fetch(path.startsWith('http') ? path : B + path, { method, headers: h, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const ct = res.headers.get('content-type') || '';
  const json = ct.includes('json') ? await res.json().catch(() => null) : null;
  const buf = ct.includes('json') ? null : Buffer.from(await res.arrayBuffer());
  return { status: res.status, json, buf, headers: res.headers };
}

const usedSteps = new Map();
/** TOTP code that has not been used yet for this secret (waits for the next 30 s step if needed). */
async function freshCode(secret) {
  const step = () => Math.floor(Date.now() / 30000);
  if (usedSteps.get(secret) === step()) await new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 300));
  usedSteps.set(secret, step());
  return authenticator.generate(secret);
}

const secrets = {};
/** Signs a user in, handling forced password change and 2FA enrolment/verification. */
async function signIn(email, password, newPassword) {
  let r = await call('/auth/login', { method: 'POST', body: { email, password } });
  if (r.json?.status === 'MFA_REQUIRED') {
    r = await call('/auth/mfa/verify', { method: 'POST', body: { challengeToken: r.json.challengeToken, code: await freshCode(secrets[email]) } });
  }
  if (r.status !== 200) throw new Error(`sign-in failed for ${email}: ${r.status} ${JSON.stringify(r.json)}`);
  let token = r.json.accessToken;
  const me = await call('/auth/me', { token });
  if (me.json.mustChangePassword) {
    const c = await call('/auth/password', { method: 'POST', token, body: { currentPassword: password, newPassword } });
    if (c.status !== 204) throw new Error(`password change failed: ${JSON.stringify(c.json)}`);
  }
  if (r.json.status === 'MFA_ENROLLMENT_REQUIRED') {
    const setup = await call('/auth/mfa/setup', { method: 'POST', token });
    secrets[email] = setup.json.secret;
    const en = await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await freshCode(setup.json.secret) } });
    token = en.json.accessToken;
  }
  return token;
}

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...ps) => ({ type: 'doc', content: ps.map(para) });
const LONG_EN = 'The port authority amended three eligibility clauses in the dredging tender eleven days before bids closed, according to documents reviewed by this newspaper, narrowing the field to two bidders.';
const LONG_HI = 'दस्तावेज़ों के अनुसार बंदरगाह प्राधिकरण ने बोली बंद होने से ग्यारह दिन पहले ड्रेजिंग निविदा की तीन पात्रता शर्तों में संशोधन किया जिससे केवल दो बोलीदाता बचे। अधिकारियों ने इस पर कोई टिप्पणी नहीं की और मामले की जांच की मांग उठ रही है।';

(async () => {
  // ── Bootstrap: Super Admin ───────────────────────────────────
  section('Users & privilege escalation');
  const superToken = await signIn(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  const roles = (await call('/rbac/roles', { token: superToken })).json;
  const role = (k) => roles.find((r) => r.key === k).id;
  const cats = (await call('/categories', { token: superToken })).json;
  check('16 seeded categories (incl. IPR) with Hindi names', cats.length === 16 && cats.every((c) => /[ऀ-ॿ]/.test(c.name.hi)));
  const national = cats.find((c) => c.slug === 'national');

  const mk = async (email, name, roleKey) => {
    const r = await call('/users', { method: 'POST', token: superToken, body: { email, displayName: name, roleIds: [role(roleKey)] } });
    return r;
  };
  const rep = await mk('reporter@example.com', 'Riya Reporter', 'REPORTER');
  check('Super Admin creates a reporter; temp password returned once', rep.status === 201 && /^[\w]{5}(-[\w]{5}){3}$/.test(rep.json.temporaryPassword) && rep.json.user.mustChangePassword === true);
  const ed = await mk('editor@example.com', 'Eshan Editor', 'EDITOR');
  const adm = await mk('admin2@example.com', 'Asha Administrator', 'ADMINISTRATOR');
  check('duplicate email → 409', (await mk('editor@example.com', 'Dup', 'EDITOR')).status === 409);

  // Temporary password gate
  const repLogin = await call('/auth/login', { method: 'POST', body: { email: 'reporter@example.com', password: rep.json.temporaryPassword } });
  const blocked = await call('/articles', { token: repLogin.json.accessToken });
  check('temporary password blocks work until changed', blocked.status === 403 && blocked.json.code === 'PASSWORD_CHANGE_REQUIRED');
  const weak = await call('/auth/password', { method: 'POST', token: repLogin.json.accessToken, body: { currentPassword: rep.json.temporaryPassword, newPassword: 'password1234' } });
  check('weak new password refused', weak.status === 400 && weak.json.code === 'WEAK_PASSWORD');

  const repToken = await signIn('reporter@example.com', rep.json.temporaryPassword, 'Reporter-Desk-Monsoon-26');
  const edToken = await signIn('editor@example.com', ed.json.temporaryPassword, 'Editor-Night-Desk-2026');
  const admToken = await signIn('admin2@example.com', adm.json.temporaryPassword, 'Admin-Strong-Pass-2026');
  check('reporter, editor (2FA) and administrator (2FA) signed in', Boolean(repToken && edToken && admToken));

  const esc = await call('/users', { method: 'POST', token: admToken, body: { email: 'evil@example.com', displayName: 'Evil', roleIds: [role('SUPER_ADMIN')] } });
  check('Administrator cannot create a Super Admin', esc.status === 403 && esc.json.code === 'PRIVILEGE_ESCALATION');
  const eic = await call('/users', { method: 'POST', token: admToken, body: { email: 'eic@example.com', displayName: 'Eric Chief', roleIds: [role('EDITOR_IN_CHIEF')] } });
  check('Administrator cannot grant Editor-in-Chief (compliance override)', eic.status === 403 && eic.json.code === 'PRIVILEGE_ESCALATION', `${eic.status} ${eic.json?.code}`);
  const meSuper = (await call('/auth/me', { token: superToken })).json;
  const outrank = await call(`/users/${meSuper.id}/reset-mfa`, { method: 'POST', token: admToken });
  check('Administrator cannot reset a Super Admin’s 2FA', outrank.status === 403 && outrank.json.code === 'TARGET_OUTRANKS_ACTOR');
  const okRep = await call('/users', { method: 'POST', token: admToken, body: { email: 'stringer@example.com', displayName: 'Sunil Stringer', roleIds: [role('REPORTER')] } });
  check('Administrator can create a Reporter', okRep.status === 201);
  const selfDemote = await call(`/users/${meSuper.id}`, { method: 'PATCH', token: superToken, body: { status: 'SUSPENDED' } });
  check('cannot suspend yourself', selfDemote.status === 403);
  const repUsers = (await call('/users?q=riya', { token: superToken })).json;
  check('user search', repUsers.total === 1 && repUsers.items[0].email === 'reporter@example.com');

  // Reporter profile for bylines
  const repProfile = await call('/reporters', { method: 'POST', token: superToken, body: { displayNameEn: 'Riya Sharma', displayNameHi: 'रिया शर्मा', beat: 'Infrastructure', userId: rep.json.user.id } });
  check('reporter byline profile created and linked', repProfile.status === 201 && repProfile.json.slug === 'riya-sharma');

  // ── Editorial workflow ────────────────────────────────────────
  section('Editorial workflow');
  const created = await call('/articles', { method: 'POST', token: repToken, body: { language: 'en', headline: 'Port tenders were rewritten weeks before bids opened', categoryId: national.id } });
  const art = created.json;
  check('reporter creates a draft; byline defaults to own profile', created.status === 201 && art.status === 'DRAFT' && art.reporter?.id === repProfile.json.id && art.slug === 'port-tenders-were-rewritten-weeks-before-bids-opened');
  check('available actions for reporter on draft = [submit]', JSON.stringify(art.permissions.actions.map((a) => a.action)) === '["submit"]');

  const xss = await call(`/articles/${art.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: art.version, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] } } });
  check('javascript: links rejected in body', xss.status === 400 && xss.json.code === 'INVALID_BODY');
  const rawHtml = await call(`/articles/${art.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: art.version, body: { type: 'doc', content: [{ type: 'html', content: '<script>' }] } } });
  check('unknown/malformed nodes rejected with 400 (not a crash)', rawHtml.status === 400 && rawHtml.json.code === 'INVALID_BODY', String(rawHtml.status));

  let v = art.version;
  let upd = await call(`/articles/${art.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: v, body: doc(LONG_EN, 'Officials did not respond to questions.'), subheadline: 'Three late changes narrowed the field' } });
  check('reporter saves body; word count computed', upd.status === 200 && upd.json.wordCount === 35 && upd.json.version === v + 1, `words=${upd.json?.wordCount}`);
  v = upd.json.version;
  const stale = await call(`/articles/${art.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: v - 1, headline: 'Overwrite attempt' } });
  check('stale save → 409 VERSION_CONFLICT (no silent overwrite)', stale.status === 409 && stale.json.code === 'VERSION_CONFLICT');

  const repApprove = await call(`/articles/${art.id}/transitions`, { method: 'POST', token: repToken, body: { action: 'approve' } });
  check('reporter cannot approve', repApprove.status === 409 || repApprove.status === 403);
  const sub = await call(`/articles/${art.id}/transitions`, { method: 'POST', token: repToken, body: { action: 'submit' } });
  check('reporter submits → SUBMITTED', sub.json?.status === 'SUBMITTED');
  const editAfter = await call(`/articles/${art.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: sub.json.version, headline: 'Changed after submit' } });
  check('reporter cannot edit after submitting', editAfter.status === 403 && editAfter.json.code === 'NOT_EDITABLE');
  const edNotes = await call('/notifications', { token: edToken });
  check('editors notified of the submission', edNotes.json.items.some((n) => n.type === 'article.submit' && n.link === `/articles/${art.id}`));

  check('editor starts review', (await call(`/articles/${art.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'start_review' } })).json.status === 'UNDER_REVIEW');
  const noComment = await call(`/articles/${art.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'return' } });
  check('returning without a comment → 400 COMMENT_REQUIRED', noComment.status === 400 && noComment.json.code === 'COMMENT_REQUIRED');
  const ret = await call(`/articles/${art.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'return', comment: 'Add the authority’s response and a second source.' } });
  check('editor returns for revision', ret.json.status === 'RETURNED_FOR_REVISION');
  const repNotes = (await call('/notifications', { token: repToken })).json;
  check('reporter notified with the editor’s comment', repNotes.unread >= 1 && repNotes.items[0].body.includes('second source'));

  upd = await call(`/articles/${art.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: ret.json.version, body: doc(LONG_EN, 'A spokesperson said the changes followed a technical review.', 'A second official confirmed the timeline.') } });
  check('reporter revises returned story', upd.status === 200);
  await call(`/articles/${art.id}/transitions`, { method: 'POST', token: repToken, body: { action: 'submit' } });
  await call(`/articles/${art.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'start_review' } });
  const appr = await call(`/articles/${art.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'approve' } });
  check('editor approves', appr.json.status === 'APPROVED' && appr.json.editor?.id);

  const pubBlocked = await call(`/articles/${art.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'publish' } });
  check('publish blocked until a summary exists (422)', pubBlocked.status === 422 && pubBlocked.json.details.some((b) => b.code === 'SUMMARY'));
  upd = await call(`/articles/${art.id}`, { method: 'PATCH', token: edToken, body: { expectedVersion: appr.json.version, summary: 'Three eligibility terms changed eleven days before bids closed.' } });
  check('editor adds summary while approved', upd.status === 200 && upd.json.publishBlockers.length === 0);
  const sched = await call(`/articles/${art.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'schedule', scheduledFor: new Date(Date.now() + 10_000).toISOString() } });
  check('schedule less than a minute ahead refused', sched.status === 400 && sched.json.code === 'INVALID_SCHEDULE');
  const pub = await call(`/articles/${art.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'publish' } });
  check('editor publishes → PUBLISHED with timestamps', pub.json.status === 'PUBLISHED' && pub.json.publishedAt && pub.json.firstPublishedAt);
  const slugLock = await call(`/articles/${art.id}`, { method: 'PATCH', token: edToken, body: { expectedVersion: pub.json.version, slug: 'new-url' } });
  check('published URL is locked', slugLock.status === 400 && slugLock.json.code === 'SLUG_LOCKED');
  const corr = await call(`/articles/${art.id}/corrections`, { method: 'POST', token: edToken, body: { kind: 'CORRECTION', note: 'An earlier version misstated the number of bidders as three.' } });
  check('correction recorded on published story', corr.status === 201);
  const repCorr = await call(`/articles/${art.id}/corrections`, { method: 'POST', token: repToken, body: { kind: 'CORRECTION', note: 'Reporter tries to add a correction.' } });
  check('reporter cannot add corrections', repCorr.status === 403);
  const hist = await call(`/articles/${art.id}/history`, { token: edToken });
  check('workflow history recorded (8 events)', hist.json.length === 8, hist.json.map((e) => e.toStatus).reverse().join('→'));
  const vers = await call(`/articles/${art.id}/versions`, { token: edToken });
  check('version history kept', vers.json.length >= 4 && vers.json[0].version === pub.json.version);
  check('every version records which fields really changed', vers.json.every((v) => !/headline, subheadline, summary, featuredMediaId/.test(v.changeSummary ?? '')), vers.json[0].changeSummary);
  const restoreOld = await call(`/articles/${art.id}/versions/2/restore`, { method: 'POST', token: edToken, body: { expectedVersion: pub.json.version } });
  check('restoring a version without a summary onto a LIVE story is refused (422)', restoreOld.status === 422 && restoreOld.json.code === 'PUBLISH_BLOCKED');
  const afterRefusal = (await call(`/articles/${art.id}`, { token: edToken })).json;
  check('…and the live story is unchanged', afterRefusal.version === pub.json.version && afterRefusal.summary !== null);
  const restoreSame = await call(`/articles/${art.id}/versions/${upd.json.version}/restore`, { method: 'POST', token: edToken, body: { expectedVersion: pub.json.version } });
  check('restoring a version identical to the current text is a no-op (no new version)', restoreSame.status === 200 && restoreSame.json.version === pub.json.version);
  const restored = restoreSame;

  // Ownership scoping
  const other = await call('/articles', { method: 'POST', token: edToken, body: { language: 'en', headline: 'Editor’s own analysis of the monsoon session', categoryId: national.id } });
  check('reporter cannot see another person’s draft (404)', (await call(`/articles/${other.json.id}`, { token: repToken })).status === 404);
  const repList = (await call('/articles', { token: repToken })).json;
  check('reporter’s list only contains own stories', repList.items.every((a) => a.author.id === rep.json.user.id));

  // Separation of duties
  section('Separation of duties');
  let o = other.json;
  o = (await call(`/articles/${o.id}`, { method: 'PATCH', token: edToken, body: { expectedVersion: o.version, body: doc(LONG_EN, 'Officials did not respond to questions.'), summary: 'An analysis of what the monsoon session achieved.' } })).json;
  await call(`/articles/${o.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'submit' } });
  await call(`/articles/${o.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'start_review' } });
  const self = await call(`/articles/${o.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'approve' } });
  check('editor cannot approve own story', self.status === 403 && self.json.code === 'SELF_APPROVAL');
  const pol = await call('/settings/editorial', { method: 'PUT', token: superToken, body: { allowSelfApproval: true } });
  check('Super Admin enables self-approval policy', pol.json.allowSelfApproval === true);
  check('…then self-approval allowed', (await call(`/articles/${o.id}/transitions`, { method: 'POST', token: edToken, body: { action: 'approve' } })).json.status === 'APPROVED');
  await call('/settings/editorial', { method: 'PUT', token: superToken, body: { allowSelfApproval: false } });
  const schedOk = await call(`/articles/${o.id}/transitions`, { method: 'POST', token: superToken, body: { action: 'schedule', scheduledFor: new Date(Date.now() + 5 * 60_000).toISOString() } });
  check('another editor schedules it (5 min ahead)', schedOk.json.status === 'SCHEDULED' && schedOk.json.scheduledFor);
  fs.writeFileSync(path.join(require('node:os').tmpdir(), 'tt-last-scheduled-article'), o.id); // used by the scheduled-publishing check

  // ── Hindi & story groups ─────────────────────────────────────
  section('Hindi content & story groups');
  const hi = await call('/articles', { method: 'POST', token: repToken, body: { language: 'hi', headline: 'संसद में बहस: प्रश्नकाल स्थगित', categoryId: national.id, counterpartOf: art.id } });
  check('Hindi article with Devanagari slug (matras intact)', hi.status === 201 && hi.json.slug === 'संसद-में-बहस-प्रश्नकाल-स्थगित', hi.json?.slug);
  check('linked to the English story as its counterpart', hi.json.storyGroup.articles.some((a) => a.id === art.id && a.language === 'en'));
  const hiUpd = await call(`/articles/${hi.json.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: hi.json.version, body: doc(LONG_HI) } });
  check('Hindi body stored; Devanagari word count', hiUpd.status === 200 && hiUpd.json.wordCount === 44, `words=${hiUpd.json?.wordCount}`);
  check('Hindi body text kept byte-exact (NFC)', hiUpd.json.bodyText === LONG_HI.normalize('NFC'));
  const dupCounter = await call('/articles', { method: 'POST', token: repToken, body: { language: 'hi', headline: 'दूसरा संस्करण', categoryId: national.id, counterpartOf: art.id } });
  check('only one version per language in a story group', dupCounter.status === 409);
  const sameLang = await call('/articles', { method: 'POST', token: repToken, body: { language: 'en', headline: 'Same language', categoryId: national.id, counterpartOf: art.id } });
  check('counterpart must be in the other language', sameLang.status === 400);
  const tagHi = await call('/tags', { method: 'POST', token: edToken, body: { language: 'hi', name: 'बंदरगाह घोटाला' } });
  check('Hindi tag created', tagHi.status === 201 && tagHi.json.slug === 'बंदरगाह-घोटाला');
  const artNow = (await call(`/articles/${art.id}`, { token: edToken })).json;
  const wrongLangTag = await call(`/articles/${art.id}`, { method: 'PATCH', token: edToken, body: { expectedVersion: artNow.version, tagIds: [tagHi.json.id] } });
  check('Hindi tag cannot be attached to an English article', wrongLangTag.status === 400 && wrongLangTag.json.code === 'INVALID_TAGS');

  // ── Media library ────────────────────────────────────────────
  section('Media library');
  const photo = await sharp({ create: { width: 3200, height: 2000, channels: 3, background: '#2a4d69' } })
    .composite([{ input: Buffer.from('<svg width="3200" height="2000"><circle cx="1600" cy="1000" r="600" fill="#c60202"/></svg>') }])
    .jpeg({ quality: 90 })
    .withExif({ IFD0: { Artist: 'Staff Photographer', Copyright: 'Trieagle Times' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '19/1 4/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '72/1 52/1 0/1' } })
    .toBuffer();
  check('test photo carries EXIF (incl. GPS)', Boolean((await sharp(photo).metadata()).exif));
  const fd = new FormData();
  fd.append('file', new Blob([photo], { type: 'image/jpeg' }), 'port-cranes.jpg');
  fd.append('captionEn', 'Cranes at the port, Mumbai');
  fd.append('credit', 'Staff Photographer');
  const up = await call('/media', { method: 'POST', token: repToken, form: fd });
  check('reporter uploads a photo', up.status === 201 && up.json.media.widthPx === 3200 && up.json.media.mimeType === 'image/jpeg');
  check('print resolution computed (1 col ≈ 2032 ppi, full width ≈ 313 ppi)', up.json.media.printPpi.oneColumn === 2032 && up.json.media.printPpi.fullWidth === 313);
  const webUrl = up.json.media.urls.web;
  const web = await call(BASE + webUrl);
  const webMeta = await sharp(web.buf).metadata();
  check('web rendition served via signed URL as WebP ≤ 2000 px', web.status === 200 && webMeta.format === 'webp' && webMeta.width === 2000);
  check('web rendition has EXIF/GPS stripped', !webMeta.exif);
  check('signed URL tampering rejected', (await call(BASE + webUrl.replace(/sig=.{4}/, 'sig=AAAA'))).status === 403);
  check('unsigned file URL rejected', (await call(BASE + webUrl.split('?')[0])).status === 403);
  const orig = await call(`/media/${up.json.media.id}/original`, { token: edToken });
  check('original (with EXIF) only via authenticated endpoint', orig.status === 200 && orig.buf.equals(photo));
  const fd2 = new FormData();
  fd2.append('file', new Blob([photo], { type: 'image/jpeg' }), 'again.jpg');
  const dup = await call('/media', { method: 'POST', token: repToken, form: fd2 });
  check('identical upload deduplicated by checksum', dup.json.deduplicated === true && dup.json.media.id === up.json.media.id);
  const fd3 = new FormData();
  fd3.append('file', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/png' }), 'evil.png');
  const svg = await call('/media', { method: 'POST', token: repToken, form: fd3 });
  check('SVG disguised as PNG rejected', svg.status === 400 && svg.json.code === 'UNSUPPORTED_TYPE');

  // Featured image requires alt text before publishing
  const draft2 = (await call('/articles', { method: 'POST', token: repToken, body: { language: 'en', headline: 'Cranes stand idle as the dredging contract stalls', categoryId: national.id } })).json;
  const withImg = await call(`/articles/${draft2.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: draft2.version, featuredMediaId: up.json.media.id, body: doc(LONG_EN, 'Officials did not respond to questions.'), summary: 'Work at the port has stopped while the tender is reviewed.' } });
  check('alt text missing → publish blocker shown', withImg.json.publishBlockers.some((b) => b.code === 'ALT_TEXT'));
  const alt = await call(`/media/${up.json.media.id}`, { method: 'PATCH', token: repToken, body: { altTextEn: 'Two red cranes over a container yard' } });
  check('uploader adds alt text', alt.status === 200);
  check('blocker cleared', (await call(`/articles/${draft2.id}`, { token: repToken })).json.publishBlockers.length === 0);
  const inUse = await call(`/media/${up.json.media.id}`, { method: 'DELETE', token: superToken });
  check('media in use cannot be deleted', inUse.status === 409 && inUse.json.code === 'MEDIA_IN_USE');
  check('media library lists the photo', (await call('/media?kind=IMAGE', { token: edToken })).json.total === 1);

  // ── Phase 2 bug-fix regressions ─────────────────────────────
  section('Phase 2 bug-fix regressions');
  let d2 = (await call(`/articles/${draft2.id}`, { token: repToken })).json;
  const linkBody = {
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { textAlign: null }, content: [{ type: 'text', text: 'See the tender notice', marks: [{ type: 'link', attrs: { href: 'https://example.com/tender', target: '_blank', rel: 'noopener noreferrer nofollow', class: 'x" onmouseover="alert(1)' } }] }] },
      ...doc(LONG_EN, 'Officials did not respond to questions.').content,
    ],
  };
  const L = await call(`/articles/${draft2.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: d2.version, body: linkBody } });
  const stored = JSON.stringify(L.json?.body ?? {});
  check('link marks stored as href only (editor attributes dropped)', L.status === 200 && stored.includes('"href":"https://example.com/tender"') && !stored.includes('onmouseover') && !stored.includes('target') && !stored.includes('textAlign'));
  const L2 = await call(`/articles/${draft2.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: L.json.version, body: L.json.body, editionIds: [], relatedIds: [] } });
  check('re-sending unchanged body and lists creates no new version', L2.status === 200 && L2.json.version === L.json.version, `v${L.json.version} → v${L2.json?.version}`);

  const natSub = (await call(`/categories/${national.id}/subcategories`, { method: 'POST', token: superToken, body: { slug: 'parliament', name: { en: 'Parliament', hi: 'संसद' } } })).json;
  const S1 = await call(`/articles/${draft2.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: L2.json.version, subcategoryId: natSub.id, isBreaking: true } });
  const S2 = await call(`/articles/${draft2.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: S1.json.version, categoryId: national.id, headline: 'Cranes stand idle as the dredging contract stalls again' } });
  check('re-sending the same section keeps the subsection', S2.status === 200 && S2.json.subcategoryId === natSub.id);
  const R = await call(`/articles/${draft2.id}/versions/${L.json.version}/restore`, { method: 'POST', token: repToken, body: { expectedVersion: S2.json.version } });
  check('restore brings back every field (headline, labels, subsection)', R.status === 200 && R.json.headline === 'Cranes stand idle as the dredging contract stalls' && R.json.isBreaking === false && R.json.subcategoryId === null, R.json?.headline);

  const oNow = (await call(`/articles/${o.id}`, { token: edToken })).json;
  const B = await call(`/articles/${o.id}`, { method: 'PATCH', token: edToken, body: { expectedVersion: oNow.version, summary: null } });
  check('scheduled story cannot be edited into an unpublishable state (422)', B.status === 422 && B.json.code === 'PUBLISH_BLOCKED', String(B.status));
  const oAfter = (await call(`/articles/${o.id}`, { token: edToken })).json;
  check('…and nothing was saved', oAfter.summary !== null && oAfter.version === oNow.version);

  const bylines = (await call('/reporters', { token: repToken })).json;
  check('byline list never exposes staff emails to writers', bylines.length >= 1 && bylines.every((b) => !('user' in b)) && !JSON.stringify(bylines).includes('@'));
  check('reporter managers still see linked logins', (await call('/reporters', { token: superToken })).json.some((b) => b.user?.email === 'reporter@example.com'));

  const head = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#a6814d' } }).png().toBuffer();
  const fdh = new FormData();
  fdh.append('file', new Blob([head], { type: 'image/png' }), 'headshot.png');
  const headshot = (await call('/media', { method: 'POST', token: superToken, form: fdh })).json.media;
  await call(`/reporters/${repProfile.json.id}`, { method: 'PATCH', token: superToken, body: { photoMediaId: headshot.id } });
  const delHead = await call(`/media/${headshot.id}`, { method: 'DELETE', token: superToken });
  check('a reporter’s photo cannot be deleted from the library', delHead.status === 409 && delHead.json.details?.reporters?.length === 1, JSON.stringify(delHead.json).slice(0, 200));

  // ── Taxonomy ─────────────────────────────────────────────────
  section('Taxonomy');
  const cat = await call('/categories', { method: 'POST', token: superToken, body: { slug: 'environment', name: { en: 'Environment', hi: 'पर्यावरण' } } });
  check('category created (EN + HI)', cat.status === 201);
  const sc = await call(`/categories/${cat.json.id}/subcategories`, { method: 'POST', token: superToken, body: { slug: 'climate', name: { en: 'Climate', hi: 'जलवायु' } } });
  check('subcategory created', sc.status === 201);
  const d2Now = (await call(`/articles/${draft2.id}`, { token: repToken })).json;
  const wrongSub = await call(`/articles/${draft2.id}`, { method: 'PATCH', token: repToken, body: { expectedVersion: d2Now.version, subcategoryId: sc.json.id } });
  check('subcategory must belong to the article’s category', wrongSub.status === 400 && wrongSub.json.code === 'INVALID_SUBCATEGORY');
  check('category in use cannot be deleted', (await call(`/categories/${national.id}`, { method: 'DELETE', token: superToken })).status === 409);
  check('reporter cannot create categories', (await call('/categories', { method: 'POST', token: repToken, body: { slug: 'x', name: { en: 'X', hi: 'एक्स' } } })).status === 403);

  // ── Settings ────────────────────────────────────────────────
  section('Settings & registration verification');
  const pubs = (await call('/settings/publications', { token: superToken })).json;
  const enDaily = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const ver = await call(`/settings/publications/${enDaily.id}/verify-registration`, { method: 'POST', token: superToken, body: { evidence: 'Checked against PRGI certificate (test)' } });
  check('registration verified with evidence', ver.json.registrationVerified === true && ver.json.registrationVerifiedById === meSuper.id);
  const chg = await call(`/settings/publications/${enDaily.id}/profile`, { method: 'PATCH', token: superToken, body: { registrationNumber: 'MHBIL/26/A8511', editorName: 'Test Editor' } });
  check('changing the registration number resets verification', chg.json.registrationVerified === false && chg.json.editorName === 'Test Editor');
  check('editor cannot change publication settings', (await call(`/settings/publications/${enDaily.id}/profile`, { method: 'PATCH', token: edToken, body: { tagline: 'Hacked' } })).status === 403);

  // ── Deactivation & audit ────────────────────────────────────
  section('Deactivation & audit trail');
  await call(`/users/${okRep.json.user.id}`, { method: 'PATCH', token: superToken, body: { status: 'DEACTIVATED' } });
  check('deactivated account cannot sign in', (await call('/auth/login', { method: 'POST', body: { email: 'stringer@example.com', password: okRep.json.temporaryPassword } })).status === 403);
  const audit = (await call('/audit?action=article.workflow&pageSize=100', { token: superToken })).json;
  check('workflow actions are in the audit log', audit.total >= 10 && audit.items.every((i) => i.action.startsWith('article.workflow')));
  const esc2 = (await call('/audit?action=publication.registration.verified', { token: superToken })).json;
  check('registration verification audited with evidence', esc2.items[0]?.metadata?.evidence?.includes('PRGI'));
  check('editor cannot read the audit log', (await call('/audit', { token: edToken })).status === 403);

  const ov = (await call('/admin/overview', { token: superToken })).json;
  check('dashboard overview reflects live data', ov.editorial.published === 1 && ov.editorial.publishedPerDay.length === 30 && ov.editorial.publishedPerDay.at(-1).en === 1);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
