/**
 * Phase 10 — compliance centre and grievances.
 * Rule library with legal-review status; issue and story checks; editorial-risk prompts;
 * publication blocked by an open mandatory failure (an unlabelled sponsored story placed in
 * print) until the Super Admin records a justified override; grievance handling.
 * Needs API (:4000) + admin (:3001) on a FRESHLY SEEDED database, and Chrome (preflight).
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
// Issues dated today: auto-fill only uses stories published within the issue's dates.
const TODAY = new Date().toISOString().slice(0, 10);
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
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
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'The corporation approved the plan on Friday after a debate in which councillors raised questions about roads, drains and the cost of repairs before the monsoon.';

(async () => {
  section('Setup');
  let sa = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: await code(S) } })).json.accessToken;
  const made = (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'ops@example.com', displayName: 'Omkar Ops', permissions: ['issues.read', 'articles.read', 'compliance.read', 'compliance.run', 'grievances.read'] } })).json;
  let na = (await call('/auth/login', { method: 'POST', body: { email: 'ops@example.com', password: made.temporaryPassword, panel: 'admin' } })).json.accessToken;
  await call('/auth/password', { method: 'POST', token: na, body: { currentPassword: made.temporaryPassword, newPassword: 'Operations-Admin-2026!' } });
  na = (await call('/auth/login', { method: 'POST', body: { email: 'ops@example.com', password: 'Operations-Admin-2026!', panel: 'admin' } })).json.accessToken;
  const NS = (await call('/auth/mfa/setup', { method: 'POST', token: na })).json.secret;
  na = (await call('/auth/mfa/enable', { method: 'POST', token: na, body: { code: await code(NS) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });

  section('Rule library');
  const rules = (await call('/compliance/rules', { token: na })).json;
  check('20 seeded rules, all pending legal review', rules.length === 20 && rules.every((r) => r.reviewStatus === 'PENDING_LEGAL_REVIEW'));
  check('admins cannot change rules', (await call(`/compliance/rules/${rules[0].id}/review`, { method: 'PUT', token: na, body: { status: 'VERIFIED', note: 'x' } })).status === 403);
  check('marking a rule reviewed needs a note', (await call(`/compliance/rules/${rules[0].id}/review`, { method: 'PUT', token: sa, body: { status: 'VERIFIED', note: ' ' } })).json?.code === 'COMMENT_REQUIRED');
  let r = await call(`/compliance/rules/${rules[0].id}/review`, { method: 'PUT', token: sa, body: { status: 'VERIFIED', note: 'Confirmed by counsel (test), opinion dated 28 Nov 2026.' } });
  check('Super Admin marks a rule legally reviewed (new version kept)', r.json?.reviewStatus === 'VERIFIED' && r.json.version === 2);

  section('Story checks');
  const cats = (await call('/categories', { token: sa })).json;
  const mk = async (headline, paras, extra = {}, actions = ['submit', 'start_review', 'approve', 'publish']) => {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline, categoryId: cats[0].id } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body: doc(...paras), ...extra } })).json;
    for (const action of actions) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return a;
  };
  const risky = await mk('Bail plea heard', ['The accused appeared for the bail plea hearing on Monday. The rape victim, police said, has given a statement.', P]);
  r = await call(`/compliance/articles/${risky.id}/run`, { method: 'POST', token: na });
  const flagged = r.json.results.filter((x) => x.outcome === 'REVIEW').map((x) => x.ruleKey);
  check('editorial-risk prompts raised for review (not blocked)', flagged.includes('RISK-SEXUAL-OFFENCE-VICTIM') && flagged.includes('RISK-SUB-JUDICE') && r.json.passed === true, flagged.join(','));
  const clean = await mk('Drains plan approved', [P, P]);
  r = await call(`/compliance/articles/${clean.id}/run`, { method: 'POST', token: na });
  check('a clean story raises nothing', r.json.results.every((x) => ['PASS', 'NOT_APPLICABLE'].includes(x.outcome)), r.json.results.filter((x) => !['PASS', 'NOT_APPLICABLE'].includes(x.outcome)).map((x) => x.ruleKey).join(','));
  const sponsored = await mk('Mall festival offers', [P, P], { isSponsored: true }, ['submit', 'start_review', 'approve']);
  r = await call(`/compliance/articles/${sponsored.id}/run`, { method: 'POST', token: na });
  check('unlabelled sponsored story fails', r.json.results.some((x) => x.ruleKey === 'SPONSORED-LABELLED' && x.outcome === 'FAIL'));

  section('Issue checks');
  const en = (await call('/publications', { token: sa })).json.find((p) => p.slug === 'trieagle-times-en-daily');
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'thane', name: 'Thane', type: 'CITY' } })).json;
  const tpl = (await call('/templates', { token: sa })).json.find((t) => t.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: TODAY, templateId: tpl.id } })).json;
  r = await call(`/compliance/issues/${issue.id}/run`, { method: 'POST', token: na });
  const byKey = Object.fromEntries(r.json.results.map((x) => [x.ruleKey, x]));
  check('incomplete imprint particulars fail', byKey['PRP-IMPRINT-FIELDS']?.outcome === 'FAIL' && r.json.passed === false);
  check('masthead and imprint blocks found', byKey['TITLE-MASTHEAD-FRONT']?.outcome === 'PASS' && byKey['PRP-IMPRINT-PRESENT']?.outcome === 'PASS');
  check('unverified registration fails', byKey['PRGI-REGISTRATION-VERIFIED']?.outcome === 'FAIL');
  check('“RNI” wording is flagged for counsel', byKey['PRGI-AUTHORITY-NAME']?.outcome === 'REVIEW');
  check('print rules wait for preflight', byKey['PRINT-NO-OVERFLOW']?.outcome === 'NOT_RUN');
  check('admins cannot override', (await call(`/compliance/reports/${r.json.id}/overrides`, { method: 'POST', token: na, body: { ruleKey: 'PRP-IMPRINT-FIELDS', justification: 'x'.repeat(30) } })).status === 403);

  await call(`/settings/publications/${en.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} for {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
  await call(`/settings/publications/${en.id}/verify-registration`, { method: 'POST', token: sa, body: { evidence: 'Checked against the registration certificate (test)' } });
  await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: sa });
  // The sponsored story goes into an empty slot on page 3 by hand.
  const p3 = (await call(`/newspapers/${issue.id}/pages/3`, { token: sa })).json;
  const groups = [...new Set(p3.blocks.filter((b) => b.content?.slot?.group && !b.articleId && b.content.slot.kind !== 'ad').map((b) => b.content.slot.group))];
  const freeGroup = groups[0] ?? p3.blocks.find((b) => b.content?.slot?.group && b.content.slot.kind !== 'ad').content.slot.group;
  if (!groups.length) await call(`/newspapers/${issue.id}/pages/3/unplace`, { method: 'POST', token: sa, body: { group: freeGroup, expectedRevision: p3.page.revision } });
  const p3b = (await call(`/newspapers/${issue.id}/pages/3`, { token: sa })).json;
  r = await call(`/newspapers/${issue.id}/pages/3/place`, { method: 'POST', token: sa, body: { group: freeGroup, articleId: sponsored.id, expectedRevision: p3b.page.revision } });
  check('approved sponsored story placed in print', r.status === 201, JSON.stringify(r.json).slice(0, 200));
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'submit' } });
  check('submit runs compliance and keeps the report', r.json?.status === 'PENDING_APPROVAL' && r.json.compliance && r.json.compliance.passed === false, JSON.stringify(r.json?.compliance ?? r.json).slice(0, 300));
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('publication blocked by the open mandatory failure', r.json?.code === 'COMPLIANCE_FAILED' && r.json.details.some((d) => d.ruleKey === 'SPONSORED-LABELLED'), JSON.stringify(r.json).slice(0, 300));
  const repId = r.json.complianceReportId;
  check('override needs a real justification', (await call(`/compliance/reports/${repId}/overrides`, { method: 'POST', token: sa, body: { ruleKey: 'SPONSORED-LABELLED', justification: 'ok' } })).json?.code === 'COMMENT_REQUIRED');
  r = await call(`/compliance/reports/${repId}/overrides`, { method: 'POST', token: sa, body: { ruleKey: 'SPONSORED-LABELLED', justification: 'The page carries the sponsor box printed by the advertiser; confirmed with legal (test).' } });
  check('Super Admin records a justified override', r.json?.passedWithOverrides === true);
  r = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('publication proceeds with the override (carried to the new check)', r.json?.status === 'PUBLISHED', JSON.stringify(r.json).slice(0, 300));
  const audit = JSON.stringify((await call('/audit?pageSize=100', { token: sa })).json);
  check('audit: runs, override, carried override, rule review', ['compliance.run', 'compliance.override', 'compliance.override.carried', 'compliance.rule.review'].every((a) => audit.includes(a)));

  section('Grievances');
  r = await call('/public/grievances', { method: 'POST', body: { name: 'Ravi Kumar', email: 'ravi@example.com', subject: 'Wrong name in a story', details: 'The story about the ward meeting printed my name incorrectly on page 3.', consent: true } });
  check('reader files a grievance (ticket and due date)', /^TT\/GRV\//.test(r.json?.ticket ?? '') && Boolean(r.json.dueBy));
  const g = (await call('/grievances', { token: na })).json.find((x) => x.ticketNumber === r.json.ticket);
  check('it appears in the grievance desk', g?.status === 'RECEIVED');
  check('read-only staff cannot respond', (await call(`/grievances/${g.id}`, { method: 'PATCH', token: na, body: { status: 'ACKNOWLEDGED' } })).status === 403);
  check('acknowledged', (await call(`/grievances/${g.id}`, { method: 'PATCH', token: sa, body: { status: 'ACKNOWLEDGED' } })).json?.acknowledgedAt);
  check('resolving needs the decision text', (await call(`/grievances/${g.id}`, { method: 'PATCH', token: sa, body: { status: 'RESOLVED' } })).json?.code === 'COMMENT_REQUIRED');
  r = await call(`/grievances/${g.id}`, { method: 'PATCH', token: sa, body: { status: 'RESOLVED', response: 'Correction published on 6 December; thank you.' } });
  check('resolved with the decision recorded', r.json?.status === 'RESOLVED' && Boolean(r.json.respondedAt));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
