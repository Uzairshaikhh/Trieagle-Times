/**
 * Newsroom: story assignments (desk → reporter → filed → completed / returned), permissions,
 * reporter profile fields and history, and the dashboard's newsroom counts.
 * Needs API (:4000) on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};
async function staff(sa, email, permissions) {
  const made = (await call('/admin-accounts', { method: 'POST', token: sa, body: { email, displayName: email.split('@')[0], permissions } })).json;
  let t = (await call('/auth/login', { method: 'POST', body: { email, password: made.temporaryPassword, panel: 'admin' } })).json.accessToken;
  await call('/auth/password', { method: 'POST', token: t, body: { currentPassword: made.temporaryPassword, newPassword: 'Newsroom-Password-2026!' } });
  t = (await call('/auth/login', { method: 'POST', body: { email, password: 'Newsroom-Password-2026!', panel: 'admin' } })).json.accessToken;
  const s = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  return { token: (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: await code(s) } })).json.accessToken, id: made.user?.id ?? made.id };
}

(async () => {
  let sa = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: await code(S) } })).json.accessToken;
  const desk = await staff(sa, 'desk@example.com', ['assignments.read', 'assignments.create', 'assignments.update', 'reporters.read', 'articles.read', 'articles.create', 'articles.update', 'categories.read']);
  const rep = await staff(sa, 'reporter@example.com', ['articles.create', 'articles.read_own', 'articles.update_own', 'categories.read']);
  const rep2 = await staff(sa, 'other.reporter@example.com', ['articles.create', 'articles.read_own', 'categories.read']);
  const users = (await call('/users?pageSize=100', { token: sa })).json.items;
  const uid = (e) => users.find((u) => u.email === e)?.id;
  const r1 = (await call('/reporters', { method: 'POST', token: sa, body: { displayNameEn: 'Asha Kulkarni', beat: 'Civic', profileType: 'REPORTER', regions: ['Mumbai', 'Thane'], userId: uid('reporter@example.com') } })).json;
  const r2 = (await call('/reporters', { method: 'POST', token: sa, body: { displayNameEn: 'Ravi Shah', beat: 'Courts', userId: uid('other.reporter@example.com') } })).json;
  check('reporter profile with type and regions', r1?.profileType === 'REPORTER' && r1.regions.join(',') === 'Mumbai,Thane', JSON.stringify(r1).slice(0, 160));
  const cats = (await call('/categories', { token: sa })).json;

  let r = await call('/assignments', { method: 'POST', token: rep.token, body: { title: 'Ward water cuts', reporterId: r1.id } });
  check('a reporter cannot create assignments', r.status === 403);
  r = await call('/assignments', { method: 'POST', token: desk.token, body: { title: 'Late bins', reporterId: r1.id, deadline: '2020-01-01T00:00:00Z' } });
  check('a deadline in the past is refused', r.json?.code === 'INVALID_DEADLINE');
  const deadline = new Date(Date.now() + 6 * 3600_000).toISOString();
  const a1 = (await call('/assignments', { method: 'POST', token: desk.token, body: { title: 'Ward water cuts: residents speak', brief: 'Talk to three wards.', reporterId: r1.id, priority: 'HIGH', deadline, categoryId: cats[0].id } })).json;
  check('desk assigns a story (beat defaults to the reporter’s)', a1.status === 'ASSIGNED' && a1.beat === 'Civic' && a1.priority === 'HIGH');
  await call('/assignments', { method: 'POST', token: desk.token, body: { title: 'High court bail ruling', reporterId: r2.id } });

  let mine = (await call('/assignments', { token: rep.token })).json;
  check('the reporter sees only their own assignments', mine.items.length === 1 && mine.items[0].id === a1.id);
  r = await call(`/assignments/${a1.id}/status`, { method: 'POST', token: rep2.token, body: { status: 'ACCEPTED' } });
  check('another reporter cannot move it', r.status === 403);
  r = await call(`/assignments/${a1.id}/status`, { method: 'POST', token: rep.token, body: { status: 'COMPLETED' } });
  check('a reporter cannot complete their own assignment', r.status === 409);
  check('reporter accepts', (await call(`/assignments/${a1.id}/status`, { method: 'POST', token: rep.token, body: { status: 'ACCEPTED' } })).json?.status === 'ACCEPTED');
  check('reporter starts', (await call(`/assignments/${a1.id}/status`, { method: 'POST', token: rep.token, body: { status: 'IN_PROGRESS' } })).json?.status === 'IN_PROGRESS');
  r = await call(`/assignments/${a1.id}/status`, { method: 'POST', token: rep.token, body: { status: 'FILED' } });
  check('filing needs the story', r.json?.code === 'ARTICLE_REQUIRED');
  const story = (await call('/articles', { method: 'POST', token: rep.token, body: { language: 'en', headline: 'Ward water cuts: residents speak', categoryId: cats[0].id } })).json;
  r = await call(`/assignments/${a1.id}/status`, { method: 'POST', token: rep.token, body: { status: 'FILED', articleId: story.id } });
  check('reporter files the story', r.json?.status === 'FILED' && r.json.articleId === story.id && r.json.filedAt);
  r = await call(`/assignments/${a1.id}/status`, { method: 'POST', token: desk.token, body: { status: 'RETURNED' } });
  check('returning needs feedback', r.json?.code === 'COMMENT_REQUIRED');
  check('desk returns with feedback', (await call(`/assignments/${a1.id}/status`, { method: 'POST', token: desk.token, body: { status: 'RETURNED', feedback: 'Add the ward officer’s response.' } })).json?.feedback === 'Add the ward officer’s response.');
  await call(`/assignments/${a1.id}/status`, { method: 'POST', token: rep.token, body: { status: 'FILED', articleId: story.id } });
  check('desk completes', (await call(`/assignments/${a1.id}/status`, { method: 'POST', token: desk.token, body: { status: 'COMPLETED' } })).json?.status === 'COMPLETED');

  const open = (await call('/assignments?open=true', { token: desk.token })).json;
  check('desk sees all open assignments', open.items.length === 1 && open.items[0].title === 'High court bail ruling');
  const hist = (await call(`/reporters/${r1.id}/history`, { token: desk.token })).json;
  check('reporter history: stories, assignments, deadlines met', hist.assignments.COMPLETED === 1 && hist.stories.DRAFT === 1 && hist.filedOnTime?.onTime === 1 && hist.recent[0].id === story.id, JSON.stringify(hist).slice(0, 200));

  const ov = (await call('/admin/overview', { token: sa })).json;
  check('dashboard: newsroom and media counts are present and real', ov.editorial.scheduled === 0 && ov.editorial.reporterSubmissions7d === 0 && ov.media && ov.media.videos === 0 && typeof ov.media.libraryFiles === 'number' && typeof ov.newspapers.awaitingApproval === 'number', JSON.stringify({ e: ov.editorial.scheduled, m: ov.media, n: ov.newspapers.awaitingApproval }));
  const audit = JSON.stringify((await call('/audit?action=assignment.&pageSize=50', { token: sa })).json);
  check('audit: assignment lifecycle', ['assignment.create', 'assignment.filed', 'assignment.returned', 'assignment.completed'].every((x) => audit.includes(x)));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
