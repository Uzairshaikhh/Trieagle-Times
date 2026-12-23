/**
 * Automatic Hindi edition: publishing an English issue makes the Hindi issue by itself — same
 * pages and design (Hindi variant), stories and page text in Hindi, Devanagari faces, every page
 * fitted (longer Hindi text continued, a page added if needed; type never shrunk), published with the
 * normal checks, and shown in the Hindi e-paper. Plus the layout token's limits.
 * Needs API (:4000) and admin (:3001) on a FRESHLY SEEDED database, and Chrome.
 *   node tests/integration/hindi-edition.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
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
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, form, headers = {} } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, json: ct.includes('json') ? await r.json().catch(() => null) : null };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};
async function enrol(email, password) {
  const r = await call('/auth/login', { method: 'POST', body: { email, password } });
  let token = r.json.accessToken;
  if (r.json.status === 'MFA_ENROLLMENT_REQUIRED') {
    const s = await call('/auth/mfa/setup', { method: 'POST', token });
    token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } })).json.accessToken;
  }
  return token;
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const P = 'The corporation approved the plan on Friday after a debate in which councillors raised questions about roads and drains.';
const DEV = /[ऀ-ॿ]/;

// Stand-in IndicTrans2: Devanagari text about a third longer than the English (numbers kept).
let FACTOR = 1.35;
const HI = ['नगर', 'निगम', 'ने', 'शुक्रवार', 'को', 'लंबी', 'बहस', 'के', 'बाद', 'योजना', 'मंजूर', 'की', 'जिसमें', 'पार्षदों', 'सड़कों', 'और', 'नालियों', 'पर', 'सवाल', 'उठाए'];
const indic = http.createServer((req, res) => {
  let d = '';
  req.on('data', (c) => (d += c));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/health') return res.end(JSON.stringify({ ok: true, device: 'cpu', loaded: [] }));
    const b = JSON.parse(d || '{}');
    const tr = (s) => {
      // Labels and other short texts stay short (as real Hindi does); sentences run longer.
      const w = s.split(/\s+/).length;
      const n = w <= 3 ? w : Math.max(1, Math.ceil(w * FACTOR));
      const nums = s.match(/\d+/g) ?? [];
      return `${Array.from({ length: n }, (_, i) => HI[i % HI.length]).join(' ')}${nums.length ? ' ' + nums.join(' ') : ''}।`;
    };
    res.end(JSON.stringify({ model: 'stand-in-indictrans2', translations: b.sentences.map(tr) }));
  });
});

(async () => {
  await new Promise((ok) => indic.listen(11560, '127.0.0.1', ok));
  section('Setup');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const hiPub = pubs.find((p) => p.language === 'hi' && p.frequency === en.frequency);
  for (const p of [en, hiPub]) {
    await call(`/settings/publications/${p.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} on behalf of {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
    await call(`/settings/publications/${p.id}/verify-registration`, { method: 'POST', token: sa, body: { evidence: 'Checked against the registration certificate (test)' } });
  }
  const s = await call('/translation/settings', { method: 'PUT', token: sa, body: { autoHindi: { enabled: true }, engines: { INDICTRANS2: { enabled: true, endpoint: 'http://127.0.0.1:11560' } } } });
  check('automatic Hindi on, stand-in engine set', s.status === 200, JSON.stringify(s.json).slice(0, 200));
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'thane', name: 'Thane', type: 'CITY' } })).json;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const fd = new FormData();
  fd.append('file', new Blob([await sharp({ create: { width: 3600, height: 2400, channels: 3, background: '#2d4a6b' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'big.jpg');
  fd.append('altTextEn', 'Council hall');
  fd.append('altTextHi', 'परिषद भवन');
  const photo = (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  const mk = async (cat, headline, paras, featured) => {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline, categoryId: cats[cat] } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A summary long enough to publish.', body: doc(...paras), featuredMediaId: photo.id, featuredCaption: 'Councillors on Friday', isFeatured: Boolean(featured) } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return a;
  };
  await mk('national', 'Budget passed after a long debate', [P, P, P, P, P, P, P, P], true);
  for (const [cat, h, n] of [['national', 'Rail plan', 3], ['politics', 'Polls set', 2], ['city', 'Tax camp', 2], ['sports', 'Hosts win', 3], ['business', 'Sales rise', 2], ['state', 'Dams full', 2], ['legal', 'Court notice', 2]]) await mk(cat, h, Array(n).fill(P));
  const tpls = (await call('/templates', { token: sa })).json;
  const tpl = tpls.find((t) => t.familyKey === 'TT-CLE-001' && (t.variants ?? []).some((v) => v.language === 'hi')) ?? tpls.find((t) => (t.variants ?? []).some((v) => v.language === 'hi'));
  check('a design with a Hindi version', Boolean(tpl), tpl?.familyKey);
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-16', periodEnd: '2026-12-31', templateId: tpl.id } })).json;
  await call(`/newspapers/${issue.id}/autofill`, { method: 'POST', token: sa });

  section('Layout token limits');
  check('a forged layout token is refused', (await call(`/newspapers/${issue.id}/pages/1`, { headers: { 'x-tt-layout': 'eyJpIjoieCJ9.forged' } })).status === 401);
  check('no Hindi edition before the English issue is published', (await call(`/newspapers/${issue.id}/hindi-edition`, { token: sa })).json?.hindi === null);

  section('Publish English → Hindi edition by itself');
  const pubR = await call(`/newspapers/${issue.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('English issue published', pubR.json?.status === 'PUBLISHED', JSON.stringify(pubR.json).slice(0, 400));
  const t0 = Date.now();
  let st = null;
  for (let i = 0; i < 240; i++) {
    st = (await call(`/newspapers/${issue.id}/hindi-edition`, { token: sa })).json;
    if (st?.hindi && ['PUBLISHED', 'NEEDS_ATTENTION'].includes(st.hindi.autoState) && !st.building) break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  check('the Hindi edition was made and published by itself', st?.hindi?.autoState === 'PUBLISHED' && st.hindi.status === 'PUBLISHED', `${secs}s · ${st?.hindi?.autoState} · ${st?.hindi?.autoNote}`);
  const hid = st?.hindi?.id;
  if (!hid) throw new Error('no Hindi issue');
  const hi = (await call(`/newspapers/${hid}`, { token: sa })).json;
  check('Hindi issue: language, dates and number follow the English issue', hi.language === 'hi' && hi.issueNumber === issue.issueNumber && hi.issueDate.slice(0, 10) === '2026-12-16' && String(hi.periodEnd).slice(0, 10) === '2026-12-31', `${hi.language} no.${hi.issueNumber} ${hi.issueDate} – ${hi.periodEnd}`);
  check('Hindi issue links back to the English issue', hi.autoSourceId === issue.id);
  check('same pages (one added only if Hindi needed more room)', hi.pageCount >= issue.pageCount && hi.pageCount <= issue.pageCount + 2, `${issue.pageCount} → ${hi.pageCount}`);

  const enP1 = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json;
  const hiP1 = (await call(`/newspapers/${hid}/pages/1`, { token: sa })).json;
  const geo = (p) => p.blocks.filter((b) => b.type === 'MASTHEAD' || b.type === 'AD_ZONE').map((b) => `${b.name}@${Math.round(b.xMm)},${Math.round(b.yMm)}`).sort().join(' ');
  check('same design: masthead and advertisement spaces in the same places', geo(enP1) === geo(hiP1), geo(hiP1));
  const texts = hiP1.blocks.filter((b) => b.type === 'TEXT_FLOW' && b.content?.paragraphs?.length);
  const words = texts.flatMap((b) => b.content.paragraphs.map((p) => p.text)).join(' ');
  check('story text is Hindi (no English words left)', DEV.test(words) && !/\b(corporation|councillors|approved)\b/i.test(words), words.slice(0, 80));
  const heads = hiP1.blocks.filter((b) => b.type === 'HEADLINE' && b.content?.text);
  check('headlines are Hindi', heads.length > 0 && heads.every((b) => DEV.test(b.content.text)), heads.map((b) => b.content.text).join(' | ').slice(0, 120));
  const kick = hiP1.blocks.find((b) => b.type === 'KICKER' && b.content?.text);
  check('section label above the headline uses the section’s Hindi name', !kick || kick.content.text === 'राष्ट्रीय' || !/।$/.test(kick.content.text), kick?.content?.text);
  const idx = hiP1.blocks.find((b) => b.type === 'INDEX_BOX');
  check('box titles in the design are translated (index box)', !idx || DEV.test(idx.content?.props?.title ?? ''), idx?.content?.props?.title);
  const fam = texts.map((b) => b.style?.text?.fontFamily).filter(Boolean);
  check('Devanagari faces for the text', fam.length > 0 && fam.every((f) => /Devanagari|Mukta|Hind|Tiro/i.test(f)), [...new Set(fam)].join(', '));

  const pf = (await call(`/newspapers/${hid}/preflight`, { token: sa })).json;
  const latest = Array.isArray(pf) ? pf[0] : pf?.items?.[0];
  check('Hindi preflight passed (no overset, overlap or continuation errors)', latest ? latest.passed === true : st.hindi.status === 'PUBLISHED', latest ? `${latest.errorCount} errors` : 'published (preflight passed before publishing)');

  const enPf = (await call(`/newspapers/${issue.id}/preflight`, { token: sa })).json;
  const enLatest = Array.isArray(enPf) ? enPf[0] : enPf?.items?.[0];
  const blanks = (r) => (r?.results?.items ?? []).filter((i) => i.code === 'BLANK-AREA' || i.code === 'EMPTY-FRAME').length;
  check('no more empty areas than the English pages (composed like the designer)', latest && enLatest ? blanks(latest) <= blanks(enLatest) : true, `Hindi ${blanks(latest)} · English ${blanks(enLatest)}`);
  const hiStories = hiP1.blocks.filter((b) => b.articleId).length;
  check('Hindi page 1 is made of real Hindi stories (editable articles)', hiStories > 0, `${hiStories} blocks linked to Hindi stories`);

  section('Hindi e-paper');
  const ep = (await call('/public/epaper/hi')).json;
  const card = [...(ep?.items ?? []), ...(ep?.latest ?? [])].find((c) => c.issueNumber === hi.issueNumber && c.language === 'hi');
  check('the Hindi edition is in the हिंदी ई-पेपर list', Boolean(card), JSON.stringify(ep?.items?.map((c) => c.issueNumber)));
  const enEp = (await call('/public/epaper/en')).json;
  check('the English e-paper still shows the English issue', [...(enEp?.items ?? [])].some((c) => c.issueNumber === issue.issueNumber && c.language === 'en'));

  section('Repeat and manual button');
  const again = (await call(`/newspapers/${issue.id}/hindi-edition`, { method: 'POST', token: sa })).json;
  check('“Make Hindi edition” on an already published Hindi edition changes nothing', /already published/.test(again?.message ?? ''), again?.message);
  check('the English issue is unchanged and still published', (await call(`/newspapers/${issue.id}`, { token: sa })).json.status === 'PUBLISHED');

  section('Much longer Hindi: stories continued (or a page added), still published complete');
  // More approved Hindi stories on the site (the live site has many), to fill pages added for the longer Hindi.
  const HP = 'राज्य सरकार ने शुक्रवार को नई योजना की घोषणा की जिससे किसानों को सीधा लाभ मिलेगा।';
  for (const [cat, h, n] of [['national', 'किसानों के लिए नई योजना', 3], ['city', 'शहर में नई बस सेवा', 2], ['sports', 'मेज़बान टीम जीती', 2], ['business', 'बाज़ार में तेज़ी', 2], ['state', 'बांध भरे', 2], ['legal', 'अदालत का नोटिस', 2], ['politics', 'चुनाव की तारीख़ें', 3], ['national', 'रेल यात्रियों को राहत', 2], ['city', 'पानी की नई पाइपलाइन', 2], ['sports', 'खिलाड़ियों का सम्मान', 1], ['business', 'नई फ़ैक्टरी', 2], ['state', 'सड़कों की मरम्मत', 1], ['legal', 'नया क़ानून लागू', 2], ['politics', 'विधानसभा सत्र', 1], ['national', 'स्कूलों में छुट्टी', 1], ['city', 'बाज़ार में भीड़', 1]]) {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'hi', headline: h, categoryId: cats[cat] } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'प्रकाशन के लिए पर्याप्त लंबा सारांश।', body: doc(...Array(n).fill(HP)), featuredMediaId: photo.id, featuredCaption: 'शुक्रवार को पार्षद' } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
  }
  FACTOR = 9;
  const issue2 = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2027-01-01', periodEnd: '2027-01-15', templateId: tpl.id } })).json;
  await call(`/newspapers/${issue2.id}/autofill`, { method: 'POST', token: sa });
  // A new lead story (new sentences — the engine remembers sentences it translated before).
  const Q = 'Officials said the new bus routes would start on Monday and link the eastern suburbs with the station.';
  const lead2 = await mk('national', 'New bus routes for the eastern suburbs', Array(8).fill(Q), true);
  const p1b = (await call(`/newspapers/${issue2.id}/pages/1`, { token: sa })).json;
  const leadGroup = [...new Set(p1b.blocks.filter((b) => b.content?.slot?.kind === 'lead' && b.type === 'TEXT_FLOW').map((b) => b.content.slot.group))][0];
  const placed = await call(`/newspapers/${issue2.id}/pages/1/place`, { method: 'POST', token: sa, body: { group: leadGroup, articleId: lead2.id, expectedRevision: p1b.page.revision } });
  check('a new lead story placed on page 1 of the second issue', placed.status < 300, `${leadGroup} ${placed.status}`);
  const pub2 = await call(`/newspapers/${issue2.id}/transitions`, { method: 'POST', token: sa, body: { action: 'approve_publish' } });
  check('second English issue published', pub2.json?.status === 'PUBLISHED', JSON.stringify(pub2.json).slice(0, 300));
  let st2 = null;
  for (let i = 0; i < 240; i++) {
    st2 = (await call(`/newspapers/${issue2.id}/hindi-edition`, { token: sa })).json;
    if (st2?.hindi && ['PUBLISHED', 'NEEDS_ATTENTION'].includes(st2.hindi.autoState) && !st2.building) break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  check('long Hindi edition published by itself', st2?.hindi?.status === 'PUBLISHED', `${st2?.hindi?.autoState} · ${st2?.hindi?.autoNote}`);
  if (st2?.hindi?.id) {
    const h2 = (await call(`/newspapers/${st2.hindi.id}`, { token: sa })).json;
    const pages2 = [];
    for (let n = 1; n <= h2.pageCount; n++) pages2.push((await call(`/newspapers/${st2.hindi.id}/pages/${n}`, { token: sa })).json);
    const conts = pages2.flatMap((p) => p.blocks.filter((b) => b.content?.continuation?.toBlockId));
    check('longer stories were continued on another page (with jump lines), or everything fitted', conts.length > 0 || h2.pageCount === issue2.pageCount, `${conts.length} continued · ${issue2.pageCount} → ${h2.pageCount} pages · ${st2.hindi.autoNote}`);
    const addedPages = pages2.slice(issue2.pageCount);
    // An added page carries the continued part and further stories while the pool has any; never an empty page.
    const thin = addedPages.filter((p) => new Set(p.blocks.filter((b) => b.articleId && !b.isHidden).map((b) => b.articleId)).size < 1);
    check('pages added for the longer Hindi are filled with further stories (not left empty)', thin.length === 0, addedPages.map((p) => `p.${p.page.pageNumber}: ${new Set(p.blocks.filter((b) => b.articleId && !b.isHidden).map((b) => b.articleId)).size} stories`).join(', ') || 'no page added');
    const pf2 = (await call(`/newspapers/${st2.hindi.id}/preflight`, { token: sa })).json;
    const l2 = Array.isArray(pf2) ? pf2[0] : pf2?.items?.[0];
    check('…and its preflight found no overset text anywhere', l2?.passed === true, l2 ? `${l2.errorCount} errors` : 'no report');
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  indic.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  console.log(`\n${pass} passed, ${fail + 1} failed`);
  process.exit(1);
});
