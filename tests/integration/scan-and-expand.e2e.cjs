/**
 * Virus scanning of uploads (clamd protocol) and AI-assisted expansion from verified sources only.
 * Needs the API (:4000) on a FRESHLY SEEDED database, started with CLAMAV_HOST=127.0.0.1 CLAMAV_PORT=13310.
 * Starts its own stand-in clamd (flags the EICAR test signature) and a stand-in local model server.
 *   CLAMAV_HOST=127.0.0.1 CLAMAV_PORT=13310 (stack) && node tests/integration/scan-and-expand.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (t) => console.log(`\n── ${t} ──`);
async function call(p, { method = 'GET', body, token, form } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

// ── Stand-in clamd (INSTREAM) ──
let clamd = null;
const scanned = [];
function startClamd() {
  return new Promise((ok) => {
    clamd = net.createServer((sock) => {
      let buf = Buffer.alloc(0);
      let header = false;
      const chunks = [];
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        if (!header) {
          const i = buf.indexOf(0);
          if (i < 0) return;
          header = true;
          buf = buf.subarray(i + 1);
        }
        while (buf.length >= 4) {
          const len = buf.readUInt32BE(0);
          if (len === 0) {
            const all = Buffer.concat(chunks);
            scanned.push(all.length);
            sock.end(all.includes(Buffer.from('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')) ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
            return;
          }
          if (buf.length < 4 + len) return;
          chunks.push(buf.subarray(4, 4 + len));
          buf = buf.subarray(4 + len);
        }
      });
    }).listen(13310, '127.0.0.1', ok);
  });
}
const stopClamd = () => new Promise((ok) => clamd.close(ok));

// ── Stand-in local model (Ollama /api/generate) ──
let prompts = [];
const chatCalls = [];
const MODEL_OUT = [
  'The revised budget of 4,250 crore rupees includes an additional 40 crore rupees for storm-water drains.',
  'Mayor Sunita Rao welcomed the decision on Friday.',
  'The allocation for drains will rise to 55 crore rupees next year.',
  'The commissioner said, "Roads will be perfect before the monsoon arrives."',
  'Work on 18 underpasses begins in January.',
].join('\n\n');
const ollama = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'stand-in' }] }));
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/chat/completions') {
      chatCalls.push(JSON.parse(b));
      return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: MODEL_OUT } }] }));
    }
    prompts.push(JSON.parse(b).prompt);
    res.end(JSON.stringify({ response: MODEL_OUT }));
  });
}).listen(11566, '127.0.0.1');

async function jpeg(extra = '') {
  // A different colour each time: identical files are de-duplicated by the media library.
  const c = () => Math.floor(Math.random() * 256);
  const img = await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: c(), g: c(), b: c() } } }).jpeg().toBuffer();
  return Buffer.concat([img, Buffer.from(extra)]);
}
async function upload(token, buf, name = 'photo.jpg') {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'image/jpeg' }), name);
  fd.append('altTextEn', 'Test photo');
  return call('/media', { method: 'POST', token, form: fd });
}

(async () => {
  await startClamd();
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  const sa = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;

  section('Virus scanning of uploads');
  let st = (await call('/media-security/status', { token: sa })).json;
  check('scanner configured and reachable', st?.enabled === true && st.reachable === true, JSON.stringify(st));
  let r = await upload(sa, await jpeg());
  check('a clean photo is scanned and accepted', r.status === 201 && r.json?.media?.id, `${r.status}`);
  const clean = (await call(`/media/${r.json.media.id}`, { token: sa })).json;
  check('…and recorded as CLEAN', clean.scanStatus === 'CLEAN', clean.scanStatus);
  const before = (await call('/media?pageSize=200', { token: sa })).json.total;
  r = await upload(sa, await jpeg(EICAR), 'infected.jpg');
  check('a file with malware (EICAR test signature) is refused', r.status === 422 && r.json?.code === 'VIRUS_FOUND' && /Eicar-Test-Signature/.test(r.json.message), JSON.stringify(r.json));
  check('…and nothing was stored', (await call('/media?pageSize=200', { token: sa })).json.total === before);
  check('the file really went through the scanner', scanned.length >= 3);

  await stopClamd();
  r = await upload(sa, await jpeg(EICAR), 'while-down.jpg');
  check('scanner down: the upload is kept but marked NOT_SCANNED (never “clean”)', r.status === 201 && (await call(`/media/${r.json.media.id}`, { token: sa })).json.scanStatus === 'NOT_SCANNED');
  const laterId = r.json.media.id;
  const r2 = await upload(sa, await jpeg(), 'clean-while-down.jpg');
  await startClamd();
  await new Promise((ok) => setTimeout(ok, 31_000)); // the sweep leaves files younger than 30 s alone
  const sw = (await call('/media-security/sweep', { method: 'POST', token: sa })).json;
  check('the sweep scans what was missed', sw.scanned >= 2 && sw.infected === 1, JSON.stringify(sw));
  check('…clean file now CLEAN', (await call(`/media/${r2.json.media.id}`, { token: sa })).json.scanStatus === 'CLEAN');
  const q = (await call(`/media/${laterId}`, { token: sa })).json;
  check('…malware found later is quarantined (INFECTED)', q.scanStatus === 'INFECTED', q.scanStatus);
  const fileUrl = q.urls?.web ?? q.url;
  check('…and is never served again', !fileUrl || (await fetch(`http://localhost:4000${fileUrl}`)).status === 404);
  st = (await call('/media-security/status', { token: sa })).json;
  check('status shows the counts', st.counts.CLEAN >= 2 && st.counts.INFECTED === 1, JSON.stringify(st.counts));

  section('AI-assisted expansion: verified sources only');
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const mk = async (email, key) => {
    const u = (await call('/users', { method: 'POST', token: sa, body: { email, displayName: key, roleIds: [roles.find((x) => x.key === key).id] } })).json;
    let tk = (await call('/auth/login', { method: 'POST', body: { email, password: u.temporaryPassword } })).json.accessToken;
    await call('/auth/password', { method: 'POST', token: tk, body: { currentPassword: u.temporaryPassword, newPassword: 'Expand-Test-Desk-2026' } });
    const l = (await call('/auth/login', { method: 'POST', body: { email, password: 'Expand-Test-Desk-2026' } })).json;
    if (l.status !== 'MFA_ENROLLMENT_REQUIRED') return l.accessToken;
    // Editors must use two-factor sign-in.
    const sec = (await call('/auth/mfa/setup', { method: 'POST', token: l.accessToken })).json.secret;
    return (await call('/auth/mfa/enable', { method: 'POST', token: l.accessToken, body: { code: authenticator.generate(sec) } })).json.accessToken;
  };
  const editor = await mk('editor-x@example.com', 'EDITOR');
  await call('/settings/ai', { method: 'PUT', token: sa, body: { enabled: true, endpoint: 'http://127.0.0.1:11566', model: 'stand-in' } });
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const story = 'The municipal corporation approved the revised budget on Friday after a four-hour debate. The allocation for road repairs rises by twelve per cent.';
  let a = (await call('/articles', { method: 'POST', token: editor, body: { language: 'en', headline: 'Civic body passes revised budget', categoryId: cats.national } })).json;
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: editor, body: { expectedVersion: a.version, summary: 'The revised budget passed after a four-hour debate.', body: doc(story) } })).json;
  check('without verified sources the AI is not used', (await call(`/articles/${a.id}/expand`, { method: 'POST', token: editor, body: { targetWords: 150 } })).json?.code === 'NO_VERIFIED_SOURCES');
  const src = (await call(`/articles/${a.id}/sources`, { method: 'POST', token: editor, body: { title: 'Municipal commissioner’s press note', kind: 'PRESS_RELEASE', content: 'Press note from the Municipal Commissioner: The revised budget of 4,250 crore rupees was approved on Friday. Storm-water drains receive an additional 40 crore rupees. "Every ward will get a monsoon plan within a fortnight," the commissioner said. Work on 18 underpasses begins in January.' } })).json;
  check('a reporter/editor adds source material', Boolean(src.id) && !src.verifiedAt);
  check('unverified material is still not used', (await call(`/articles/${a.id}/expand`, { method: 'POST', token: editor, body: {} })).json?.code === 'NO_VERIFIED_SOURCES');
  check('the person who added it cannot verify it', (await call(`/articles/${a.id}/sources/${src.id}/verify`, { method: 'POST', token: editor, body: {} })).json?.code === 'SECOND_PERSON_REQUIRED');
  check('a second person verifies it', Boolean((await call(`/articles/${a.id}/sources/${src.id}/verify`, { method: 'POST', token: sa, body: { note: 'Checked against the corporation website' } })).json?.verifiedAt));
  const p = (await call(`/articles/${a.id}/expand`, { method: 'POST', token: editor, body: { targetWords: 150 } })).json;
  check('the model gets the story and only verified material, with the no-invention rules', prompts.length === 1 && prompts[0].includes('VERIFIED SOURCE 1') && /Do not add any name, number, date, place, quotation/.test(prompts[0]));
  check('supported sentences are proposed', p.paragraphs?.length === 2 && p.paragraphs.some((x) => x.includes('4,250 crore')) && p.paragraphs.some((x) => x.includes('18 underpasses')), JSON.stringify(p.paragraphs));
  const reasons = (p.removed ?? []).map((x) => x.reason).join(' | ');
  check('an invented name is removed', /name not in/.test(reasons), reasons);
  check('an invented number is removed', /number not in.*55/.test(reasons));
  check('an invented quotation is removed', /quotation not found/.test(reasons));
  // The same through an OpenAI-compatible local server (llama.cpp on the production server).
  await call('/settings/ai', { method: 'PUT', token: sa, body: { api: 'openai', model: 'llama3.2-3b' } });
  const p2 = (await call(`/articles/${a.id}/expand`, { method: 'POST', token: editor, body: { targetWords: 150 } })).json;
  check('OpenAI-compatible local server (llama.cpp): same proposal, same fact check', chatCalls.length === 1 && chatCalls[0].messages[0].content.includes('VERIFIED SOURCE 1') && JSON.stringify(p2.paragraphs) === JSON.stringify(p.paragraphs), JSON.stringify(p2).slice(0, 160));
  await call('/settings/ai', { method: 'PUT', token: sa, body: { api: 'ollama', model: 'stand-in' } });
  check('nothing is saved by a proposal', (await call(`/articles/${a.id}`, { token: editor })).json.version === a.version);
  const tampered = await call(`/articles/${a.id}/expand/apply`, { method: 'POST', token: editor, body: { paragraphs: [...p.paragraphs, 'The drains will get 99 crore rupees.'], expectedVersion: a.version } });
  check('adding unsupported text is refused (checked again on save)', tampered.json?.code === 'UNSUPPORTED_CONTENT');
  const applied = (await call(`/articles/${a.id}/expand/apply`, { method: 'POST', token: editor, body: { paragraphs: p.paragraphs, expectedVersion: a.version } })).json;
  check('adding the proposal saves a new version with the paragraphs', applied.version === a.version + 1 && applied.bodyText.includes('4,250 crore'), String(applied.version));
  check('…marked as AI-expanded, pending approval', applied.aiExpansion?.status === 'PENDING_APPROVAL' && applied.aiExpansion.paragraphs.length === 2);
  for (const action of ['submit', 'start_review', 'approve']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
  const blocked = await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action: 'publish' } });
  check('the story cannot be published while AI paragraphs await approval', blocked.status >= 400 && JSON.stringify(blocked.json).includes('AI'), JSON.stringify(blocked.json).slice(0, 200));
  check('the person who added them cannot approve them', (await call(`/articles/${a.id}/expand/approve`, { method: 'POST', token: editor })).json?.code === 'SECOND_PERSON_REQUIRED');
  check('a second editor approves the AI paragraphs', (await call(`/articles/${a.id}/expand/approve`, { method: 'POST', token: sa })).json?.aiExpansion?.status === 'APPROVED');
  const pub = await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action: 'publish' } });
  check('…then it can be published', pub.json?.status === 'PUBLISHED', JSON.stringify(pub.json).slice(0, 200));
  check('a published story is not expanded any more', (await call(`/articles/${a.id}/expand`, { method: 'POST', token: sa, body: {} })).json?.code === 'NOT_EXPANDABLE');
  await call('/settings/ai', { method: 'PUT', token: sa, body: { enabled: false } });

  ollama.close();
  await stopClamd();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
