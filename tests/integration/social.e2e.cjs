/**
 * Social media links (Settings → footer) and the site favicon.
 * Needs API (:4000), web (:3000) on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}

(async () => {
  let sa = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: authenticator.generate(S) } })).json.accessToken;

  check('no links by default', JSON.stringify((await call('/public/social')).json) === '{}');
  let html;

  let r = await call('/settings/social', { method: 'PUT', token: sa, body: { facebook: 'http://facebook.com/x' } });
  check('plain http refused', r.status === 400 && r.json?.code === 'INVALID_URL');
  r = await call('/settings/social', { method: 'PUT', token: sa, body: { instagram: 'https://evil.example.com/instagram.com' } });
  check('a link to another site refused', r.status === 400 && r.json?.field === 'instagram');
  r = await call('/settings/social', { method: 'PUT', token: sa, body: { youtube: 'not a link' } });
  check('a non-link refused', r.status === 400);
  r = await call('/settings/social', { method: 'PUT', token: sa, body: { facebook: 'https://www.facebook.com/trieagletimes', x: 'https://x.com/trieagletimes', youtube: 'https://www.youtube.com/@trieagletimes', whatsapp: 'https://whatsapp.com/channel/0029Test', linkedin: '' } });
  check('valid links saved (empty ones dropped)', r.status === 200 && Object.keys(r.json).length === 4 && !('linkedin' in r.json), JSON.stringify(r.json));
  check('public endpoint returns them', (await call('/public/social')).json?.x === 'https://x.com/trieagletimes');

  // The site caches the links for up to a minute.
  let found = false;
  for (let i = 0; i < 40 && !found; i++) {
    html = await fetch(`${WEB}/en?nocache=${Date.now()}`).then((t) => t.text());
    found = html.includes('data-testid="social-links"');
    if (!found) await new Promise((res) => setTimeout(res, 2000));
  }
  check('footer shows the social links', found && html.includes('https://x.com/trieagletimes') && html.includes('Trieagle Times on YouTube'));
  check('links open safely in a new tab', /href="https:\/\/www\.facebook\.com\/trieagletimes"[^>]*rel="noopener noreferrer me"/.test(html) || /rel="noopener noreferrer me"[^>]*href="https:\/\/www\.facebook\.com\/trieagletimes"/.test(html));
  const hiHtml = await fetch(`${WEB}/hi`).then((t) => t.text());
  check('Hindi footer labels them in Hindi', hiHtml.includes('हमसे जुड़ें'));

  const icon = await fetch(`${WEB}/icon.png`);
  check('favicon served', icon.status === 200 && (icon.headers.get('content-type') ?? '').includes('image/png'));
  check('pages declare the favicon and phone icon', /<link rel="icon" href="\/icon\.png[^"]*"/.test(html) && html.includes('apple-icon.png'));
  const audit = JSON.stringify((await call('/audit?pageSize=50', { token: sa })).json);
  check('audit records the change', audit.includes('settings.social.update'));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
