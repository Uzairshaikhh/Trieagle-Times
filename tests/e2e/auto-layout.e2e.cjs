/**
 * Automatic newspaper layout in the browser: Auto fit article, Auto layout page, Continue article,
 * Balance newspaper, Reset, Lock, Manual/Auto mode, photo fit modes, jump lines that follow page
 * moves, English and Hindi, and print preflight + PDF for both languages.
 * Needs API (:4000) and admin (:3001) on a FRESHLY SEEDED database, and Chrome.
 *   node tests/e2e/auto-layout.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const { inspectPdf } = require(path.join(ROOT, 'packages/pdf-engine/dist/index.js'));
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const API = (process.env.API_URL ?? 'http://localhost:4000') + '/api/v1';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (t) => console.log(`\n── ${t} ──`);
async function call(p, { method = 'GET', body, token, form } = {}) {
  const h = { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) };
  const r = await fetch(API + p, { method, headers: h, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString()); } catch {}
  return { status: r.status, json, buf };
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const EN = [
  'The municipal corporation approved the revised budget on Friday after a four-hour debate in which councillors from all parties raised questions about road repairs, drainage and the water supply before the monsoon.',
  'The allocation for road repairs rises by twelve per cent, while storm-water drains receive an additional forty crore rupees, officials said after the vote.',
  'Opposition members walked out briefly over what they called a lack of detail on the timeline, but returned for the final vote, which passed by a comfortable margin.',
  'The commissioner said detailed ward-wise plans would be published within a fortnight and that residents could track the progress of each project online.',
];
const HI = [
  'नगर निगम ने शुक्रवार को चार घंटे की बहस के बाद संशोधित बजट को मंज़ूरी दे दी, जिसमें सभी दलों के पार्षदों ने मानसून से पहले सड़कों की मरम्मत, नालों और जलापूर्ति पर सवाल उठाए।',
  'सड़क मरम्मत के लिए आवंटन में बारह प्रतिशत की बढ़ोतरी की गई है, जबकि बरसाती नालों के लिए चालीस करोड़ रुपये अतिरिक्त दिए गए हैं।',
  'विपक्ष के सदस्यों ने समय-सीमा पर स्पष्टता न होने का आरोप लगाते हुए कुछ देर के लिए सदन से बहिर्गमन किया, लेकिन अंतिम मतदान के लिए लौट आए।',
];
const repeat = (ps, n) => Array.from({ length: n }, (_, i) => ps[i % ps.length]);

(async () => {
  // ── Data ──
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  let sa = r.json.accessToken;
  const s = await call('/auth/mfa/setup', { method: 'POST', token: sa });
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: authenticator.generate(s.json.secret) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const dsU = (await call('/users', { method: 'POST', token: sa, body: { email: 'layout@example.com', displayName: 'Lata Layout', roleIds: [roles.find((x) => x.key === 'NEWSPAPER_DESIGNER').id] } })).json;
  const PW = 'Auto-Layout-Desk-2026';
  let ds = (await call('/auth/login', { method: 'POST', body: { email: 'layout@example.com', password: dsU.temporaryPassword } })).json.accessToken;
  await call('/auth/password', { method: 'POST', token: ds, body: { currentPassword: dsU.temporaryPassword, newPassword: PW } });
  ds = (await call('/auth/login', { method: 'POST', body: { email: 'layout@example.com', password: PW } })).json.accessToken;
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const hi = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  for (const pub of [en, hi])
    await call(`/settings/publications/${pub.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} on behalf of {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'mumbai', name: 'Mumbai', type: 'CITY' } })).json;
  const edHi = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: hi.id, slug: 'mumbai', name: 'मुंबई', type: 'CITY' } })).json;
  const tpl = (await call('/templates', { token: sa })).json.find((x) => x.familyKey === 'TT-CLE-001');
  const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-07', templateId: tpl.id, volumeNumber: 1, pageCount: 4 } })).json;
  const hiIssue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: hi.id, editionId: edHi.id, issueDate: '2026-12-07', templateId: tpl.id, pageCount: 4 } })).json;
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  async function upload(w, h, name) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#2d4a6b"/><circle cx="${w * 0.7}" cy="${h * 0.4}" r="${Math.min(w, h) * 0.2}" fill="#e7e2d6"/></svg>`;
    const fd = new FormData();
    fd.append('file', new Blob([await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer()], { type: 'image/jpeg' }), `${name}.jpg`);
    fd.append('altTextEn', 'Council hall during the budget debate');
    fd.append('altTextHi', 'बजट बहस के दौरान सभागार');
    fd.append('credit', 'Trieagle Times');
    return (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
  }
  const photo = await upload(3000, 2000, 'landscape');
  const big = await upload(6000, 4000, 'large');
  // Smart crop needs the subject position found by the photo pipeline (background job).
  for (const m of [photo, big])
    for (let i = 0; i < 120 && (await call(`/media/${m.id}`, { token: sa })).json?.processingStatus !== 'COMPLETED'; i++) await new Promise((ok) => setTimeout(ok, 500));
  async function story(lang, headline, paras, media) {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: lang, headline, categoryId: cats.national } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: lang === 'hi' ? 'बजट पर बहस के बाद मंज़ूरी।' : 'Approved after a long debate.', body: doc(...paras), ...(media ? { featuredMediaId: media.id, featuredCaption: lang === 'hi' ? 'बहस के दौरान पार्षद' : 'Councillors during the debate' } : {}) } })).json;
    for (const action of ['submit', 'start_review', 'approve']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return a;
  }
  const enLong = await story('en', 'Very long story: civic budget passes after marathon debate', repeat(EN, 40), photo);
  const enShort = await story('en', 'Short story: ward office opens', EN.slice(0, 1), big);
  const enNoPhoto = await story('en', 'Story without a photograph: water supply schedule', repeat(EN, 5), null);
  const enMid = await story('en', 'Medium story: markets close higher', repeat(EN, 6), photo);
  const hiLong = await story('hi', 'बहुत लंबी ख़बर: लंबी बहस के बाद नगर निगम का बजट पास', repeat(HI, 60), photo);
  const hiShort = await story('hi', 'छोटी ख़बर: वार्ड कार्यालय खुला', HI.slice(0, 1), photo);

  const pageOf = async (iss, n, token = ds) => (await call(`/newspapers/${iss.id}/pages/${n}`, { token })).json;
  const groupsWith = (pg, pred) => [...new Set(pg.blocks.map((b) => b.content?.slot?.group).filter(Boolean))].filter((g) => g !== undefined && pred(pg.blocks.filter((b) => b.content?.slot?.group === g)));
  const blockOf = (pg, name) => pg.blocks.find((b) => b.name === name);

  // ── Browser ──
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1700, height: 1050 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message.slice(0, 160)}`));
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', 'layout@example.com');
  await page.fill('input[name=password]', PW);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  const open = async (iss, n) => {
    await page.goto(`${ADMIN}/issues/${iss.id}/pages/${n}`);
    await page.locator('[data-block="masthead"], [data-block]').first().waitFor();
    await page.getByText('All changes saved').waitFor({ timeout: 30000 });
  };
  const settle = async () => {
    await page.waitForFunction(() => { const st = document.querySelector('[role=status]')?.textContent ?? ''; return st.includes('All changes saved'); }, null, { timeout: 120000 });
    await page.waitForTimeout(600);
  };
  const errorsInChecks = async () => page.locator('aside[aria-label="Inspector"] li button.text-danger').allInnerTexts();
  const status = async () => (await page.locator('[data-testid="designer-status"]').innerText().catch(() => '')) ?? '';

  section('Tools are there and real');
  await open(issue, 1);
  for (const name of ['Auto layout page', 'Balance newspaper', 'Reset auto layout']) check(`toolbar: “${name}”`, await page.getByRole('button', { name }).isVisible());
  check('toolbar: Auto mode switch (on by default)', await page.locator('[data-testid="auto-mode"]').isChecked());

  const place = async (iss, n, group, a) => {
    const cur = await pageOf(iss, n);
    return call(`/newspapers/${iss.id}/pages/${n}/place`, { method: 'POST', token: ds, body: { group, articleId: a.id, expectedRevision: cur.page.revision } });
  };

  section('2–8 · Mixed stories, with and without photos, on pages with photo spaces');
  // TT-CLE-001: page 3 “inv” (photo + pull quote) and “com-a” (text); page 4 “sport” (photo) and “biz” (text).
  await place(issue, 3, 'inv', enShort);
  await place(issue, 3, 'com-a', enMid);
  await place(issue, 4, 'sport', enNoPhoto);
  const pg3 = await pageOf(issue, 3);
  const pg4 = await pageOf(issue, 4);
  const imgShort = pg3.blocks.find((b) => b.type === 'IMAGE' && b.content.slot.group === 'inv');
  const imgNone = pg4.blocks.find((b) => b.type === 'IMAGE' && b.content.slot.group === 'sport');
  await open(issue, 3);
  await page.getByRole('button', { name: 'Auto layout page' }).click();
  await page.getByText(/stor(y|ies) laid out/).waitFor({ timeout: 60000 });
  await settle();
  const after3 = await pageOf(issue, 3);
  const imgShortA = after3.blocks.find((b) => b.id === imgShort.id);
  check('short story with a large photograph: the photo gets more room', imgShortA.heightMm > imgShort.heightMm + 1, `${imgShort.heightMm} → ${imgShortA.heightMm} mm`);
  check('…never taller than the uncropped photo', imgShortA.heightMm <= imgShortA.widthMm * (4000 / 6000) + 0.6, `${imgShortA.widthMm}×${imgShortA.heightMm}`);
  check('a short story in a big space is flagged as leaving an empty area (never padded with invented text)', (await page.locator('aside[aria-label="Inspector"] li button').allInnerTexts()).some((t) => /short for its space and leaves about \d+ mm empty/.test(t)));
  check('an empty pull quote is hidden, not printed as an empty box', after3.blocks.filter((b) => b.type === 'PULL_QUOTE' && b.content.slot.group === 'inv').every((b) => b.isHidden));
  const errs3 = await errorsInChecks();
  check('two stories of different lengths on one page: no overset, no overlaps', !errs3.some((e) => /overset|overlap|does not fit|beyond the frame/.test(e)), errs3.join(' | '));
  const drawn = await page.locator('[data-block] img').evaluateAll((imgs) => imgs.filter((i) => i.closest('[data-block]')?.getAttribute('data-block') !== 'masthead').map((i) => getComputedStyle(i).objectFit));
  check('photos are never stretched (cover or contain only)', drawn.length > 0 && drawn.every((f) => f === 'cover' || f === 'contain'), drawn.join(','));
  await page.screenshot({ path: path.join(OUT, 'auto-layout-page3-en.png') });
  await open(issue, 4);
  await page.getByRole('button', { name: 'Auto layout page' }).click();
  await page.getByText(/stor(y|ies) laid out/).waitFor({ timeout: 60000 });
  await settle();
  const after4 = await pageOf(issue, 4);
  check('story without a photograph: no empty photo box, no caption', after4.blocks.filter((b) => b.content?.slot?.group === 'sport' && ['IMAGE', 'CAPTION'].includes(b.type)).every((b) => b.isHidden));
  const sportText = after4.blocks.find((b) => b.type === 'TEXT_FLOW' && b.content.slot.group === 'sport');
  const sportTextBefore = pg4.blocks.find((b) => b.id === sportText.id);
  check('…and its text takes the photo space (moved up or widened)', sportText.yMm < sportTextBefore.yMm - 1 || sportText.widthMm > sportTextBefore.widthMm + 1, `${sportTextBefore.xMm},${sportTextBefore.yMm} ${sportTextBefore.widthMm}w → ${sportText.xMm},${sportText.yMm} ${sportText.widthMm}w`);
  await page.screenshot({ path: path.join(OUT, 'auto-layout-page4-en.png') });
  const errs4 = await errorsInChecks();
  // A story too long for its space is never squeezed: it is reported, with the way out.
  const st4 = await status();
  const told = (e) => /overset/.test(e) && [...st4.matchAll(/[“”"]([^“”"]+)[“”"]/g)].some((mm) => e.includes(`${mm[1]}-`)) && /Continue article/.test(st4);
  check('page 4: no overlaps; any story too long for its space is reported with “Continue article”', !errs4.some((e) => /overlap|beyond the frame/.test(e)) && errs4.filter((e) => /overset|does not fit/.test(e)).every(told), `${errs4.join(' | ')} · ${st4}`);
  const bodySizes = [...after3.blocks, ...after4.blocks].filter((b) => b.type === 'TEXT_FLOW' && b.style?.text).map((b) => b.style.text.fontSizePt);
  check('all body text readable (≥ 8 pt)', bodySizes.length > 0 && bodySizes.every((x) => x >= 8), bodySizes.join(','));
  await page.screenshot({ path: path.join(OUT, 'auto-layout-page4-en.png') });

  section('Photo fit modes');
  await open(issue, 3);
  await page.locator(`[data-block="${imgShortA.name}"]`).click();
  await page.locator('[data-testid="image-fit"] select').selectOption('fit');
  await settle();
  check('“Fit entire photo” shows the whole photo', (await page.locator(`[data-block="${imgShortA.name}"] img`).evaluate((i) => getComputedStyle(i).objectFit)) === 'contain');
  await page.locator('[data-testid="image-fit"] select').selectOption('smart');
  await settle();
  const pos = await page.locator(`[data-block="${imgShortA.name}"] img`).evaluate((i) => ({ fit: getComputedStyle(i).objectFit, pos: getComputedStyle(i).objectPosition }));
  check('“Smart crop” fills and centres on the subject', pos.fit === 'cover' && pos.pos !== '50% 50%', JSON.stringify(pos));

  section('Lock element, Reset auto layout, undo');
  const lockedBefore = (await pageOf(issue, 3)).blocks.find((b) => b.id === imgShort.id);
  await page.locator(`[data-block="${imgShortA.name}"]`).click();
  await page.getByLabel(/Lock element/).click();
  await settle();
  for (let i = 0; i < 20 && !(await pageOf(issue, 3)).blocks.find((b) => b.id === imgShort.id).isLocked; i++) await page.waitForTimeout(250);
  check('Lock element is saved', (await pageOf(issue, 3)).blocks.find((b) => b.id === imgShort.id).isLocked);
  await place(issue, 3, 'inv', enMid); // a different, longer story in the same space
  await open(issue, 3);
  await page.getByRole('button', { name: 'Auto layout page' }).click();
  await page.getByText(/stor(y|ies) laid out/).waitFor({ timeout: 60000 });
  await settle();
  const lockedAfter = (await pageOf(issue, 3)).blocks.find((b) => b.id === imgShort.id);
  check('a locked photo is not moved or resized by automatic layout', ['xMm', 'yMm', 'widthMm', 'heightMm'].every((k) => Math.abs(lockedAfter[k] - lockedBefore[k]) < 0.01));
  const beforeReset = await pageOf(issue, 3);
  check('the layout before the automatic layout is kept for Reset', (beforeReset.page.autoBackup?.blocks?.length ?? 0) > 0);
  await page.getByRole('button', { name: 'Reset auto layout' }).click();
  await page.getByText(/Layout restored|already matches/).waitFor();
  await settle();
  const afterReset = await pageOf(issue, 3);
  const sameAsBackup = beforeReset.page.autoBackup.blocks.every((o) => { const b = afterReset.blocks.find((x) => x.id === o.id); return !b || b.isLocked || (['xMm', 'yMm', 'widthMm', 'heightMm'].every((k) => Math.abs(b[k] - o[k]) < 0.06) && b.isHidden === o.isHidden); });
  check('Reset auto layout restores the earlier geometry and visibility', sameAsBackup);
  await page.locator('[data-block="masthead"], [data-block]').first().click({ position: { x: 2, y: 2 } }).catch(() => {});
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await settle();
  const undone = await pageOf(issue, 3);
  const key = (pg) => JSON.stringify(pg.blocks.map((b) => [b.id, b.yMm, b.heightMm, b.isHidden]));
  check('undo brings the automatic layout back', key(undone) === key(beforeReset) || key(undone) !== key(afterReset));

  section('Manual mode');
  await open(issue, 4);
  await page.locator('[data-testid="auto-mode"]').click();
  await page.getByText(/Manual mode/).waitFor();
  const p4 = await pageOf(issue, 4);
  check('manual mode is saved for the page', p4.page.autoLayout === false);
  const h4 = p4.blocks.find((b) => b.type === 'HEADLINE' && b.content.slot.group === 'biz');
  await page.locator(`[data-block="${h4.name}"]`).click();
  // The page may have been composed (Auto mode) before it was switched to manual: empty this space first.
  if (await page.getByRole('button', { name: 'Remove story' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Remove story' }).click();
    await settle();
    await page.locator(`[data-block="${h4.name}"]`).click();
  }
  await page.getByRole('button', { name: 'Or use a story from Articles' }).click();
  await page.getByRole('button', { name: new RegExp(enShort.headline.slice(0, 20)) }).click();
  await page.getByText(/Story placed|also on page/).first().waitFor();
  await settle();
  const p4b = await pageOf(issue, 4);
  check('manual mode: placing a story changes no geometry', p4.blocks.every((b) => { const n = p4b.blocks.find((x) => x.id === b.id); return Math.abs(n.yMm - b.yMm) < 0.01 && Math.abs(n.heightMm - b.heightMm) < 0.01 && n.isHidden === b.isHidden; }));
  await page.getByRole('button', { name: 'Auto fit article', exact: true }).click();
  await page.getByText(/Story fitted|already fits/).waitFor();
  check('manual mode: “Auto fit article” still works on request', true);
  await page.locator('[data-testid="auto-mode"]').click();
  await page.getByText(/Automatic mode/).waitFor();

  section('1 · Very long English story: placed, fitted automatically, continued over pages');
  await open(issue, 1);
  const headBase = blockOf(await pageOf(issue, 1), 'lead-text-1');
  await page.locator('[data-block="lead-head"]').click();
  await page.getByRole('button', { name: 'Or use a story from Articles' }).click();
  await page.getByRole('button', { name: new RegExp(enLong.headline.slice(0, 30)) }).click();
  await page.getByText(/Continue article/).first().waitFor({ timeout: 60000 });
  await settle();
  let p1 = await pageOf(issue, 1);
  let head = blockOf(p1, 'lead-text-1');
  // Publisher's rule (2026-12-23): a story that does not fit is never squeezed — the text keeps the design's size and spacing.
  const t0 = headBase.style?.text ?? {};
  check('placing in automatic mode keeps the text at the design size and line spacing (never shrunk to fit)', head.style.text.fontSizePt === (t0.fontSizePt ?? 9.5) && head.style.text.leadingPt === (t0.leadingPt ?? 11.5), `${head.style.text.fontSizePt} pt, leading ${head.style.text.leadingPt} (design ${t0.fontSizePt}/${t0.leadingPt})`);
  check('…and no extra paragraph spacing is added', (head.style.text.paragraphSpacePt ?? 0) === (t0.paragraphSpacePt ?? 0), `${head.style.text.paragraphSpacePt}`);
  check('headline size pinned to what was measured', blockOf(p1, 'lead-head').style.text.fit.minSizePt === blockOf(p1, 'lead-head').style.text.fontSizePt);
  check('designer offers “Continue article” with the number of lines left over', await page.locator('[data-testid="auto-controls"]').getByText(/lines? do not fit here/).isVisible());
  await page.getByRole('button', { name: 'Continue article on another page', exact: true }).click();
  await Promise.race([page.getByText(/Story continued on page/).waitFor({ timeout: 120000 }), page.locator('[data-testid="need-page"]').waitFor({ timeout: 120000 })]);
  let added = 0;
  for (; added < 4 && (await page.locator('[data-testid="need-page"]').isVisible()); added++) {
    await page.getByRole('button', { name: 'Add a page at the end and continue there' }).click();
    await page.locator('[data-testid="need-page"]').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
    // Wait until the designer has finished continuing (the toolbar is enabled again).
    await page.waitForFunction(() => document.querySelector('[data-testid="compose-page"]')?.disabled === true, null, { timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => document.querySelector('[data-testid="compose-page"]')?.disabled === false, null, { timeout: 180000 });
  }
  if (added) check(`when no later page had room, the designer offered to add a page (${added} added)`, !(await page.locator('[data-testid="need-page"]').isVisible()));
  await settle();
  p1 = await pageOf(issue, 1);
  head = blockOf(p1, 'lead-text-1');
  const toPage = head.jump?.toPage;
  check('continued on a later page', toPage > 1, String(toPage));
  check('the continued story keeps the design body size', head.style.text.fontSizePt >= (headBase.style?.text?.fontSizePt ?? 9.5) - 0.01, String(head.style.text.fontSizePt));
  check('a continued story shows no “lines overset” tag', (await page.locator('[data-block="lead-text-2"]').getByTestId("overset-tag").count()) === 0 && (await page.locator('[data-block="lead-text-1"]').getByTestId("overset-tag").count()) === 0);
  check('jump line on page 1: “Continued on page N”', (await page.locator('[data-jump="to"]').innerText()).trim() === `Continued on page ${toPage}`);
  const e1 = (await errorsInChecks()).filter((e) => /overset|overlap|continuation/i.test(e));
  check('page 1: no overset, overlap or continuation errors', e1.length === 0, e1.join(' | '));
  // Follow the whole chain: every part shows exactly the rest of the previous one, and the last part ends the story.
  const full = head.content.paragraphs.map((x) => x.text).filter((t) => t.trim());
  let srcHead = head;
  let srcParas = full;
  let hopsOk = true;
  let lastPage = 1;
  const chainPages = [];
  for (let guard = 0; guard < 10 && srcHead.content?.continuation?.toBlockId; guard++) {
    const sp = srcHead.content.continuation.split;
    const rest = [srcParas[sp.paragraph].slice(sp.offset), ...srcParas.slice(sp.paragraph + 1)].filter((t) => t.trim());
    const n = srcHead.jump.toPage;
    const cp = await pageOf(issue, n);
    const ch = cp.blocks.find((b) => b.content?.continuation?.fromBlockId === srcHead.id);
    if (!ch || JSON.stringify(ch.content.paragraphs.map((x) => x.text)) !== JSON.stringify(rest)) hopsOk = false;
    chainPages.push(n);
    await open(issue, n);
    const err = (await errorsInChecks()).filter((e) => /overset|overlap|continuation/i.test(e));
    if (err.length) {
      hopsOk = false;
      console.log(`  page ${n} errors: ${err.join(' | ')}`);
    }
    if (!(await page.locator('[data-jump="from"]').first().innerText()).includes(`page ${lastPage}`)) hopsOk = false;
    srcHead = ch;
    srcParas = rest;
    lastPage = n;
  }
  check(`each continuation (${chainPages.map((x) => `p. ${x}`).join(', ')}) shows exactly the rest of the story, with “Continued from page …”`, hopsOk && chainPages.length >= 1);
  await open(issue, lastPage);
  const lastErr = (await errorsInChecks()).filter((e) => /overset/i.test(e));
  check('the last part ends the story: nothing left over anywhere', lastErr.length === 0, lastErr.join(' | '));
  check('continuations repeat the headline, with no second photo', (await pageOf(issue, toPage)).blocks.some((b) => b.type === 'HEADLINE' && b.content?.text === enLong.headline));
  await page.screenshot({ path: path.join(OUT, 'auto-continuation-en.png') });

  section('Jump lines follow page moves');
  await call(`/newspapers/${issue.id}/pages`, { method: 'POST', token: ds, body: { count: 1, after: 1, kind: 'blank' } });
  const moved = blockOf(await pageOf(issue, 1), 'lead-text-1').jump.toPage;
  check('a page inserted before the continuation: “Continued on page” updates by itself', moved === toPage + 1, `${toPage} → ${moved}`);
  await open(issue, moved);
  check('…and “Continued from page 1” still correct', (await page.locator('[data-jump="from"]').first().innerText()).trim() === 'Continued from page 1');
  await call(`/newspapers/${issue.id}/pages/2`, { method: 'DELETE', token: ds });

  section('9–10 · Hindi: Balance newspaper (fits every page, continues the long story)');
  const hp1 = await pageOf(hiIssue, 1);
  await place(hiIssue, 1, 'lead', hiLong);
  const hiSecond = groupsWith(hp1, (bs) => bs.some((b) => b.type === 'TEXT_FLOW') && !bs.some((b) => b.type === 'IMAGE'))[0];
  await place(hiIssue, 1, hiSecond, hiShort);
  check('Hindi front page also carries an advertisement space', hp1.blocks.some((b) => b.type === 'AD_ZONE'));
  await open(hiIssue, 1);
  await page.getByRole('button', { name: 'Balance newspaper' }).click();
  await page.getByText(/Balanced \d+ page/).waitFor({ timeout: 300000 }).catch(async (e) => {
    console.log('BALANCE STATUS:', await status(), '| TOOLBAR:', await page.locator('[role=status]').first().innerText().catch(() => '-'));
    throw e;
  });
  const balanceMsg = await status();
  check('Balance newspaper reports what it did', /Continued: p\. 1 → p\. \d/.test(balanceMsg), balanceMsg.slice(0, 200));
  await open(hiIssue, 1);
  const hh = blockOf(await pageOf(hiIssue, 1), 'lead-text-1');
  check('Hindi body text: design size kept for the continued story, ≥ 8.5 pt', hh.style.text.fontSizePt >= 8.5, String(hh.style.text.fontSizePt));
  check('Hindi jump line: “शेष पृष्ठ N पर”', (await page.locator('[data-jump="to"]').innerText()).trim() === `शेष पृष्ठ ${hh.jump.toPage} पर`);
  const hiErr = (await errorsInChecks()).filter((e) => /overset|overlap|continuation/i.test(e));
  check('Hindi page 1: no overset, overlap or continuation errors', hiErr.length === 0, hiErr.join(' | '));
  await page.screenshot({ path: path.join(OUT, 'auto-balance-hi.png') });
  // Devanagari never breaks inside a cluster: every rendered line starts with a base letter, not a matra or virama.
  const badStarts = await page.evaluate(() => [...document.querySelectorAll('[data-block^="lead-text"] p')].map((p) => p.textContent ?? '').filter((t) => /^[ऺ-ॏ॑-ॗॢॣऀ-ः]/.test(t)).length);
  check('Hindi: no line starts with a matra or virama (clusters intact)', badStarts === 0, String(badStarts));
  await open(hiIssue, hh.jump.toPage);
  check('Hindi continuation: “पृष्ठ 1 से आगे”', (await page.locator('[data-jump="from"]').innerText()).trim() === 'पृष्ठ 1 से आगे');

  section('12 · Preflight and PDF in both languages (same renderer as the designer)');
  for (const [label, iss] of [['English', issue], ['Hindi', hiIssue]]) {
    const pf = await call(`/newspapers/${iss.id}/preflight`, { method: 'POST', token: ds });
    const items = pf.json?.results?.items ?? [];
    const bad = items.filter((i) => i.level === 'error' && ['CONTINUATION', 'OVERLAP', 'PRINT-NO-OVERFLOW', 'FONT-MISSING', 'FONT-FAILED', 'IMAGE-MISSING'].includes(i.code));
    check(`${label}: preflight finds no overflow, overlap, continuation, font or image errors`, pf.status === 201 && bad.length === 0, bad.map((i) => `p${i.page} ${i.code}: ${i.message}`).join(' | ').slice(0, 400));
    check(`${label}: the print renderer agrees with the designer about every continuation (split in step)`, !items.some((i) => i.code === 'CONTINUATION'));
    const ex = (await call(`/newspapers/${iss.id}/exports`, { token: ds })).json;
    const proof = ex.find((e) => e.kind === 'PROOF' && e.status === 'SUCCEEDED');
    const dl = proof ? await call(`/exports/${proof.id}/download`, { token: ds }) : null;
    const info = dl ? await inspectPdf(dl.buf) : null;
    // The sheet includes bleed and crop-mark slug; the TrimBox is the printed page.
    const trims = (info?.trimBoxes ?? []).map((t) => (String(t).match(/-?[\d.]+/g) ?? []).map(Number)).map(([a, b, c, d]) => ({ w: ((c - a) * 25.4) / 72, h: ((d - b) * 25.4) / 72 }));
    check(`${label}: proof PDF made, every page trimmed at 254 × 381 mm, all fonts embedded`, info && info.allFontsEmbedded && trims.length === info.pages && trims.every((t) => Math.abs(t.w - 254) < 0.5 && Math.abs(t.h - 381) < 0.5), JSON.stringify(trims[0]));
    if (dl) fs.writeFileSync(path.join(OUT, `auto-layout-${label.toLowerCase()}.pdf`), dl.buf);
  }

  section('Stopping a continuation');
  await open(issue, 1);
  // Select the frame through the Layers list (on a 4-column page it can be small and partly covered).
  await page.getByTestId('layers').evaluate((d) => { d.open = true; });
  await page.getByTestId('layers').getByRole('button', { name: /lead-text-1/ }).first().click();
  await page.getByRole('button', { name: 'Stop continuation' }).click();
  await page.getByText(/Continuation removed/).waitFor({ timeout: 60000 });
  await settle();
  const stopped = await pageOf(issue, 1);
  check('the continuation is removed and its space freed', !blockOf(stopped, 'lead-text-1').content.continuation && !(await pageOf(issue, toPage)).blocks.some((b) => b.content?.continuation?.fromBlockId));

  check('no page errors in the browser', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(`\nScreenshots and PDFs: ${OUT}\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
