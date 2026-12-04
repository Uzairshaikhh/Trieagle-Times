/**
 * Article tools: duplicate, version compare, signed preview link rendered by the website.
 * Needs API (:4000) and web (:3000) on a FRESHLY SEEDED database.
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
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  t = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  const cats = (await call('/categories', { token: t })).json;
  const tag = (await call('/tags', { method: 'POST', token: t, body: { name: 'Monsoon' } })).json;

  let a = (await call('/articles', { method: 'POST', token: t, body: { language: 'en', headline: 'Drains cleared before the rain', categoryId: cats[0].id } })).json;
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: t, body: { expectedVersion: a.version, summary: 'Ward teams finished desilting.', body: doc('First paragraph about drains.', 'Second paragraph about pumps.', 'Third paragraph about helplines.'), tagIds: tag?.id ? [tag.id] : undefined, changeSummary: 'First draft' } })).json;
  const v2 = a.version;
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: t, body: { expectedVersion: a.version, headline: 'Drains cleared ahead of the monsoon', body: doc('First paragraph about drains.', 'Third paragraph about helplines.', 'A new closing paragraph.'), changeSummary: 'Tightened' } })).json;

  const d = (await call(`/articles/${a.id}/compare?from=${v2}&to=${a.version}`, { token: t })).json;
  check('compare: headline change shown', d.headline.changed && d.headline.from === 'Drains cleared before the rain' && d.headline.to === 'Drains cleared ahead of the monsoon');
  check('compare: removed and added paragraphs', d.body.some((b) => b.op === 'removed' && b.text.startsWith('Second')) && d.body.some((b) => b.op === 'added' && b.text.startsWith('A new closing')) && d.body.filter((b) => b.op === 'same').length === 2, JSON.stringify(d.body));
  check('compare: unknown version is a clear 404', (await call(`/articles/${a.id}/compare?from=1&to=99`, { token: t })).json?.code === 'VERSION_NOT_FOUND');

  const copy = (await call(`/articles/${a.id}/duplicate`, { method: 'POST', token: t })).json;
  check('duplicate: a new draft with the same text, section and tags', copy.id !== a.id && copy.status === 'DRAFT' && copy.headline === 'Copy of Drains cleared ahead of the monsoon' && JSON.stringify(copy.body).includes('A new closing paragraph') && copy.categoryId === a.categoryId && (!tag?.id || (copy.tags ?? copy.tagIds ?? []).length >= 1), JSON.stringify(copy).slice(0, 200));
  check('duplicate: the original is untouched', (await call(`/articles/${a.id}`, { token: t })).json.headline === 'Drains cleared ahead of the monsoon');

  const p = (await call(`/articles/${a.id}/preview-link`, { method: 'POST', token: t })).json;
  check('preview link is signed and expires', /\/en\/preview\/[0-9a-f-]{36}\?exp=\d+&sig=/.test(p.url) && new Date(p.expiresAt) > new Date());
  const url = new URL(p.url);
  const api = await call(`/public/preview/${a.id}${url.search}`);
  check('preview data available for an unpublished draft', api.json?.headline === 'Drains cleared ahead of the monsoon' && api.json.preview?.status === 'DRAFT');
  check('preview without a valid signature is refused', (await call(`/public/preview/${a.id}?exp=${url.searchParams.get('exp')}&sig=forged`)).status === 403);
  check('the draft is still not public', (await call(`/public/article/en/${a.slug}`)).status === 404);
  const html = await fetch(`http://localhost:3000${url.pathname}${url.search}`).then((r) => r.text());
  check('website renders the preview with a banner and noindex', html.includes('data-testid="preview-banner"') && html.includes('Drains cleared ahead of the monsoon') && /<meta name="robots" content="noindex/.test(html));
  const audit = JSON.stringify((await call('/audit?action=article.duplicate&pageSize=10', { token: t })).json);
  check('audit: duplicate recorded', audit.includes('article.duplicate'));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
