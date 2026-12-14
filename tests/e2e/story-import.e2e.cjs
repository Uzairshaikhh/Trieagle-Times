/**
 * Admin "Import stories": a prepared story file becomes DRAFTS (never published) in the right
 * sections, with summary, sub-heading, tags, SEO fields, incident date and internal notes; a
 * second import of the same file skips everything. IMPORT_FILE may point at a real newsroom-feed
 * file; otherwise a two-story sample is used.
 * Needs the API (:4000), website (:3000) and admin (:3001) on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const { authenticator } = createRequire(path.join(ROOT, 'apps/api/package.json'))('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const ADMIN = 'http://localhost:3001';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const para = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const SAMPLE = [
  { code: 'T1', category: 'national', headline: 'Test Import: Border Force Finds Tunnel Near Samba', subheadline: 'Officials say the search continues.', summary: 'A tunnel was found during a search operation near the border.', body: { type: 'doc', content: [para('Security forces found a tunnel during a search on Sunday morning, officials said.'), { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Background' }] }, { type: 'bulletList', content: [{ type: 'listItem', content: [para('About a dozen tunnels have been found over the years.')] }] }] }, slug: 'test-import-samba-tunnel', seoTitle: 'Tunnel Found Near Samba', seoDescription: 'A tunnel was found near the border in Samba.', tags: ['Samba', 'Border security'], isFeatured: true, isBreaking: false, incidentDate: '2026-12-13', editorialNotes: 'INTERNAL: verify with BSF before publishing.' },
  { code: 'T2', category: 'legal', headline: 'Test Import: High Court Refuses Interim Injunction in Cement Trademark Case', subheadline: null, summary: 'The court found no prima facie infringement.', body: { type: 'doc', content: [para('The High Court dismissed the application for an interim injunction on Monday.')] }, slug: 'test-import-cement-trademark', seoTitle: null, seoDescription: null, tags: ['Trademark'], isFeatured: false, isBreaking: false, incidentDate: '2026-12-07', editorialNotes: 'INTERNAL: check the full order.' },
];

(async () => {
  const file = process.env.IMPORT_FILE ?? path.join(os.tmpdir(), `story-import-${Date.now()}.json`);
  if (!process.env.IMPORT_FILE) fs.writeFileSync(file, JSON.stringify(SAMPLE));
  const stories = JSON.parse(fs.readFileSync(file, 'utf8'));

  const t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  const sa = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.id, c.slug]));

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await new Promise((ok) => setTimeout(ok, 31_000 - (Date.now() % 30_000)));
  await page.fill('input[name=code]', authenticator.generate(S));
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));

  await page.goto(ADMIN + '/story-import');
  check('“Import stories” is in the Editorial menu', await page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Import stories' }).waitFor({ timeout: 15000 }).then(() => true, () => false));
  await page.getByTestId('import-file').setInputFiles(file);
  await page.getByTestId('import-row').first().waitFor();
  check('the file is previewed before anything is created', (await page.getByTestId('import-row').count()) === stories.length && (await call(`/articles?language=en&q=${encodeURIComponent(stories[0].headline.slice(0, 100))}`, { token: sa })).json.items.length === 0);
  await page.getByTestId('import-run').click();
  await page.getByTestId('import-summary').waitFor({ timeout: 300_000 });
  const rowsText = await page.getByTestId('import-row').allInnerTexts();
  check(`all ${stories.length} stories became drafts`, rowsText.every((r) => r.includes('Draft created')), rowsText.filter((r) => !r.includes('Draft created')).join(' | ').slice(0, 600));

  let ok = 0;
  const problems = [];
  for (const s of stories) {
    const hit = (await call(`/articles?language=en&q=${encodeURIComponent(s.headline.slice(0, 100))}`, { token: sa })).json.items.find((a) => a.headline === s.headline);
    if (!hit) { problems.push(`${s.code}: missing`); continue; }
    const a = (await call(`/articles/${hit.id}`, { token: sa })).json;
    const bad = [
      a.status !== 'DRAFT' && `status ${a.status}`,
      cats[a.categoryId] !== s.category && `section ${cats[a.categoryId]}`,
      (a.summary ?? null) !== (s.summary ?? null) && 'summary',
      (a.subheadline ?? null) !== (s.subheadline ?? null) && 'subheadline',
      String(a.incidentDate ?? '').slice(0, 10) !== String(s.incidentDate ?? '') && `incident ${a.incidentDate}`,
      (a.editorialNotes ?? '') !== (s.editorialNotes ?? '') && 'notes',
      (a.tags?.length ?? 0) !== new Set((s.tags ?? []).map((x) => x.toLowerCase())).size && `tags ${a.tags?.length}/${s.tags?.length}`,
      a.isFeatured !== Boolean(s.isFeatured) && 'featured',
      a.wordCount < 10 && 'body empty',
    ].filter(Boolean);
    if (bad.length) problems.push(`${s.code}: ${bad.join(', ')}`);
    else ok++;
  }
  check('each draft has its section, summary, sub-heading, tags, incident date, notes and text', ok === stories.length, problems.join(' | ').slice(0, 800));
  const published = (await call('/articles?language=en&status=PUBLISHED', { token: sa })).json.items.filter((a) => stories.some((s) => s.headline === a.headline));
  check('nothing was published', published.length === 0);
  const firstSlug = stories[0].slug;
  check('the internal notes never reach the website (draft not public)', (await fetch(`http://localhost:3000/en/${stories[0].category}/${firstSlug}`)).status === 404);

  // Importing the same file again creates nothing new.
  await page.goto(ADMIN + '/story-import');
  await page.getByTestId('import-file').setInputFiles(file);
  await page.getByTestId('import-run').click();
  await page.getByTestId('import-summary').waitFor({ timeout: 300_000 });
  const again = await page.getByTestId('import-row').allInnerTexts();
  check('a second import skips stories already in the newsroom', again.every((r) => r.includes('Already in the newsroom')), again.join(' | ').slice(0, 300));

  // A broken file is refused with a clear message.
  const bad = path.join(os.tmpdir(), `story-import-bad-${Date.now()}.json`);
  fs.writeFileSync(bad, '{"not":"a list"}');
  await page.goto(ADMIN + '/story-import');
  await page.getByTestId('import-file').setInputFiles(bad);
  check('a wrong file is refused with a clear message', await page.getByText('The file must contain a list of stories.').waitFor({ timeout: 10000 }).then(() => true, () => false));
  await browser.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
