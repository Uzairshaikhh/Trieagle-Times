/**
 * Free editorial assistance (publisher's rule: free AI only).
 * Built-in duplicate check and tag/section suggestions; optional LOCAL model that cannot be
 * pointed at a paid/external API, is off by default, and fails gracefully.
 *   node tests/integration/assist.e2e.cjs   (API on a freshly seeded database)
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const { authenticator } = createRequire(path.join(ROOT, 'apps/api/package.json'))('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const A = 'The municipal corporation approved the monsoon preparedness plan on Friday after councillors debated drain cleaning, road repairs and the cost of desilting the city’s main nullahs before the rains.';
const A2 = 'Officials said contractors would begin work in the western suburbs next week and complete it before the first heavy showers expected in early June.';

(async () => {
  let sa = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: authenticator.generate(S) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const cats = (await call('/categories', { token: sa })).json;
  const city = cats.find((c) => c.slug === 'maharashtra') ?? cats[0];
  const sports = cats.find((c) => c.slug === 'sports') ?? cats[1];
  const tag = (await call('/tags', { method: 'POST', token: sa, body: { language: 'en', name: 'Monsoon' } })).json;
  const mk = async (headline, cat, ...paras) => {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline, categoryId: cat.id } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body: doc(...paras) } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return a;
  };
  const first = await mk('Corporation clears monsoon plan', city, A, A2);
  await mk('Desilting of drains to start next week', city, 'Drain desilting in the city will begin next week, the municipal corporation said, as part of monsoon preparedness and road repairs.', A2);
  await mk('Mumbai win the league final', sports, 'Mumbai won the league final by six wickets on Sunday as their captain scored an unbeaten century at the stadium.', 'The team will now play the national tournament in the new season.');

  const r = await call('/assist/check', { method: 'POST', token: sa, body: { language: 'en', headline: 'Monsoon plan approved by corporation', text: `${A} ${A2}` } });
  check('duplicate check finds the near-identical story', r.json.duplicates[0]?.id === first.id && r.json.duplicates[0].bodySimilarity >= 80, JSON.stringify(r.json.duplicates[0]));
  check('unrelated stories are not flagged', !r.json.duplicates.some((d) => /league/.test(d.headline)));
  check('existing tag found in the text is suggested', r.json.tags.some((t) => t.id === tag.id));
  check('the matching section is suggested first', r.json.categories[0]?.id === city.id, JSON.stringify(r.json.categories));
  check('the story itself is excluded', !(await call('/assist/check', { method: 'POST', token: sa, body: { articleId: first.id, language: 'en', headline: first.headline, text: `${A} ${A2}` } })).json.duplicates.some((d) => d.id === first.id));
  check('works for Hindi text', (await call('/assist/check', { method: 'POST', token: sa, body: { language: 'hi', headline: 'मानसून योजना', text: 'नगर निगम ने मानसून की तैयारी की योजना को मंज़ूरी दी।' } })).status === 201);

  const ai = (await call('/settings/ai', { token: sa })).json;
  check('optional local AI is off by default', ai.enabled === false);
  check('with AI off, headline ideas say so (everything else works)', (await call('/assist/headlines', { method: 'POST', token: sa, body: { language: 'en', headline: 'x', text: A } })).json.code === 'AI_DISABLED');
  for (const url of ['https://api.openai.com/v1', 'https://api.anthropic.com', 'https://generativelanguage.googleapis.com', 'http://8.8.8.8:11434'])
    check(`a paid / external endpoint is refused (${new URL(url).hostname})`, (await call('/settings/ai', { method: 'PUT', token: sa, body: { enabled: true, endpoint: url } })).json.code === 'NOT_LOCAL');
  check('a local model server can be set', (await call('/settings/ai', { method: 'PUT', token: sa, body: { enabled: true, endpoint: 'http://127.0.0.1:59999', model: 'llama3.2:3b' } })).json.enabled === true);
  const down = await call('/assist/headlines', { method: 'POST', token: sa, body: { language: 'en', headline: 'x', text: A } });
  check('graceful fallback when the local model is not running (no paid fallback)', down.status === 503 && down.json.code === 'AI_UNAVAILABLE');
  check('status reports it unreachable', (await call('/settings/ai', { token: sa })).json.reachable === false);
  await call('/settings/ai', { method: 'PUT', token: sa, body: { enabled: false } });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
