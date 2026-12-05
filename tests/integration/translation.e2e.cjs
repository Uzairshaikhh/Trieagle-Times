/**
 * Website translation (free, self-hosted engines): language catalogue, engines restricted to local
 * servers and licence-checked models, pairs that must be tested AND verified, glossary and number
 * checks, human review with a second approver for sensitive stories, publication, outdated
 * detection, history, English↔Hindi article drafts, subtitles (SRT/VTT, translation, WebVTT),
 * translated website pages (RTL-ready), and the e-paper staying English/Hindi only.
 * Engines are STAND-IN servers started by this test on 127.0.0.1 (real model quality is not tested here).
 * Needs API (:4000), web (:3000) and the media worker on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const W = 'http://localhost:3000';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, json: ct.includes('json') ? await r.json().catch(() => null) : null, text: ct.includes('json') ? null : await r.text() };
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
  if (!(await call('/auth/me', { token })).json.mfaEnabled) {
    const s = await call('/auth/mfa/setup', { method: 'POST', token });
    if (s.json?.secret) token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } })).json.accessToken;
  }
  return token;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 60000) {
  const t0 = Date.now();
  let v;
  while (Date.now() - t0 < ms) {
    v = await fn();
    if (v) return v;
    await wait(800);
  }
  return v;
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const LONG = 'The Ministry of Railways said on Monday that 40 additional trains would run on the busiest routes between October and November, and bookings would open next week on the official app and at station counters across the state.';

// ── Stand-in engines ──
const seen = [];
const indic = http.createServer((req, res) => {
  let d = '';
  req.on('data', (c) => (d += c));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/health') return res.end(JSON.stringify({ ok: true, device: 'cpu', loaded: [] }));
    const b = JSON.parse(d || '{}');
    seen.push(b);
    // Keeps every number, except when the text contains the marker CHANGEME (to test the number check).
    res.end(JSON.stringify({ model: 'stand-in-indictrans2', translations: b.sentences.map((s) => `[${b.tgt_lang}] ${s.includes('CHANGEME') ? s.replace(/40/g, '45') : s.replace(/Ministry of Railways/g, 'रेल विभाग')}`) }));
  });
});
const libre = http.createServer((req, res) => {
  let d = '';
  req.on('data', (c) => (d += c));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/languages') return res.end(JSON.stringify([{ code: 'en', name: 'English' }, { code: 'fr', name: 'French' }]));
    const b = JSON.parse(d || '{}');
    res.end(JSON.stringify({ translatedText: b.q.map((s) => `[fr] ${s}`) }));
  });
});

(async () => {
  await new Promise((r) => indic.listen(11560, '127.0.0.1', r));
  await new Promise((r) => libre.listen(11561, '127.0.0.1', r));
  section('Setup');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const eicU = (await call('/users', { method: 'POST', token: sa, body: { email: 'tr-eic@example.com', displayName: 'Esha Chief', roleIds: [roles.find((r) => r.key === 'EDITOR_IN_CHIEF').id] } })).json;
  const eic = await enrol('tr-eic@example.com', eicU.temporaryPassword, 'Translation-Chief-2026');
  const edU = (await call('/users', { method: 'POST', token: sa, body: { email: 'tr-editor@example.com', displayName: 'Eli Editor', roleIds: [roles.find((r) => r.key === 'EDITOR').id] } })).json;
  const editor = await enrol('tr-editor@example.com', edU.temporaryPassword, 'Translation-Editor-2026');
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c]));
  const story = async (headline, cat, ...paras) => {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline, categoryId: cats[cat].id } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'Officials gave details on Monday.', body: doc(...paras) } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return (await call(`/articles/${a.id}`, { token: sa })).json;
  };
  const rail = await story('Railways to add 40 festive trains', 'national', LONG, 'Passenger groups welcomed the move.');
  const court = await story('High Court seeks report on road repairs', 'legal', 'The High Court on Tuesday asked the corporation to file a report within 14 days.', 'CHANGEME The bench listed 40 roads.');

  section('Languages, engines and pairs (Super Admin)');
  const langs = (await call('/translation/languages', { token: sa })).json;
  check('catalogue: English + 22 Indian languages + international, only English/Hindi on', langs.length >= 31 && langs.filter((l) => l.websiteEnabled).map((l) => l.code).sort().join() === 'en,hi');
  check('Urdu is right-to-left; Marathi has an IndicTrans2 code', langs.find((l) => l.code === 'ur').direction === 'rtl' && langs.find((l) => l.code === 'mr').indicCode === 'mar_Deva');
  check('editors cannot change translation settings', (await call('/translation/settings', { method: 'PUT', token: editor, body: { engines: { INDICTRANS2: { enabled: true } } } })).status === 403);
  check('paid/external translation endpoints are refused', (await call('/translation/settings', { method: 'PUT', token: sa, body: { engines: { INDICTRANS2: { endpoint: 'https://translation.googleapis.com' } } } })).json?.code === 'NOT_LOCAL');
  check('non-commercial model licences are refused (Qwen2.5 3B)', (await call('/translation/settings', { method: 'PUT', token: sa, body: { engines: { OLLAMA: { model: 'qwen2.5:3b' } } } })).json?.code === 'MODEL_LICENCE');
  // The review-first workflow is tested first (automatic mode off); automatic mode at the end.
  await call('/translation/settings', { method: 'PUT', token: sa, body: { auto: { enabled: false }, autoHindi: { enabled: false }, engines: { INDICTRANS2: { enabled: true, endpoint: 'http://127.0.0.1:11560' }, LIBRETRANSLATE: { enabled: true, endpoint: 'http://127.0.0.1:11561' } } } });
  const eng = (await call('/translation/engines', { token: sa })).json;
  check('engine status: IndicTrans2 connected (MIT), LibreTranslate licence NOT recorded', eng.INDICTRANS2.reachable && /MIT/.test(eng.INDICTRANS2.licence) && /NOT RECORDED/.test(eng.LIBRETRANSLATE.licence));
  check('Marathi cannot go on the website before a verified pair', (await call('/translation/languages/mr', { method: 'PATCH', token: sa, body: { websiteEnabled: true } })).json?.code === 'NO_VERIFIED_PAIR');
  check('IndicTrans2 cannot be used for French (never falsely advertised)', (await call('/translation/pairs', { method: 'POST', token: sa, body: { source: 'en', target: 'fr', engine: 'INDICTRANS2' } })).json?.code === 'PAIR_UNSUPPORTED');
  const mr = (await call('/translation/pairs', { method: 'POST', token: sa, body: { source: 'en', target: 'mr', engine: 'INDICTRANS2' } })).json;
  check('a pair cannot be verified before a test', (await call(`/translation/pairs/${mr.id}/verify`, { method: 'POST', token: sa, body: { confirmed: true } })).json?.code === 'NOT_TESTED');
  const tested = (await call(`/translation/pairs/${mr.id}/test`, { method: 'POST', token: sa, body: {} })).json;
  check('test translation through the engine', tested.lastTestOk === true && tested.sampleOutput.startsWith('[mar_Deva]') && seen.at(-1)?.src_lang === 'eng_Latn');
  const ver = (await call(`/translation/pairs/${mr.id}/verify`, { method: 'POST', token: sa, body: { confirmed: true, notes: 'Checked by a Marathi reader (test)' } })).json;
  check('verified by a person → switched on', ver.verified && ver.enabled);
  check('Marathi switched on for the website', (await call('/translation/languages/mr', { method: 'PATCH', token: sa, body: { websiteEnabled: true } })).json.websiteEnabled === true);
  check('English and Hindi cannot be switched off', (await call('/translation/languages/hi', { method: 'PATCH', token: sa, body: { websiteEnabled: false } })).json?.code === 'NATIVE_LANGUAGE');
  const fr = (await call('/translation/pairs', { method: 'POST', token: sa, body: { source: 'en', target: 'fr', engine: 'LIBRETRANSLATE' } })).json;
  const frTest = (await call(`/translation/pairs/${fr.id}/test`, { method: 'POST', token: sa, body: {} })).json;
  check('LibreTranslate refused until its model licence is recorded', frTest.lastTestOk === false && /licence/i.test(frTest.testError ?? ''), frTest.testError);
  check('a non-commercial licence cannot be recorded', (await call('/translation/libretranslate-licence', { method: 'POST', token: sa, body: { name: 'CC-BY-NC-4.0', note: 'test package' } })).json?.code === 'MODEL_LICENCE');
  await call('/translation/libretranslate-licence', { method: 'POST', token: sa, body: { name: 'CC0-1.0', note: 'translate-en_fr package README checked (test)' } });
  check('after recording the licence the pair works', (await call(`/translation/pairs/${fr.id}/test`, { method: 'POST', token: sa, body: {} })).json.sampleOutput?.startsWith('[fr]'));
  const enhi = (await call('/translation/pairs', { method: 'POST', token: sa, body: { source: 'en', target: 'hi', engine: 'INDICTRANS2' } })).json;
  await call(`/translation/pairs/${enhi.id}/test`, { method: 'POST', token: sa, body: {} });
  await call(`/translation/pairs/${enhi.id}/verify`, { method: 'POST', token: sa, body: { confirmed: true } });

  section('Glossary and translation jobs');
  check('glossary term added', (await call('/translation/glossary', { method: 'POST', token: editor, body: { term: 'Ministry of Railways', translations: { mr: 'रेल्वे मंत्रालय' } } })).status === 201);
  const req = (await call('/translations/request', { method: 'POST', token: editor, body: { subjectType: 'ARTICLE', ids: [rail.id, court.id], targets: ['mr', 'gu'] } })).json;
  check('request queues enabled pairs only (Gujarati has no pair → skipped)', req.queued === 2 && req.skipped.some((s) => /en → gu/.test(s.reason)), JSON.stringify(req));
  const list = async () => (await call('/translations?target=mr', { token: editor })).json.items;
  const done = await until(async () => { const l = await list(); return l.length === 2 && l.every((x) => x.status === 'NEEDS_REVIEW') ? l : null; });
  check('the media worker translated both into Marathi (needs review)', Boolean(done), JSON.stringify((await list()).map((x) => [x.status, x.error])));
  const tRail = done.find((x) => x.subjectId === rail.id);
  const tCourt = done.find((x) => x.subjectId === court.id);
  let d = (await call(`/translations/${tRail.id}`, { token: editor })).json;
  check('side by side: original and translation, paragraph by paragraph', d.source.headline === rail.headline && d.fields.headline.startsWith('[mar_Deva]') && d.fields.body.length === 2);
  check('glossary: reviewer warned when the agreed term is not used', d.warnings.some((w) => /रेल्वे मंत्रालय/.test(w)), JSON.stringify(d.warnings));
  const dc = (await call(`/translations/${tCourt.id}`, { token: editor })).json;
  check('numbers: a changed figure is flagged', dc.warnings.some((w) => /Numbers differ/.test(w) && /40/.test(w)), JSON.stringify(dc.warnings));
  check('legal story marked sensitive', dc.sensitive === true && d.sensitive === false);

  section('Review, approval, publication');
  const edited = (await call(`/translations/${tRail.id}`, { method: 'PATCH', token: editor, body: { fields: { headline: 'रेल्वे ४० उत्सव गाड्या सुरू करणार', body: d.fields.body.map((p) => ({ ...p, text: p.text.replace('रेल विभाग', 'रेल्वे मंत्रालय') })) } } })).json;
  check('human edit saved as a new version', edited.version === 2 && edited.versions[0].origin === 'HUMAN' && edited.fields.headline.startsWith('रेल्वे'));
  check('editors (no approve permission) cannot approve', (await call(`/translations/${tRail.id}/approve`, { method: 'POST', token: editor })).status === 403);
  check('approved by the Editor-in-Chief', (await call(`/translations/${tRail.id}/approve`, { method: 'POST', token: eic })).json.status === 'APPROVED');
  check('publish', (await call(`/translations/${tRail.id}/publish`, { method: 'POST', token: eic })).json.status === 'PUBLISHED');
  check('sensitive story: approval needs a review first', (await call(`/translations/${tCourt.id}/approve`, { method: 'POST', token: eic })).json?.code === 'REVIEW_REQUIRED');
  await call(`/translations/${tCourt.id}/reviewed`, { method: 'POST', token: eic });
  check('sensitive story: the reviewer cannot also approve (second person)', (await call(`/translations/${tCourt.id}/approve`, { method: 'POST', token: eic })).json?.code === 'SECOND_PERSON_REQUIRED');
  check('…a second person approves', (await call(`/translations/${tCourt.id}/approve`, { method: 'POST', token: sa })).json.status === 'APPROVED');

  section('Website in Marathi');
  check('site languages: English, Hindi, Marathi', (await call('/public/site-languages')).json.map((l) => l.code).join() === 'en,hi,mr');
  const pubA = (await call(`/public/t/mr/article/${encodeURIComponent(rail.slug)}`)).json;
  check('public: the published Marathi story, with a link to the original', pubA.headline.startsWith('रेल्वे') && pubA.originalPath === `/en/national/${rail.slug}` && pubA.outdated === false);
  const courtRes = await call(`/public/t/mr/article/${encodeURIComponent(court.slug)}`);
  check('an unpublished translation is never shown (original shown as pending, or 404 if the original is not public)', courtRes.status === 404 || (courtRes.json?.pending === true && !courtRes.json.headline.startsWith('[mar_Deva]')), `${courtRes.status} ${JSON.stringify(courtRes.json).slice(0, 160)}`);
  const page = await fetch(`${W}/mr/national/${encodeURIComponent(rail.slug)}`).then((r) => r.text());
  check('Marathi story address serves the full website (same header, menus and story layout as English)', page.includes('data-testid="language-menu"') && page.includes('aria-label="Sections"') && page.includes(rail.headline));
  const home = await fetch(`${W}/mr`).then((r) => r.text());
  check('Marathi homepage is the full website design', home.includes('aria-label="Sections"') && home.includes('data-testid="theme-toggle"'));
  const ep = await fetch(`${W}/mr/epaper`, { redirect: 'manual' });
  check('e-paper in Marathi does not exist: sent to the English e-paper', [307, 308].includes(ep.status) && /\/en\/epaper$/.test(ep.headers.get('location') ?? ''));
  const epHtml = await fetch(`${W}/en/epaper`).then((r) => r.text());
  const tabs = epHtml.slice(epHtml.indexOf('data-testid="epaper-languages"'), epHtml.indexOf('</nav>', epHtml.indexOf('data-testid="epaper-languages"')));
  check('e-paper language selector: English and Hindi only, even with Marathi on', tabs.includes('English E-Paper') && tabs.includes('हिंदी ई-पेपर') && !tabs.includes('मराठी') && (tabs.match(/href=/g) ?? []).length === 2);
  const hdr = await fetch(`${W}/en`).then((r) => r.text());
  check('the language drop-down links the Marathi website once it is switched on', hdr.includes('data-testid="language-menu"') && hdr.includes('href="/mr"') && !hdr.includes('data-soon="mr"'));
  check('languages not yet switched on are listed as coming soon, not linked', hdr.includes('data-soon="ta"') && !hdr.includes('href="/ta"'));

  section('Outdated, history, re-translation');
  const cur = (await call(`/articles/${rail.id}`, { token: sa })).json;
  await call(`/articles/${rail.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: cur.version, body: doc(LONG, 'Passenger groups welcomed the move and asked for more coaches.') } });
  check('editing the original marks the translation outdated', (await call(`/translations/${tRail.id}`, { token: editor })).json.displayStatus === 'OUTDATED');
  const again = (await call('/translations/request', { method: 'POST', token: editor, body: { subjectType: 'ARTICLE', ids: [rail.id], targets: ['mr'] } })).json;
  check('outdated stories can be re-translated', again.queued === 1);
  await until(async () => (await call(`/translations/${tRail.id}`, { token: editor })).json.status === 'NEEDS_REVIEW');
  const re = (await call(`/translations/${tRail.id}`, { token: editor })).json;
  check('new machine draft waits for review; the reviewed version stays live', re.status === 'NEEDS_REVIEW' && re.version === 3 && (await call(`/public/t/mr/article/${encodeURIComponent(rail.slug)}`)).json.headline.startsWith('रेल्वे'));
  check('history keeps every version (machine, human, machine)', re.versions.map((v) => v.origin).join() === 'MACHINE,HUMAN,MACHINE' && (await call(`/translations/${tRail.id}/versions/2`, { token: editor })).json.fields.headline.startsWith('रेल्वे'));

  section('English → Hindi becomes a newsroom article draft');
  await call('/translations/request', { method: 'POST', token: editor, body: { subjectType: 'ARTICLE', ids: [court.id], targets: ['hi'] } });
  const tHi = await until(async () => (await call('/translations?target=hi', { token: editor })).json.items.find((x) => x.status === 'NEEDS_REVIEW'));
  await call(`/translations/${tHi.id}/reviewed`, { method: 'POST', token: eic });
  await call(`/translations/${tHi.id}/approve`, { method: 'POST', token: sa });
  check('Hindi cannot be "published" as a translation (it must be an article)', (await call(`/translations/${tHi.id}/publish`, { method: 'POST', token: sa })).json?.code === 'USE_ARTICLE');
  const art = (await call(`/translations/${tHi.id}/create-article`, { method: 'POST', token: sa })).json;
  const hiArt = (await call(`/articles/${art.articleId}`, { token: sa })).json;
  check('a linked Hindi DRAFT article is created for the normal editorial workflow', hiArt.language === 'hi' && hiArt.status === 'DRAFT' && hiArt.storyGroup?.articles?.some((x) => x.id === court.id) && /Machine-assisted translation/.test(hiArt.editorialNotes ?? ''));

  section('Subtitles');
  const v = (await call('/videos', { method: 'POST', token: sa, body: { language: 'en', title: 'Festive trains explained', url: 'https://youtu.be/dQw4w9WgXcQ' } })).json;
  await call(`/videos/${v.id}/transitions`, { method: 'POST', token: sa, body: { action: 'publish' } });
  check('a file that is not SRT/VTT is refused', (await call(`/videos/${v.id}/subtitles`, { method: 'POST', token: sa, body: { language: 'en', text: 'this is not a subtitle file at all' } })).json?.code === 'BAD_SUBTITLES');
  const srt = '1\n00:00:01,000 --> 00:00:03,000\nForty new trains will run.\n\n2\n00:00:03,500 --> 00:00:06,000\nBookings open next week.\n';
  const enTrack = (await call(`/videos/${v.id}/subtitles`, { method: 'POST', token: sa, body: { language: 'en', text: srt } })).json;
  check('SRT uploaded (2 lines, needs review)', enTrack.cues?.length === 2 && enTrack.status === 'NEEDS_REVIEW');
  check('approved', (await call(`/videos/${v.id}/subtitles/${enTrack.id}/approve`, { method: 'POST', token: sa })).json.status === 'APPROVED');
  const vtt = await fetch(`${B}/public/subtitles/${enTrack.id}.vtt`);
  const vttText = await vtt.text();
  check('served to players as WebVTT', vtt.status === 200 && (vtt.headers.get('content-type') ?? '').startsWith('text/vtt') && vttText.startsWith('WEBVTT') && vttText.includes('00:00:01.000 --> 00:00:03.000'));
  await call(`/videos/${v.id}/subtitles/${enTrack.id}/translate`, { method: 'POST', token: sa, body: { targets: ['mr'] } });
  const mrTrack = await until(async () => (await call(`/videos/${v.id}/subtitles`, { token: sa })).json.find((x) => x.language === 'mr' && x.status === 'NEEDS_REVIEW'));
  check('subtitles translated into Marathi, same timings', mrTrack && mrTrack.cues.length === 2 && mrTrack.cues[0].start === 1 && mrTrack.cues[0].text.startsWith('[mar_Deva]'));
  const unapproved = await fetch(`${B}/public/subtitles/${mrTrack.id}.vtt`);
  check('unapproved subtitles are not served', unapproved.status === 404);

  section('Website interface words');
  await call('/translations/request', { method: 'POST', token: editor, body: { subjectType: 'UI', targets: ['mr'] } });
  const tUi = await until(async () => (await call('/translations?target=mr&type=UI', { token: editor })).json.items.find((x) => x.status === 'NEEDS_REVIEW'));
  await call(`/translations/${tUi.id}/approve`, { method: 'POST', token: eic });
  await call(`/translations/${tUi.id}/publish`, { method: 'POST', token: eic });
  const ui = (await call('/public/t/mr/ui')).json;
  check('interface words translated after review', ui.translated === true && ui.strings.home.startsWith('[mar_Deva]'));
  check('unpublish removes the translation from the website (the original is shown again)', (await call(`/translations/${tRail.id}/unpublish`, { method: 'POST', token: eic })).status === 200 && (await call(`/public/t/mr/article/${encodeURIComponent(rail.slug)}`)).json?.pending === true);
  check('editors cannot add translation pairs', (await call('/translation/pairs', { method: 'POST', token: editor, body: { source: 'en', target: 'ta', engine: 'INDICTRANS2' } })).status === 403);

  section('Automatic mode (publisher’s choice): switch on → everything translated and published, labelled unreviewed');
  check('editors cannot switch languages on', (await call('/translation/languages/gu/switch-on', { method: 'POST', token: editor })).status === 403);
  check('switch-on needs automatic mode', (await call('/translation/languages/gu/switch-on', { method: 'POST', token: sa })).json?.code === 'AUTO_OFF');
  await call('/translation/settings', { method: 'PUT', token: sa, body: { auto: { enabled: true } } });
  const sw = await call('/translation/languages/gu/switch-on', { method: 'POST', token: sa });
  check('one click switches Gujarati on (engine tested automatically)', sw.status === 200 && sw.json.language.websiteEnabled === true && sw.json.pairs[0].ok === true, JSON.stringify(sw.json).slice(0, 200));
  check('Gujarati appears in the website language list', (await call('/public/site-languages')).json.some((l) => l.code === 'gu'));
  const hdr2 = await fetch(`${W}/en`).then((r) => r.text());
  check('the drop-down now links Gujarati (no longer “coming soon”)', hdr2.includes('href="/gu"') && !hdr2.includes('data-soon="gu"'));

  section('Whole-page translation: the full English website with every text translated');
  const st1 = await call('/public/t/gu/strings', { method: 'POST', body: { texts: ['Home', 'Latest News', 'Read more', '२०२६', '  Home  '] } });
  check('page texts are queued for translation (none ready yet)', st1.status === 200 && st1.json.items.every((x) => x === null) && st1.json.pending >= 2, JSON.stringify(st1.json));
  const st2 = await until(async () => {
    const r = await call('/public/t/gu/strings', { method: 'POST', body: { texts: ['Home', 'Latest News', 'Read more', '२०२६', '  Home  '] } });
    return r.json?.items?.[0] && r.json.items[1] ? r.json : null;
  }, 120000);
  check('the engine translates them (each text once, reused)', st2 && st2.items[0].startsWith('[guj_Gujr]') && st2.items[4] === st2.items[0] && st2.items[3] === null);
  check('switched-off languages are refused', (await call('/public/t/ta/strings', { method: 'POST', body: { texts: ['Home'] } })).status === 404);
  check('at most 200 texts per request', (await call('/public/t/gu/strings', { method: 'POST', body: { texts: Array.from({ length: 201 }, (_, i) => `Text ${i}`) } })).status === 400);
  check('the public cannot read the translation queue', (await call('/translations?target=gu')).status === 401);

  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const bp = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errs = [];
  bp.on('pageerror', (e) => errs.push(e.message));
  await bp.goto(`${W}/gu`);
  await bp.waitForLoadState('networkidle');
  const navText = async () => (await bp.locator('nav[aria-label="Sections"]').textContent().catch(() => '')) ?? '';
  const translatedNav = await until(async () => ((await navText()).includes('[guj_Gujr]') ? await navText() : null), 180000);
  check('in the browser: the same header and section menu, translated into Gujarati', Boolean(translatedNav) && (await bp.locator('header img.tt-logo').count()) > 0, (translatedNav ?? '').slice(0, 120));
  check('the page is marked as Gujarati (fonts, screen readers)', (await bp.evaluate(() => document.documentElement.lang)) === 'gu');
  check('an honest note says it was machine-translated', await bp.locator('[data-tt-mt-notice]').isVisible());
  const hrefs = await bp.evaluate(() => [...document.querySelectorAll('header a[href^="/"], footer a[href^="/"]')].map((a) => a.getAttribute('href')));
  check('links stay in Gujarati', hrefs.some((h) => h.startsWith('/gu/')) && !hrefs.some((h) => /^\/en\/(national|politics|business)/.test(h)), hrefs.slice(0, 8).join(' '));
  check('the English option in the language menu still goes to English', (await bp.locator('[data-testid="language-menu"] a[hreflang="en"]').getAttribute('href')) === '/en');
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
  check('the e-paper stays English and Hindi', (await fetch(`${W}/gu/epaper`, { redirect: 'manual' })).status >= 300);

  section('Automatic Hindi version of every English story (publisher’s choice)');
  await call('/translation/settings', { method: 'PUT', token: sa, body: { autoHindi: { enabled: true } } });
  const enS = await story('Coastal road opens a new lane for buses', 'national', LONG, 'Officials said the bus lane will cut travel time by twenty minutes.');
  const findHi = async () => (await call('/articles?language=hi&pageSize=100', { token: sa })).json.items.find((x) => x.headline.startsWith('[hin_Deva]') && x.headline.includes('Coastal road'));
  const hiS = await until(findHi, 120000);
  check('publishing an English story creates its Hindi version automatically', Boolean(hiS) && hiS.status === 'PUBLISHED', JSON.stringify(hiS ?? null).slice(0, 160));
  const hiFull = hiS ? (await call(`/articles/${hiS.id}`, { token: sa })).json : null;
  check('same section and photo, linked to the English story', hiFull && hiFull.categoryId === enS.categoryId && (await call(`/public/article/en/${encodeURIComponent(enS.slug)}`)).json?.counterpart?.language === 'hi');
  const hiPage = hiS ? await fetch(`${W}/hi/national/${encodeURIComponent(hiS.slug)}`).then((r) => r.text()) : '';
  check('the Hindi page says it was machine-translated', hiPage.includes('data-testid="machine-translated"'));
  // The English story changes → the Hindi version follows.
  const enNow = (await call(`/articles/${enS.id}`, { token: sa })).json;
  await call(`/articles/${enS.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: enNow.version, headline: 'Coastal road opens two new lanes for buses' } });
  const hiUpd = await until(async () => {
    const x = await findHi();
    return x && x.headline.includes('two new lanes') ? x : null;
  }, 120000);
  check('editing the English story updates the Hindi version', Boolean(hiUpd));
  // An editor edits the Hindi version → it is never overwritten again.
  const hiNow = (await call(`/articles/${hiS.id}`, { token: sa })).json;
  await call(`/articles/${hiS.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: hiNow.version, headline: 'तटीय सड़क पर बसों के लिए दो नई लेन' } });
  const en2 = (await call(`/articles/${enS.id}`, { token: sa })).json;
  await call(`/articles/${enS.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: en2.version, headline: 'Coastal road opens three new lanes for buses' } });
  await wait(30000); // longer than the worker's check interval
  check('a Hindi version edited by a person is not overwritten', (await call(`/articles/${hiS.id}`, { token: sa })).json.headline === 'तटीय सड़क पर बसों के लिए दो नई लेन');
  const hiPage2 = await fetch(`${W}/hi/national/${encodeURIComponent(hiS.slug)}`).then((r) => r.text());
  check('…and no longer shows the machine-translation note', !hiPage2.includes('data-testid="machine-translated"'));

  indic.close();
  libre.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
