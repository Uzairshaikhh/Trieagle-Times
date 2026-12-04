/**
 * Phase 3 careers & recruitment end-to-end suite against a RUNNING API on a FRESHLY SEEDED
 * database. Start the API with CAREERS_APPLY_LIMIT_PER_HOUR=30 so the suite's own requests
 * do not exhaust the public rate limit before the limiter test at the end.
 *
 *   CAREERS_APPLY_LIMIT_PER_HOUR=30 npm run start -w @trieagle/api
 *   node tests/integration/careers.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = (process.env.API_URL ?? 'http://localhost:4000') + '/api/v1';

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, form } = {}) {
  const h = { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) };
  const r = await fetch(B + p, { method, headers: h, body: form ?? (body ? JSON.stringify(body) : undefined) });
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
  let r = await call('/auth/login', { method: 'POST', body: { email, password } });
  let token = r.json.accessToken;
  if ((await call('/auth/me', { token })).json.mustChangePassword) await call('/auth/password', { method: 'POST', token, body: { currentPassword: password, newPassword } });
  if (r.json.status === 'MFA_ENROLLMENT_REQUIRED') {
    const s = await call('/auth/mfa/setup', { method: 'POST', token });
    token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } })).json.accessToken;
  }
  return token;
}

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26), Buffer.from('[Content_Types].xml'), Buffer.alloc(40), Buffer.from('word/document.xml'), Buffer.alloc(40)]);
const DOC = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(100)]);
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]);

function applyForm(fields, file, name = 'resume.pdf', type = 'application/pdf') {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ consent: 'true', ...fields })) if (v !== undefined) fd.append(k, String(v));
  if (file) fd.append('resume', new Blob([file], { type }), name);
  return fd;
}

(async () => {
  section('Setup');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const role = (k) => roles.find((r) => r.key === k).id;
  const hrU = (await call('/users', { method: 'POST', token: sa, body: { email: 'hr@example.com', displayName: 'Hema HR', roleIds: [role('HR_MANAGER')] } })).json;
  const hr = await enrol('hr@example.com', hrU.temporaryPassword, 'Hiring-Season-Chai-2026');
  const repU = (await call('/users', { method: 'POST', token: sa, body: { email: 'rep3@example.com', displayName: 'Ravi Reporter', roleIds: [role('REPORTER')] } })).json;
  const rep = await enrol('rep3@example.com', repU.temporaryPassword, 'Reporter-Three-Words-26');
  check('HR manager (2FA) and reporter signed in', Boolean(hr && rep));
  const notice = (await call('/public/careers/jobs/does-not-exist')).status;
  check('unknown vacancy → 404', notice === 404);

  section('Vacancies');
  const deadline = new Date(Date.now() + 10 * 86400000).toISOString();
  const base = { title: 'Senior Correspondent, Courts', location: 'Mumbai (on-site)', employmentType: 'FULL_TIME', department: 'Newsroom', experienceMinYears: 5, experienceMaxYears: 10, positions: 2, description: 'Report on the Bombay High Court and the trial courts for our national and city editions, with accuracy and care for privacy.\n\nYou will work closely with our legal desk.', requirements: '- Five years of court reporting\n- Fluency in English and Hindi\n- Understanding of sub judice rules', applicationDeadline: deadline };
  check('experience min > max refused', (await call('/careers/jobs', { method: 'POST', token: hr, body: { ...base, experienceMinYears: 9, experienceMaxYears: 2 } })).status === 400);
  check('too-short description refused', (await call('/careers/jobs', { method: 'POST', token: hr, body: { ...base, description: 'Short' } })).status === 400);
  const job = (await call('/careers/jobs', { method: 'POST', token: hr, body: base })).json;
  check('HR creates a draft vacancy with a slug', job.status === 'DRAFT' && job.slug === 'senior-correspondent-courts');
  check('draft is not public (list)', (await call('/public/careers/jobs')).json.length === 0);
  check('draft is not public (page) → 404', (await call(`/public/careers/jobs/${job.slug}`)).status === 404);
  check('reporter cannot see vacancies admin', (await call('/careers/jobs', { token: rep })).status === 403);
  const pub = await call(`/careers/jobs/${job.id}/publish`, { method: 'POST', token: hr });
  check('HR publishes', pub.json.status === 'OPEN' && pub.json.acceptingApplications === true);
  const pj = (await call(`/public/careers/jobs/${job.slug}`)).json;
  check('public page shows the vacancy and the notice version', pj.title === base.title && pj.acceptingApplications && /^careers-notice-/.test(pj.noticeVersion));
  check('public payload hides internal fields', !('id' in pj) && !('createdById' in pj) && !('applicationCount' in pj));
  const NV = pj.noticeVersion;
  const ren = await call(`/careers/jobs/${job.id}`, { method: 'PATCH', token: hr, body: { title: 'Senior Correspondent, Courts & Law' } });
  check('renaming an advertised vacancy keeps its URL', ren.json.slug === job.slug && ren.json.title.endsWith('& Law'));
  const hiJob = (await call('/careers/jobs', { method: 'POST', token: hr, body: { ...base, language: 'hi', title: 'उप-संपादक (हिंदी डेस्क)', description: 'हिंदी संस्करण के लिए समाचारों का संपादन, शीर्षक लेखन और पृष्ठ योजना में सहयोग। अनुभवी उम्मीदवार आवेदन करें।', requirements: null, applicationDeadline: null } })).json;
  check('Hindi vacancy with Devanagari slug', hiJob.slug === 'उप-संपादक-हिंदी-डेस्क' && hiJob.language === 'hi', hiJob.slug);
  await call(`/careers/jobs/${hiJob.id}/publish`, { method: 'POST', token: hr });
  check('both vacancies listed publicly', (await call('/public/careers/jobs')).json.length === 2);

  section('Applying');
  const apply = (fields, file, name, type) => call(`/public/careers/jobs/${job.slug}/apply`, { method: 'POST', form: applyForm({ noticeVersion: NV, ...fields }, file, name, type) });
  const person = { fullName: 'Ananya Iyer', email: 'Ananya.Iyer@example.com', phone: '+91 98200 12345', city: 'Pune', experienceYears: 6, currentRole: 'Legal correspondent, Example Daily', portfolioUrl: 'https://example.com/ananya', coverLetter: 'I have covered the High Court for six years.' };
  check('no consent → 400', (await apply({ ...person, consent: 'false' }, PDF)).status === 400);
  const old = await apply({ ...person, noticeVersion: 'careers-notice-2020' }, PDF);
  check('outdated privacy notice → 400 NOTICE_OUTDATED', old.status === 400 && old.json.code === 'NOTICE_OUTDATED');
  const noFile = await apply(person, null);
  check('missing resume → 400', noFile.status === 400 && noFile.json.code === 'RESUME_REQUIRED');
  const doc = await apply(person, DOC, 'cv.doc', 'application/msword');
  check('legacy .doc refused with a helpful message', doc.status === 400 && /PDF or .docx/.test(doc.json.message));
  const exe = await apply(person, EXE, 'cv.pdf', 'application/pdf');
  check('executable named .pdf refused (content sniffed)', exe.status === 400 && exe.json.code === 'RESUME_TYPE');
  const big = await apply(person, Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]));
  check('resume over 5 MB → 413', big.status === 413);
  check('bad portfolio URL refused', (await apply({ ...person, portfolioUrl: 'javascript:alert(1)' }, PDF)).status === 400);
  const ok = await apply(person, PDF);
  check('valid application accepted with a reference', ok.status === 201 && /^[0-9A-F]{8}$/.test(ok.json.reference), ok.json?.reference);
  const dup = await apply({ ...person, email: 'ananya.iyer@EXAMPLE.com' }, PDF);
  check('duplicate (same email, case-insensitive) → 409', dup.status === 409 && dup.json.code === 'DUPLICATE_APPLICATION');
  const docx = await apply({ fullName: 'Vikram Rao', email: 'vikram@example.com' }, DOCX, 'Vikram CV.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  check('Word .docx resume accepted', docx.status === 201);
  const bot = await apply({ fullName: 'Spam Bot', email: 'bot@example.com', website: 'http://spam.example' }, PDF);
  check('honeypot submission gets a normal-looking response', bot.status === 201 && /^[0-9A-F]{8}$/.test(bot.json.reference));

  section('HR review');
  const list = (await call('/careers/applications', { token: hr })).json;
  check('HR sees exactly the 2 genuine applications (bot not stored)', list.total === 2 && !list.items.some((a) => a.email === 'bot@example.com'));
  check('email stored lower-case', list.items.some((a) => a.email === 'ananya.iyer@example.com'));
  check('reporter cannot list applications', (await call('/careers/applications', { token: rep })).status === 403);
  const hrNotes = (await call('/notifications', { token: hr })).json;
  check('HR notified of new applications', hrNotes.items.filter((n) => n.type === 'careers.application').length === 2);
  const ananya = list.items.find((a) => a.email === 'ananya.iyer@example.com');
  const detail = (await call(`/careers/applications/${ananya.id}`, { token: hr })).json;
  check('detail shows consent version and a retention date ~12 months ahead', detail.consent.noticeVersion === NV && Math.abs(new Date(detail.retainUntil) - Date.now() - 365 * 86400000) < 3 * 86400000);
  check('history starts with “Submitted on the website”', detail.events.length === 1 && detail.events[0].actor === 'Applicant');
  const res = await call(`/careers/applications/${ananya.id}/resume`, { token: hr });
  check('resume download returns the exact file', res.status === 200 && res.buf.equals(PDF) && /attachment; filename="ananya-iyer-resume.pdf"/.test(res.headers.get('content-disposition')));
  const st = await call(`/careers/applications/${ananya.id}/status`, { method: 'PATCH', token: hr, body: { status: 'SHORTLISTED', note: 'Strong court experience' } });
  check('HR shortlists with a note; history grows', st.json.status === 'SHORTLISTED' && st.json.events[0].note === 'Strong court experience' && st.json.events[0].actor === 'Hema HR');
  check('same status again → 409', (await call(`/careers/applications/${ananya.id}/status`, { method: 'PATCH', token: hr, body: { status: 'SHORTLISTED' } })).status === 409);
  check('internal notes saved', (await call(`/careers/applications/${ananya.id}/notes`, { method: 'PATCH', token: hr, body: { internalNotes: 'Call references.' } })).status === 200);
  const audit = (await call('/audit?action=careers.application&pageSize=100', { token: sa })).json.items.map((i) => i.action);
  check('viewing and downloading personal data is audited', audit.includes('careers.application.view') && audit.includes('careers.application.resume_download'));
  const auditRaw = JSON.stringify((await call('/audit?action=careers.application.received', { token: sa })).json);
  check('audit log holds no applicant personal data', !auditRaw.includes('Ananya') && !auditRaw.includes('ananya'));

  section('Privacy boundaries');
  check('resumes never appear in the media library', (await call('/media', { token: sa })).json.total === 0);
  check('reporter cannot download resumes', (await call(`/careers/applications/${ananya.id}/resume`, { token: rep })).status === 403);

  section('Closing & erasure');
  check('HR closes the vacancy', (await call(`/careers/jobs/${job.id}/close`, { method: 'POST', token: hr })).json.status === 'CLOSED');
  const closedPage = (await call(`/public/careers/jobs/${job.slug}`)).json;
  check('closed vacancy page stays visible but not accepting', closedPage.acceptingApplications === false);
  const late = await apply({ fullName: 'Late Applicant', email: 'late@example.com' }, PDF);
  check('applying to a closed vacancy → 410', late.status === 410 && late.json.code === 'JOB_CLOSED');
  check('closed vacancy dropped from the public list', (await call('/public/careers/jobs')).json.length === 1);
  const vikram = list.items.find((a) => a.email === 'vikram@example.com');
  const er = await call(`/careers/applications/${vikram.id}?reason=Applicant%20asked%20for%20deletion`, { method: 'DELETE', token: hr });
  check('HR erases an application on request', er.status === 204);
  check('erased application is gone', (await call(`/careers/applications/${vikram.id}`, { token: hr })).status === 404);
  check('erasure audited with the reason', (await call('/audit?action=careers.application.erased', { token: sa })).json.items[0]?.metadata?.reason === 'Applicant asked for deletion');

  section('Retention setting');
  check('HR cannot change retention (system setting)', (await call('/careers/settings', { method: 'PUT', token: hr, body: { retentionMonths: 3 } })).status === 403);
  check('Super Admin sets retention to 6 months', (await call('/careers/settings', { method: 'PUT', token: sa, body: { retentionMonths: 6 } })).json.retentionMonths === 6);
  const hiApply = await call(`/public/careers/jobs/${encodeURIComponent(hiJob.slug)}/apply`, { method: 'POST', form: applyForm({ noticeVersion: NV, fullName: 'सीमा वर्मा', email: 'seema@example.com' }, PDF) });
  check('Hindi vacancy accepts a Devanagari name', hiApply.status === 201);
  const seema = (await call('/careers/applications?q=seema', { token: hr })).json.items[0];
  check('new applications use the 6-month retention', seema && Math.abs(new Date(seema.retainUntil) - Date.now() - 182 * 86400000) < 4 * 86400000 && seema.fullName === 'सीमा वर्मा');

  section('Rate limiting');
  let limited = false;
  for (let i = 0; i < 40 && !limited; i++) limited = (await apply({ fullName: 'Flood', email: `f${i}@example.com` }, PDF)).status === 429;
  check('public applications are rate-limited per IP (429)', limited);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
