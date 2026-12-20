/**
 * Multi-page newspapers: any page count (4, 8, 12, 16, 24, 40 and a custom 7) built from the
 * existing templates; add/insert/blank/duplicate/reorder/delete pages; move an element to another
 * page; page purpose labels steering auto-fill; page grid; layout checks; print settings; complete
 * multi-page proof PDFs; English and Hindi editions on the same date; designer permissions.
 * Needs API (:4000), admin (:3001, print renderer) on a FRESHLY SEEDED database.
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
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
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
async function enrol(email, password, newPassword) {
  const r = await call('/auth/login', { method: 'POST', body: { email, password } });
  let token = r.json.accessToken;
  if ((await call('/auth/me', { token })).json.mustChangePassword) await call('/auth/password', { method: 'POST', token, body: { currentPassword: password, newPassword } });
  if (r.json.status === 'MFA_ENROLLMENT_REQUIRED' || !(await call('/auth/me', { token })).json.mfaEnabled) {
    const s = await call('/auth/mfa/setup', { method: 'POST', token });
    if (s.json?.secret) token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } })).json.accessToken;
  }
  return token;
}
const dayFromNow = (n) => new Date(Date.now() + 330 * 60000 + n * 86400000).toISOString().slice(0, 10);
const pdfPages = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
const doc = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const LONG = 'The district sports association announced the schedule for the inter-school football tournament on Tuesday, with forty teams taking part over three weeks at four grounds across the city, and the finals will be played under lights.';

(async () => {
  section('Setup');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const hi = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  const edEn = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'thane', name: 'Thane', type: 'CITY' } })).json;
  const edHi = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: hi.id, slug: 'thane', name: 'ठाणे', type: 'CITY' } })).json;
  const tpl = (await call('/templates', { token: sa })).json.find((t) => t.familyKey === 'TT-CLE-001');
  const ref = (await call('/templates', { token: sa })).json.find((t) => t.familyKey === 'TT-REF-001');
  check('existing templates still available (101 incl. the official design)', (await call('/templates', { token: sa })).json.length === 101);
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const dsU = (await call('/users', { method: 'POST', token: sa, body: { email: 'mp-designer@example.com', displayName: 'Mira Designer', roleIds: [roles.find((r) => r.key === 'NEWSPAPER_DESIGNER').id] } })).json;
  const ds = await enrol('mp-designer@example.com', dsU.temporaryPassword, 'Multi-Page-Designer-26');

  section('Any page count');
  const made = {};
  for (const [i, n] of [4, 8, 12, 16, 24, 40, 7].entries()) {
    const r = await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: edEn.id, issueDate: dayFromNow(40 + i), templateId: tpl.id, pageCount: n } });
    made[n] = r.json;
    const roleList = r.json.pages?.map((p) => p.role) ?? [];
    check(`${n}-page newspaper created`, r.status === 201 && r.json.pageCount === n && roleList.length === n && roleList[0] === 'FRONT' && roleList[n - 1] === 'BACK', `${r.status} ${roleList.join(',')}`);
  }
  check('more than the limit is refused', (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: edEn.id, issueDate: dayFromNow(60), templateId: tpl.id, pageCount: 97 } })).status === 400);
  const p1 = (await call(`/newspapers/${made[24].id}/pages/1`, { token: sa })).json;
  const p24 = (await call(`/newspapers/${made[24].id}/pages/24`, { token: sa })).json;
  const p12 = (await call(`/newspapers/${made[24].id}/pages/12`, { token: sa })).json;
  check('front page keeps the masthead; back page and inside pages come from the template', p1.blocks.some((b) => b.type === 'MASTHEAD') && !p12.blocks.some((b) => b.type === 'MASTHEAD') && p12.blocks.length > 3 && p24.blocks.length > 3);
  const official = await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: edEn.id, issueDate: dayFromNow(61), templateId: ref.id, pageCount: 12 } });
  check('the official design extends to 12 pages', official.status === 201 && official.json.pageCount === 12);
  const hiIssue = await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: hi.id, editionId: edHi.id, issueDate: dayFromNow(40), templateId: tpl.id, pageCount: 8 } });
  check('Hindi and English editions for the same date, each with its own pages', hiIssue.status === 201 && hiIssue.json.language === 'hi' && made[4].language === 'en' && hiIssue.json.pageCount === 8);
  const special = await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: edEn.id, issueDate: dayFromNow(62), templateId: tpl.id, pageCount: 16, isSpecialEdition: true, title: 'Monsoon Special' } });
  check('special edition flag and name', special.status === 201 && special.json.title === 'Monsoon Special');

  section('Page operations (8-page issue)');
  const id = made[8].id;
  let r = await call(`/newspapers/${id}/pages`, { method: 'POST', token: ds, body: { count: 2, after: 3 } });
  let iss = (await call(`/newspapers/${id}`, { token: ds })).json;
  check('two pages inserted after page 3', r.json.pageCount === 10 && r.json.added.join() === '4,5' && iss.pages.length === 10 && iss.pages[9].role === 'BACK');
  r = await call(`/newspapers/${id}/pages`, { method: 'POST', token: ds, body: { count: 1, after: 10, kind: 'blank' } });
  iss = (await call(`/newspapers/${id}`, { token: ds })).json;
  const last = (await call(`/newspapers/${id}/pages/11`, { token: ds })).json;
  check('a blank page added at the end becomes the back page', r.json.pageCount === 11 && iss.pages[10].role === 'BACK' && iss.pages[9].role !== 'BACK' && last.blocks.every((b) => ['FOLIO', 'IMPRINT', 'CORRECTIONS'].includes(b.type)), last.blocks.map((b) => b.type).join(','));
  let checks = (await call(`/newspapers/${id}/checks`, { token: ds })).json;
  check('the blank page is flagged (never silently left empty)', checks.some((c) => c.code === 'BLANK_PAGE' && c.page === 11));
  check('11 pages: the printer page-multiple warning appears', checks.some((c) => c.code === 'PRINT_PAGE_MULTIPLE'));
  r = await call(`/newspapers/${id}/pages/2/duplicate`, { method: 'POST', token: ds });
  const dup = (await call(`/newspapers/${id}/pages/3`, { token: ds })).json;
  const orig = (await call(`/newspapers/${id}/pages/2`, { token: ds })).json;
  check('page duplicated right after itself (design, no stories)', r.json.pageCount === 12 && dup.blocks.length === orig.blocks.length && dup.blocks.every((b) => !b.articleId));
  const dup1 = await call(`/newspapers/${id}/pages/1/duplicate`, { method: 'POST', token: ds });
  const copyOfFront = (await call(`/newspapers/${id}/pages/2`, { token: ds })).json;
  check('duplicating the front page leaves the masthead on page 1 only', dup1.status === 201 && !copyOfFront.blocks.some((b) => b.type === 'MASTHEAD'));
  r = await call(`/newspapers/${id}/pages-move`, { method: 'POST', token: ds, body: { from: 5, to: 9 } });
  check('pages reordered', r.status === 201 || r.status === 200);
  check('page 1 cannot be deleted', (await call(`/newspapers/${id}/pages/1`, { method: 'DELETE', token: ds })).json.code === 'FRONT_PAGE');

  // Three stories: a featured national one (front page), a world and a sports story.
  const cats = (await call('/categories', { token: sa })).json;
  const mk = async (headline, slug, featured) => {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline, categoryId: cats.find((c) => c.slug === slug).id } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'Details were given on Tuesday.', body: doc(LONG), isFeatured: featured } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return a;
  };
  await mk('Parliament passes the data protection bill', 'national', true);
  await mk('Climate talks end with a funding pledge', 'world', false);
  const a = await mk('Inter-school football schedule announced', 'sports', false);
  // Page 2 (an inside page) would normally prefer world news; its purpose “Sports” must win.
  check('page purpose can be set', (await call(`/newspapers/${id}/pages/2/meta`, { method: 'PATCH', token: ds, body: { label: 'Sports' } })).json.label === 'Sports');
  const af = (await call(`/newspapers/${id}/autofill`, { method: 'POST', token: ds })).json;
  const page2 = (await call(`/newspapers/${id}/pages/2`, { token: ds })).json;
  check('auto-fill puts the sports story on the page labelled “Sports”', page2.blocks.some((b) => b.articleId === a.id), `${af.placed?.length} placed: ${JSON.stringify(af.placed).slice(0, 200)}`);
  const del = await call(`/newspapers/${id}/pages/2`, { method: 'DELETE', token: ds });
  check('a page with stories needs confirmation', del.status === 409 && del.json.code === 'PAGE_HAS_CONTENT');
  // Move the story to page 6 first, then delete page 2 without losing it.
  const head = page2.blocks.find((b) => b.articleId === a.id);
  const mv = await call(`/newspapers/${id}/blocks/${head.id}/move-to-page`, { method: 'POST', token: ds, body: { toPage: 6 } });
  const page6 = (await call(`/newspapers/${id}/pages/6`, { token: ds })).json;
  check('a whole story moves to another page', mv.status === 200 && mv.json.moved >= 2 && page6.blocks.some((b) => b.articleId === a.id), JSON.stringify(mv.json));
  const before = (await call(`/newspapers/${id}`, { token: ds })).json.pageCount;
  const del2 = await call(`/newspapers/${id}/pages/2?force=true`, { method: 'DELETE', token: ds });
  check('page deleted after confirmation; later pages move up', del2.status === 200 && del2.json.pageCount === before - 1);
  check('the moved story is still on the issue', (await call(`/newspapers/${id}/pages/5`, { token: ds })).json.blocks.some((b) => b.articleId === a.id));
  const masthead = (await call(`/newspapers/${id}/pages/1`, { token: ds })).json.blocks.find((b) => b.type === 'MASTHEAD');
  check('protected elements cannot move to another page', (await call(`/newspapers/${id}/blocks/${masthead.id}/move-to-page`, { method: 'POST', token: ds, body: { toPage: 2 } })).json.code === 'PROTECTED');

  section('Grid, layout checks, print settings');
  const g = await call(`/newspapers/${id}/pages/2/meta`, { method: 'PATCH', token: ds, body: { columns: 5, gutterMm: 5, margins: { top: 14, right: 12, bottom: 14, left: 12 } } });
  check('page grid (columns, gutter, margins) can be changed', g.json?.grid?.columns === 5 && g.json.grid.margins.left === 12);
  check('impossible grids are refused', (await call(`/newspapers/${id}/pages/2/meta`, { method: 'PATCH', token: ds, body: { columns: 20, gutterMm: 20, margins: { top: 10, right: 10, bottom: 10, left: 10 } } })).json?.code === 'INVALID_GRID');
  // A text frame pushed past the page edge and onto the centre fold.
  const pg = (await call(`/newspapers/${id}/pages/3`, { token: ds })).json;
  const tf = pg.blocks.find((b) => b.type === 'TEXT_FLOW') ?? pg.blocks.find((b) => b.type === 'HEADLINE');
  const far = await call(`/newspapers/${id}/pages/3`, { method: 'PATCH', token: ds, body: { expectedRevision: pg.page.revision, ops: [{ op: 'update', id: tf.id, patch: { xMm: pg.page.widthMm - tf.widthMm / 2 } }] } });
  check('elements can never be moved beyond the page and bleed', far.json?.code === 'OUT_OF_BOUNDS');
  // Into the bleed: past the trim line (would be cut off when trimmed) — allowed, but flagged.
  const into = await call(`/newspapers/${id}/pages/3`, { method: 'PATCH', token: ds, body: { expectedRevision: pg.page.revision, ops: [{ op: 'update', id: tf.id, patch: { xMm: pg.page.widthMm + pg.page.bleedMm - tf.widthMm } }] } });
  check('setup: frame moved into the bleed', into.status === 200 && pg.page.bleedMm > 0, `${into.status} bleed ${pg.page.bleedMm} ${JSON.stringify(into.json).slice(0, 120)}`);
  checks = (await call(`/newspapers/${id}/checks`, { token: ds })).json;
  check('text crossing the page edge is an error', checks.some((c) => c.code === 'OFF_PAGE' && c.level === 'error' && c.page === 3), JSON.stringify(checks.filter((c) => c.page === 3)).slice(0, 300));
  check('designers cannot change printer settings', (await call('/settings/print', { method: 'PUT', token: ds, body: { pageMultiple: 2 } })).status === 403);
  check('Super Admin sets the printer page multiple', (await call('/settings/print', { method: 'PUT', token: sa, body: { pageMultiple: 1 } })).json.pageMultiple === 1);
  checks = (await call(`/newspapers/${id}/checks`, { token: ds })).json;
  check('with page multiple 1 the warning disappears', !checks.some((c) => c.code === 'PRINT_PAGE_MULTIPLE'));
  await call('/settings/print', { method: 'PUT', token: sa, body: { pageMultiple: 4 } });
  check('a 24-page issue meets the multiple-of-4 rule', !(await call(`/newspapers/${made[24].id}/checks`, { token: sa })).json.some((c) => c.code === 'PRINT_PAGE_MULTIPLE'));
  check('the existing template raises no false layout warnings on its own pages', !(await call(`/newspapers/${made[24].id}/checks`, { token: sa })).json.some((c) => ['OFF_PAGE', 'TEXT_OVERLAP', 'COVERED_TEXT', 'CENTRE_FOLD'].includes(c.code)));

  section('Complete multi-page PDFs');
  for (const n of [24, 40]) {
    const t0 = Date.now();
    const ex = await call(`/newspapers/${made[n].id}/exports`, { method: 'POST', token: sa, body: { kind: 'PROOF' } });
    const exp = ex.json?.export ?? ex.json;
    const dl = exp?.id ? await call(`/exports/${exp.id}/download`, { token: sa }) : null;
    const pages = dl?.buf ? pdfPages(dl.buf) : 0;
    check(`${n}-page proof PDF has all ${n} pages`, dl?.status === 200 && pages === n, `${ex.status} ${pages} pages · ${Math.round((Date.now() - t0) / 1000)}s ${JSON.stringify(ex.json).slice(0, 200)}`);
    if (dl?.buf) {
      const sizes = [...dl.buf.toString('latin1').matchAll(/\/TrimBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => `${Math.round(((+m[3] - +m[1]) / 72) * 25.4)}x${Math.round(((+m[4] - +m[2]) / 72) * 25.4)}`);
      check(`${n}-page PDF: every page has the same trim size`, sizes.length === n && new Set(sizes).size === 1, [...new Set(sizes)].join(','));
    }
  }

  section('Permissions');
  const tryApprove = await call(`/newspapers/${made[12].id}/transitions`, { method: 'POST', token: ds, body: { action: 'approve_publish' } });
  check('a designer cannot approve or publish (refused; issue unchanged)', [400, 403].includes(tryApprove.status) && (await call(`/newspapers/${made[12].id}`, { token: sa })).json.status !== 'PUBLISHED', `${tryApprove.status} ${tryApprove.json?.code}`);
  check('a designer cannot make the final print file', (await call(`/newspapers/${made[12].id}/exports`, { method: 'POST', token: ds, body: { kind: 'PRINT' } })).status === 403);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
