/**
 * Page composition on the publisher's selected design (TT-TRI-001 "Kalash"), front page:
 * the designer composes the page BY ITSELF when it is opened (Auto mode) — lead story complete
 * with its text beside and under the photo, then the best approved stories that fit completely
 * in the remaining spaces — and the PDF (print engine) matches. Scenarios:
 *  1 long lead + small photo, 2 long lead + large photo, 3 short lead (room filled with more
 *  stories), 4 many stories filling the page, 5 nothing else fits (no story cut), 6 Hindi.
 * Screenshots: designer page and the exported PDF front page.
 * Needs API (:4000), admin (:3001), media worker, on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
const ADMIN = 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(ROOT, 'tests/out/compose');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (t) => console.log(`\n── ${t}`);
async function call(p, { method = 'GET', body, token, form } = {}, tries = 0) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  // The API's rate limit: wait and try again (this suite makes many calls in a short time).
  if (r.status === 429 && tries < 6) {
    await new Promise((ok) => setTimeout(ok, 1000 * Math.max(5, Number(r.headers.get('retry-after') ?? 10))));
    return call(p, { method, body, token, form }, tries + 1);
  }
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString()); } catch {}
  return { status: r.status, json, buf, headers: r.headers };
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const EN = [
  'The municipal corporation approved its revised budget on Friday after a four-hour debate in which councillors from all parties raised questions about road repairs, drainage and water supply before the monsoon.',
  'The allocation for road repairs has been raised by twelve per cent, while an additional forty crore rupees has been set aside for storm-water drains in the low-lying wards that flooded last year.',
  'Opposition members briefly walked out of the house, alleging that the administration had not explained how the work would be completed on time, but returned for the final vote.',
  'Officials said tenders for the first set of road projects would be issued within three weeks and that contractors would be penalised for delays and poor-quality work.',
  'Residents of the eastern suburbs, where several roads were badly damaged during the last monsoon, said they hoped the repairs would begin before the rains.',
  'The commissioner said detailed ward-wise plans would be published within a fortnight and that residents could track the progress of each project online.',
  'A separate allocation was approved for school buildings, health posts and the replacement of old water pipelines in the island city.',
  'The standing committee chairman said the corporation would also review property-tax collection, which fell short of its target in the last financial year.',
];
const HI = [
  'नगर निगम ने शुक्रवार को चार घंटे की बहस के बाद संशोधित बजट को मंज़ूरी दे दी, जिसमें सभी दलों के पार्षदों ने मानसून से पहले सड़कों की मरम्मत, नालों और जलापूर्ति पर सवाल उठाए।',
  'सड़क मरम्मत के लिए आवंटन में बारह प्रतिशत की बढ़ोतरी की गई है, जबकि बरसाती नालों के लिए चालीस करोड़ रुपये अतिरिक्त दिए गए हैं।',
  'विपक्ष के सदस्यों ने समय-सीमा पर स्पष्टता न होने का आरोप लगाते हुए कुछ देर के लिए सदन से बहिर्गमन किया, लेकिन अंतिम मतदान के लिए लौट आए।',
  'अधिकारियों ने कहा कि सड़क परियोजनाओं की पहली निविदाएं तीन सप्ताह में जारी की जाएंगी और देरी करने वाले ठेकेदारों पर जुर्माना लगाया जाएगा।',
];
const repeat = (ps, n) => Array.from({ length: n }, (_, i) => ps[i % ps.length]);
const overlap = (a, b) => Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm) > 0.6 && Math.min(a.yMm + a.heightMm, b.yMm + b.heightMm) - Math.max(a.yMm, b.yMm) > 0.6;

(async () => {
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  const sa = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const pubs = (await call('/publications', { token: sa })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily');
  const hi = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  for (const pub of [en, hi])
    await call(`/settings/publications/${pub.id}/profile`, { method: 'PATCH', token: sa, body: { ownerName: 'Owner (test)', publisherName: 'Publisher (test)', printerName: 'Printer (test)', printingPress: 'Press (test)', placeOfPrinting: 'Mumbai', placeOfPublication: 'Mumbai', editorName: 'Editor (test)', imprintTemplate: 'Printed and published by {{publisherName}} on behalf of {{ownerName}} at {{printingPress}}, {{placeOfPrinting}}. Editor: {{editorName}}.' } });
  const ed = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: en.id, slug: 'mumbai', name: 'Mumbai', type: 'CITY' } })).json;
  const edHi = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: hi.id, slug: 'mumbai', name: 'मुंबई', type: 'CITY' } })).json;
  const tpl = (await call('/templates', { token: sa })).json.find((x) => x.familyKey === 'TT-TRI-001');
  check('the publisher’s design TT-TRI-001 “Kalash” is available', Boolean(tpl));
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  async function upload(w, h, name, hue) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${hue}"/><circle cx="${w * 0.62}" cy="${h * 0.42}" r="${Math.min(w, h) * 0.22}" fill="#e7e2d6"/><rect x="${w * 0.1}" y="${h * 0.7}" width="${w * 0.8}" height="${h * 0.12}" fill="#c9b27c"/></svg>`;
    const fd = new FormData();
    fd.append('file', new Blob([await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer()], { type: 'image/jpeg' }), `${name}.jpg`);
    fd.append('altTextEn', 'Councillors in the corporation hall');
    fd.append('altTextHi', 'सभागार में पार्षद');
    fd.append('credit', 'Trieagle Team');
    const m = (await call('/media', { method: 'POST', token: sa, form: fd })).json.media;
    for (let i = 0; i < 120 && (await call(`/media/${m.id}`, { token: sa })).json?.processingStatus !== 'COMPLETED'; i++) await new Promise((ok) => setTimeout(ok, 500));
    return m;
  }
  const small = await upload(1600, 900, 'small', '#2d4a6b');
  const large = await upload(6000, 4000, 'large', '#5a3d2b');
  const portrait = await upload(1500, 2000, 'portrait', '#3b5b3b');
  const wide = await upload(2400, 1200, 'wide', '#4b3b5b');
  async function story(lang, headline, paras, media, featured = false) {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: lang, headline, categoryId: cats.national } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: null, isFeatured: featured, body: doc(...paras), ...(media ? { featuredMediaId: media.id, featuredCaption: lang === 'hi' ? 'बहस के दौरान पार्षद' : 'Councillors during the debate', featuredCredit: 'Trieagle Team' } : {}) } })).json;
    for (const action of ['submit', 'start_review', 'approve']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return { ...a, paras };
  }

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1700, height: 1300 }, acceptDownloads: true })).newPage();
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await new Promise((ok) => setTimeout(ok, 31_000 - (Date.now() % 30_000)));
  await page.fill('input[name=code]', authenticator.generate(S));
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  const debugLog = [];
  if (process.env.COMPOSE_DEBUG) {
    await page.addInitScript(() => { window.__composeDebug = true; });
    page.on('console', (m) => { if (m.text().startsWith('COMPOSE')) debugLog.push(m.text()); });
  }
  const only = process.env.SCENARIOS ? process.env.SCENARIOS.split(',') : null;
  const errorsInChecks = async () => page.locator('aside[aria-label="Inspector"] li button.text-danger').allInnerTexts();

  /** Creates an issue, lets the designer compose page 1 by itself, checks it, exports the PDF. */
  async function scenario(name, lang, stories, expect) {
    section(name);
    if (only && !only.includes(name[0])) return { issue: null, pg: null };
    const pub = lang === 'hi' ? hi : en;
    const edition = lang === 'hi' ? edHi : ed;
    const issue = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: pub.id, editionId: edition.id, issueDate: '2026-12-16', periodEnd: '2026-12-31', templateId: tpl.id, pageCount: 4 } })).json;
    // The editor chooses the lead; everything else is composed by itself when the page is opened.
    const before = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json;
    const leadGroup = before.blocks.find((b) => b.content?.slot?.kind === 'lead')?.content.slot.group;
    await call(`/newspapers/${issue.id}/pages/1/place`, { method: 'POST', token: sa, body: { group: leadGroup, articleId: stories[0].id, expectedRevision: before.page.revision } });
    await page.goto(`${ADMIN}/issues/${issue.id}/pages/1`);
    await page.locator('[data-block="masthead"]').waitFor({ timeout: 60000 });
    // Composed by itself on opening (Auto mode) — no button pressed.
    await page.getByText(/Page composed:/).waitFor({ timeout: 180000 });
    await page.getByText('All changes saved').waitFor({ timeout: 60000 });
    await page.waitForTimeout(2500);
    const statusText = await page.locator('[data-testid="designer-status"]').innerText().catch(() => '');
    const pg = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json;
    if (process.env.COMPOSE_DEBUG) fs.writeFileSync(path.join(OUT, `debug-${name[0]}-page.json`), JSON.stringify(pg.blocks.map((b) => ({ id: b.id, name: b.name, type: b.type, x: b.xMm, y: b.yMm, w: b.widthMm, h: b.heightMm, hidden: b.isHidden, next: b.nextBlockId, art: b.articleId, paras: b.content?.paragraphs?.length ?? null, props: b.content?.props, style: b.style })), null, 1));
    const visible = pg.blocks.filter((b) => !b.isHidden && b.type !== 'RULE');
    const placedIds = [...new Set(pg.blocks.filter((b) => !b.isHidden && b.articleId).map((b) => b.articleId))];
    const errs = await errorsInChecks();
    const overset = errs.filter((e) => /overset/i.test(e));
    const overlaps = [];
    for (let i = 0; i < visible.length; i++) for (let j = i + 1; j < visible.length; j++) if (overlap(visible[i], visible[j])) overlaps.push(`${visible[i].name} × ${visible[j].name}`);
    check(`${name}: composed automatically on opening`, /Page composed:/.test(statusText), statusText.slice(0, 200));
    check(`${name}: nothing overlaps`, overlaps.length === 0, overlaps.join(', '));
    if (expect.leadContinues) check(`${name}: the over-long lead is reported for continuation, not cut`, /Continue article/.test(statusText) && overset.length >= 1, statusText.slice(0, 200));
    else check(`${name}: no story is overset (every placed story complete)`, overset.length === 0, overset.join(' | '));
    check(`${name}: ${expect.minStories}+ stories on the page`, placedIds.length >= expect.minStories, `${placedIds.length} placed`);
    // Every placed story carries its complete text.
    const full = placedIds.every((id) => {
      const s = stories.find((x) => x.id === id);
      const head = pg.blocks.find((b) => b.articleId === id && b.type === 'TEXT_FLOW' && (b.content?.paragraphs?.length ?? 0) > 0);
      return s && head && head.content.paragraphs.length === s.paras.length;
    });
    check(`${name}: every placed story keeps all its paragraphs`, full);
    const lead = stories[0];
    const leadBlocks = pg.blocks.filter((b) => b.articleId === lead.id && !b.isHidden);
    const img = leadBlocks.find((b) => b.type === 'IMAGE');
    const frames = leadBlocks.filter((b) => b.type === 'TEXT_FLOW');
    if (expect.underPhoto) {
      const beside = frames.find((f) => img && f.xMm >= img.xMm + img.widthMm - 0.5);
      const under = frames.find((f) => img && f.yMm >= img.yMm + img.heightMm - 0.5 && f.widthMm > img.widthMm);
      // A lead short enough to fit beside its photo needs no text under it (the blank-space check covers the rest).
      const besideAll = beside && img && beside.yMm + beside.heightMm >= img.yMm + img.heightMm - 1;
      check(`${name}: lead text beside the photo and across the full width under it (or fully beside it)`, Boolean(beside && (under || besideAll)), frames.map((f) => `${f.name} ${f.xMm.toFixed(0)},${f.yMm.toFixed(0)} ${f.widthMm.toFixed(0)}×${f.heightMm.toFixed(0)}`).join(' | '));
    }
    if (img && lead.photoAspect) {
      // The photo is set at the design's photo frame (cropped to fill it, never stretched).
      const design = (await call(`/newspapers/${issue.id}/pages/1/compose-pool`, { token: sa })).json.design ?? [];
      const frame = design.find((d) => d.name === img.name);
      const fitMode = img.content?.props?.imageFit;
      const natural = img.widthMm * lead.photoAspect;
      const ok = frame && Math.abs(img.widthMm - frame.widthMm) < 1 && Math.abs(img.heightMm - frame.heightMm) < 1 && (fitMode === 'smart' || (fitMode === 'fit' && Math.abs(img.heightMm - natural) < 0.6));
      check(`${name}: lead photo fills the design's photo frame (${fitMode}), not stretched`, Boolean(ok), `${img.widthMm.toFixed(1)}×${img.heightMm.toFixed(1)} frame ${frame ? `${frame.widthMm.toFixed(1)}×${frame.heightMm.toFixed(1)}` : '?'}`);
    }
    // Blank space: in each column, how much of the story area (under the masthead, above the advert) is used.
    const top = Math.min(...pg.blocks.filter((b) => b.content?.slot?.group && !b.isHidden && b.content.slot.kind !== 'ad').map((b) => b.yMm));
    const adTop = Math.min(...pg.blocks.filter((b) => b.type === 'AD_ZONE').map((b) => b.yMm));
    const used = [];
    const ncol = pg.page.grid?.columns ?? 4;
    for (let c = 0; c < ncol; c++) {
      const pitch = (pg.page.widthMm - 20 + (pg.page.grid?.gutterMm ?? 4)) / ncol; // column + gutter on this page size
      const x = 10 + c * pitch + pitch / 2;
      const ys = visible.filter((b) => b.xMm <= x && b.xMm + b.widthMm >= x && (b.content?.slot?.group || b.content?.props?.composeFiller)).map((b) => b.yMm + b.heightMm);
      used.push(Math.max(top, ...ys));
    }
    const blank = used.map((u) => Math.max(0, adTop - 3 - u));
    if (expect.maxBlankMm !== undefined) check(`${name}: little blank space at the foot of the columns (max ${expect.maxBlankMm} mm)`, Math.max(...blank) <= expect.maxBlankMm, blank.map((b) => b.toFixed(0)).join(', ') + ' mm');
    if (expect.notes) check(`${name}: ${expect.notes.label}`, expect.notes.re.test(statusText), statusText.slice(0, 240));
    // Composing again changes nothing (stable).
    await page.getByTestId('compose-page').click();
    await page.locator('[data-testid="designer-status"]').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    await page.locator('[data-testid="designer-status"]').waitFor({ timeout: 120000 });
    await page.getByText('All changes saved').waitFor({ timeout: 60000 });
    const again = await page.locator('[data-testid="designer-status"]').innerText();
    check(`${name}: composing again changes nothing`, /already composed/.test(again), again.slice(0, 200));
    if (process.env.COMPOSE_DEBUG) fs.writeFileSync(path.join(OUT, `debug-${name[0]}-log.txt`), debugLog.splice(0).join('\n'));
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    await page.locator('.border.border-border.bg-white').first().screenshot({ path: path.join(OUT, `${slug}-designer.png`) }).catch(() => page.screenshot({ path: path.join(OUT, `${slug}-designer.png`), fullPage: true }));
    // PDF: the print engine lays the page out again; preflight reports any overset there.
    const pf = await call(`/newspapers/${issue.id}/preflight`, { method: 'POST', token: sa });
    const items = pf.json?.results?.items ?? [];
    const p1over = items.filter((i) => i.code === 'PRINT-NO-OVERFLOW' && i.page === 1);
    if (!expect.leadContinues) check(`${name}: PDF (print engine) has no overset text on page 1 — matches the editor`, pf.status === 201 && p1over.length === 0, `${pf.status} ${JSON.stringify(p1over.length ? p1over : pf.json).slice(0, 400)}`);
    const exR = await call(`/newspapers/${issue.id}/exports`, { token: sa });
    const ex = Array.isArray(exR.json) ? exR.json : (console.log(`exports: ${exR.status} ${JSON.stringify(exR.json).slice(0, 300)}`), []);
    const proof = ex.find((e) => e.kind === 'PROOF' && e.status === 'SUCCEEDED');
    if (proof) {
      const dl = await call(`/exports/${proof.id}/download`, { token: sa });
      const pdfPath = path.join(OUT, `${slug}.pdf`);
      fs.writeFileSync(pdfPath, dl.buf);
      check(`${name}: PDF exported`, dl.buf.subarray(0, 5).toString() === '%PDF-');
      try { execFileSync('qlmanage', ['-t', '-s', '1800', '-o', OUT, pdfPath], { stdio: 'ignore' }); } catch {}
    } else check(`${name}: PDF exported`, false, JSON.stringify(ex).slice(0, 200));
    if (name.startsWith('1')) {
      await page.getByTestId('add-folio').click();
      await page.getByText('All changes saved').waitFor({ timeout: 60000 });
      const withFolio = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json;
      check('“+ Folio” adds a folio strip to the page', withFolio.blocks.some((b) => b.type === 'FOLIO' && !b.isHidden));
      const clean = await call(`/newspapers/${issue.id}/exports`, { method: 'POST', token: sa, body: { kind: 'PROOF', cropMarks: false, watermark: false } });
      const cdl = clean.json?.id ? await call(`/exports/${clean.json.id}/download`, { token: sa }) : null;
      check('Super Admin can export a PDF without the “PROOF — NOT FOR PRINT” watermark', clean.status === 201 && clean.json.settings?.watermark === false && cdl?.buf.subarray(0, 5).toString() === '%PDF-', JSON.stringify(clean.json).slice(0, 200));
      if (cdl) {
        fs.writeFileSync(path.join(OUT, `${slug}-clean.pdf`), cdl.buf);
        try { execFileSync('qlmanage', ['-t', '-s', '1800', '-o', OUT, path.join(OUT, `${slug}-clean.pdf`)], { stdio: 'ignore' }); } catch {}
      }
      // In the admin, as the publisher does it: make the clean PDF, then download it — twice (a repeat download must work too).
      await page.goto(`${ADMIN}/issues/${issue.id}`);
      await page.getByTestId('clean-pdf').click();
      await page.getByText(/PDF without watermark ready/).waitFor({ timeout: 180000 });
      const btn = page.getByRole('button', { name: 'Download PDF (no watermark)' }).first();
      let uiOk = true;
      for (let i = 0; i < 2; i++) {
        const d = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), btn.click()]).then(([x]) => x).catch(() => null);
        const f = d ? await d.path().catch(() => null) : null;
        const head = f ? fs.readFileSync(f).subarray(0, 5).toString() : '';
        if (head !== '%PDF-' || !/-clean\.pdf$/.test(d?.suggestedFilename() ?? '')) uiOk = false;
      }
      check('admin “Download PDF (no watermark)” button downloads the file (also when clicked again)', uiOk);
      // A problem's “Show on page” link opens the designer with that block selected.
      const target = (await call(`/newspapers/${issue.id}/pages/1`, { token: sa })).json.blocks.find((b) => b.type === 'TEXT_FLOW' && !b.isHidden);
      await page.goto(`${ADMIN}/issues/${issue.id}/pages/1?block=${encodeURIComponent(target.name)}`);
      const shown = await page.getByText(`Showing “${target.name}”`).waitFor({ timeout: 60000 }).then(() => true).catch(() => false);
      const inspected = shown && (await page.locator('aside[aria-label="Inspector"]').innerText().catch(() => '')).includes(target.name);
      check('“Show on page” link: the designer opens with the problem block selected', shown && inspected, target.name);
    }
    return { issue, pg };
  }
  const aspect = (m) => m.heightPx / m.widthPx;
  const withAspect = (s, m) => ({ ...s, photoAspect: m ? aspect(m) : null });

  // 1. Long lead with a small photo + a mix of stories.
  let s1 = [withAspect(await story('en', 'Civic body passes revised budget after marathon debate; roads and drains get more funds', repeat(EN, 22), small, true), small), await story('en', 'Ward office opens in Andheri East to clear pending complaints', repeat(EN, 4), wide), await story('en', 'Water supply cut in island city on Tuesday for pipeline repairs', repeat(EN, 3), null), await story('en', 'Markets close higher on strong bank results', repeat(EN, 5), portrait), await story('en', 'New bus routes for the eastern suburbs from Monday', repeat(EN, 3), null), await story('en', 'Library extends hours during examination season', repeat(EN, 2), null)];
  let r = await scenario('1 Long lead, small photo', 'en', s1, { underPhoto: true, minStories: 1, // the long lead fills the 10 × 15 in page
    maxBlankMm: 25 });
  await cleanup(r.issue, s1);

  // 2. Long lead with a large photo.
  s1 = [withAspect(await story('en', 'Metro line opens to commuters after years of delay', repeat(EN, 18), large, true), large), await story('en', 'Hospital adds fifty beds to its emergency ward', repeat(EN, 4), small), await story('en', 'Traffic diversions announced for the weekend marathon', repeat(EN, 3), null), await story('en', 'Schools to reopen after the winter break on January 4', repeat(EN, 2), null), await story('en', 'Police launch helpline for senior citizens', repeat(EN, 3), wide)];
  r = await scenario('2 Long lead, large photo', 'en', s1, { underPhoto: true, minStories: 2, maxBlankMm: 25 });
  await cleanup(r.issue, s1);

  // 3. Short lead: substantial room remains and is filled with more stories.
  s1 = [withAspect(await story('en', 'Ward office opens in Andheri East', repeat(EN, 2), small, true), small), ...(await Promise.all([[5, wide], [3, null], [4, portrait], [2, null], [3, null], [4, small], [2, null]].map(([n, m], i) => story('en', `City story ${i + 1}: ${['Bus depot to get electric chargers', 'Lake levels rise after rain', 'Night market to return to Colaba', 'Bridge repair finished ahead of schedule', 'New fire station for Powai', 'Heritage walk draws hundreds', 'Cycle lanes planned along the seafront'][i]}`, repeat(EN.slice(i % 4), n), m))))];
  // A one-column space may end early when every remaining story is too long for it (never cut).
  r = await scenario('3 Short lead, room filled with more stories', 'en', s1, { minStories: 4 /* the masthead banner takes more of the front page */, maxBlankMm: 25 });
  await cleanup(r.issue, s1);

  // 4. Many stories, multiple on the page, page completely filled.
  s1 = [withAspect(await story('en', 'State announces relief package for drought-hit districts', repeat(EN, 10), wide, true), wide), ...(await Promise.all(Array.from({ length: 10 }, (_, i) => story('en', `Brief ${i + 1}: ${['Toll plaza timings change', 'University results declared', 'Power cut in Thane on Sunday', 'New ration cards issued', 'Railway block on harbour line', 'Vaccination camp in Dharavi', 'Footpath work begins in Dadar', 'Book fair opens at Azad Maidan', 'Ferry service resumes', 'Clean-up drive at Juhu beach'][i]}`, repeat(EN.slice(i % 5), 2 + (i % 3)), i % 3 === 0 ? small : null))))];
  r = await scenario('4 Many stories fill the page', 'en', s1, { minStories: 4, maxBlankMm: 25 });
  if (r.issue) {
    section('Deleting the advertisement space (designer)');
    const ad = r.pg.blocks.find((b) => b.type === 'AD_ZONE');
    const adTop = ad.yMm;
    await page.goto(`${ADMIN}/issues/${r.issue.id}/pages/1`);
    await page.locator('[data-block="masthead"]').waitFor({ timeout: 60000 });
    await page.getByText('All changes saved').waitFor({ timeout: 60000 });
    await page.locator(`[data-block="${ad.name}"]`).click({ force: true });
    const del = page.getByTestId('delete-block');
    check('an advertisement space offers “Delete advertisement space”', (await del.innerText().catch(() => '')) === 'Delete advertisement space');
    page.once('dialog', (dlg) => dlg.accept());
    await del.click();
    await page.waitForTimeout(1500);
    await page.getByText('All changes saved').waitFor({ timeout: 120000 });
    await page.waitForTimeout(2500);
    const after = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
    check('the advertisement space is gone', !after.blocks.some((b) => b.id === ad.id));
    const storyBottom = Math.max(...after.blocks.filter((b) => b.content?.slot?.group && !b.isHidden && b.content.slot.kind !== 'ad').map((b) => b.yMm + b.heightMm));
    // Stories take the freed room; a gap no story fits gets the paper's own house ad (never left blank).
    const usedBottom = Math.max(storyBottom, ...after.blocks.filter((b) => b.type === 'AD_ZONE' && b.content?.props?.composeFiller).map((b) => b.yMm + b.heightMm));
    check('the page is composed again and the freed room is used (stories, or the house ad in a gap)', usedBottom > adTop + 20, `stories end at ${storyBottom.toFixed(0)} mm, ad space began at ${adTop.toFixed(0)} mm`);
    const pre = (await call(`/newspapers/${r.issue.id}/preflight`, { method: 'POST', token: sa })).json;
    check('no overset or overlapping text after the change', !JSON.stringify(pre ?? {}).match(/PRINT-NO-OVERFLOW|OVERLAP/), JSON.stringify(pre).slice(0, 300));
    await page.screenshot({ path: path.join(OUT, '4b-ad-space-deleted.png'), fullPage: true });

    section('Changing the page to 5 columns in Page settings');
    const beforeCols = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
    const storiesBefore = new Set(beforeCols.blocks.filter((b) => b.articleId).map((b) => b.articleId));
    await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await page.keyboard.press('Escape');
    const form = page.getByTestId('page-settings');
    await form.locator('input[name=columns]').fill('5');
    await form.getByRole('button', { name: 'Save page settings' }).click();
    await page.getByText(/the page is now 5 columns/).waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.getByText('All changes saved').waitFor({ timeout: 120000 });
    await page.waitForTimeout(2500);
    const five = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
    const g5 = five.page.grid;
    const P = (five.page.widthMm - g5.margins.left - g5.margins.right + g5.gutterMm) / 5;
    const onGrid = (x) => { const f = (x - g5.margins.left) / P; return Math.abs(f - Math.round(f)) * P < 0.6; };
    const off = five.blocks.filter((b) => !b.isHidden && b.xMm >= g5.margins.left - 0.5 && b.xMm + b.widthMm <= five.page.widthMm - g5.margins.right + 0.5 && b.type !== 'RULE' && (!onGrid(b.xMm) || !onGrid(b.xMm + b.widthMm + g5.gutterMm)));
    check('the page grid is 5 columns', g5.columns === 5);
    check('every element sits on the 5 columns', off.length === 0, off.map((b) => `${b.name} ${b.xMm}+${b.widthMm}`).join('; '));
    const storiesAfter = new Set(five.blocks.filter((b) => b.articleId).map((b) => b.articleId));
    const leadId = beforeCols.blocks.find((b) => b.content?.slot?.kind === 'lead' && b.articleId)?.articleId;
    // Auto mode composes the page again on the new columns: the lead stays; other stories may change to what fits best.
    check('the lead story is still on the page, and the page still has its stories', (!leadId || storiesAfter.has(leadId)) && storiesAfter.size >= Math.min(2, storiesBefore.size), `${storiesBefore.size} → ${storiesAfter.size}`);
    const pre5 = (await call(`/newspapers/${r.issue.id}/preflight`, { method: 'POST', token: sa })).json;
    // Stories are kept and never squeezed (publisher's rule): on fewer/narrower columns a story may run over —
    // that is reported as lines that do not fit. Nothing may ever overlap.
    const errs5 = (pre5?.results?.items ?? []).filter((i) => i.level === 'error' && i.code !== 'REGISTRATION_UNVERIFIED'); // the test publication is never verified
    check('no overlapping elements on the 5 columns; anything too long is reported as lines that do not fit', errs5.every((i) => i.code === 'PRINT-NO-OVERFLOW') && !errs5.some((i) => /overlap/i.test(i.message)), errs5.map((i) => `${i.code}: ${i.message}`).join(' | ').slice(0, 400));
    await page.screenshot({ path: path.join(OUT, '4c-five-columns.png'), fullPage: true });

    section('Fill columns (designer)');
    await page.getByTestId('fill-columns-open').click();
    const panel = page.getByTestId('fill-columns');
    // Column 1 is chosen by default: switch to column 2 only, colour, whole column.
    await panel.getByTestId('fill-col-1').uncheck({ force: true });
    await panel.getByTestId('fill-col-2').check({ force: true });
    await panel.getByTestId('fill-kind').selectOption('colour');
    await panel.getByTestId('fill-range').selectOption('whole');
    await panel.getByTestId('fill-make').click();
    await page.getByText(/Colour added in column 2/).waitFor({ timeout: 30000 });
    await page.getByText('All changes saved').waitFor({ timeout: 60000 });
    let fc = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
    const g5b = fc.page.grid, Pc = (fc.page.widthMm - g5b.margins.left - g5b.margins.right + g5b.gutterMm) / g5b.columns;
    const colour = fc.blocks.find((b) => b.type === 'BOX' && b.name.startsWith('colour-col2'));
    check('a colour fills exactly column 2, top to bottom, behind the page', colour && Math.abs(colour.xMm - (g5b.margins.left + Pc)) < 0.1 && Math.abs(colour.widthMm - (Pc - g5b.gutterMm)) < 0.1 && Math.abs(colour.yMm - g5b.margins.top) < 0.1 && colour.zIndex === -5, JSON.stringify(colour && { x: colour.xMm, w: colour.widthMm, y: colour.yMm, z: colour.zIndex }));
    const bg = await page.locator(`[data-block="${colour?.name}"] > div`).evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => '');
    check('…and is drawn in its colour', /rgb\(243, 231, 201\)/.test(bg), bg);
    // …and is really visible (not hidden behind the white page): sample the pixel in an empty part of column 2.
    const seen = await page.evaluate((nm) => {
      const el = document.querySelector(`[data-block="${nm}"]`);
      if (!el) return 'missing';
      const r = el.getBoundingClientRect();
      // Where nothing else is on top, the colour block itself must be hit, never the white page sheet behind it.
      let sheet = 0, own = 0;
      for (let y = r.top + 2; y < r.bottom; y += 4) {
        const top = document.elementFromPoint(r.left + r.width / 2, y);
        if (top === el.parentElement) sheet++;
        else if (top && (top === el || el.contains(top))) own++;
      }
      return sheet ? `hidden behind the page (${sheet})` : own ? 'visible' : 'covered by other elements';
    }, colour?.name);
    check('…and can be seen on the page (not hidden behind it)', seen === 'visible', seen);
    await panel.getByTestId('fill-col-2').uncheck({ force: true });
    await panel.getByTestId('fill-col-3').check({ force: true });
    await panel.getByTestId('fill-col-4').check({ force: true });
    await panel.getByTestId('fill-kind').selectOption('headline');
    await panel.getByTestId('fill-range').selectOption('custom');
    await panel.getByRole('spinbutton', { name: 'From (mm)' }).fill('100');
    await panel.getByRole('spinbutton', { name: 'To (mm)' }).fill('120');
    await panel.getByTestId('fill-make').click();
    await page.getByText(/Headline added in columns 3–4/).waitFor({ timeout: 30000 });
    await page.getByText('All changes saved').waitFor({ timeout: 60000 });
    fc = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
    const hl = fc.blocks.find((b) => b.type === 'HEADLINE' && b.name.startsWith('headline-col34'));
    check('a headline spans exactly columns 3–4 from 100 to 120 mm', hl && Math.abs(hl.xMm - (g5b.margins.left + 2 * Pc)) < 0.1 && Math.abs(hl.widthMm - (2 * Pc - g5b.gutterMm)) < 0.1 && Math.abs(hl.yMm - 100) < 0.1 && Math.abs(hl.heightMm - 20) < 0.1, JSON.stringify(hl && { x: hl.xMm, w: hl.widthMm, y: hl.yMm, h: hl.heightMm }));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await page.waitForTimeout(1500);
    await page.getByText('All changes saved').waitFor({ timeout: 60000 });
    fc = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
    check('undo removes what Fill columns added', !fc.blocks.some((b) => b.name.startsWith('headline-col34')));
    await page.screenshot({ path: path.join(OUT, '4d-fill-columns.png'), fullPage: true });

    section('A story placed by the editor never vanishes (too long for its space)');
    {
      const pgB = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
      // A space that is not the lead, and a story far too long for it.
      const sp = pgB.blocks.find((b) => b.type === 'TEXT_FLOW' && b.content?.slot?.group && b.content.slot.kind !== 'lead' && !b.isHidden)?.content.slot.group;
      const longOne = await story('en', 'Editor placed this very long story', repeat(EN, 40), null);
      const pl = await call(`/newspapers/${r.issue.id}/pages/1/place`, { method: 'POST', token: sa, body: { group: sp, articleId: longOne.id, expectedRevision: pgB.page.revision } });
      check('the long story is placed in a lower space', pl.status < 300 && Boolean(sp), `${pl.status} ${sp}`);
      await page.goto(`${ADMIN}/issues/${r.issue.id}/pages/1`);
      await page.locator('[data-block="masthead"]').waitFor({ timeout: 60000 });
      await page.getByTestId('compose-page').click();
      await page.waitForTimeout(1500);
      await page.getByText('All changes saved').waitFor({ timeout: 120000 });
      await page.waitForTimeout(2000);
      const after = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
      const its = after.blocks.filter((b) => b.articleId === longOne.id);
      check('after “Compose page” the editor’s story is still on the page (never taken off)', its.length > 0, JSON.stringify(after.blocks.filter((b) => b.articleId).map((b) => b.content?.slot?.group)));
      const txt = its.find((b) => b.type === 'TEXT_FLOW' && (b.content?.paragraphs?.length ?? 0) > 0);
      check('…at the design text size (9.5 pt)', txt?.style?.text?.fontSizePt === 9.5, JSON.stringify(txt?.style?.text?.fontSizePt));
      check('…and the lines that do not fit are shown', (await page.locator('[data-testid="overset-tag"]').count()) > 0);
      await call(`/articles/${longOne.id}`, { method: 'DELETE', token: sa });
    }

    section('Masthead: the publisher’s banner on the front page');
    {
      const bannerCheck = async (label) => {
        await page.locator('[data-block="masthead"] [data-testid="masthead-banner"] img').waitFor({ timeout: 30000 });
        await page.waitForFunction(() => { const i = document.querySelector('[data-block="masthead"] [data-testid="masthead-banner"] img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 30000 });
        const m = await page.locator('[data-block="masthead"] [data-testid="masthead-banner"] img').evaluate((i) => { const r = i.getBoundingClientRect(); const mb = i.closest('[data-block]').getBoundingClientRect(); return { nw: i.naturalWidth, nh: i.naturalHeight, w: r.width, h: r.height, mw: mb.width, fit: getComputedStyle(i).objectFit }; });
        const geo = (await call(`/newspapers/${(await page.url()).split('/issues/')[1].split('/')[0]}/pages/1`, { token: sa })).json.blocks.find((x) => x.type === 'MASTHEAD');
      check(`${label}: masthead at X 10, Y 12, 234 mm wide; banner 234 × 77.84 mm + 7 mm date bar`, geo && geo.xMm === 10 && geo.yMm === 12 && geo.widthMm === 234 && Math.abs(geo.heightMm - (77.84 + 7 + 1.5)) < 0.02, JSON.stringify(geo && { x: geo.xMm, y: geo.yMm, w: geo.widthMm, h: geo.heightMm }));
      check(`${label}: the banner fills the masthead width at its natural shape (never stretched)`, m.nw === 1900 && m.fit === 'contain' && Math.abs(m.w - m.mw) < 2 && Math.abs(m.w / m.h - 1900 / 632) < 0.03, JSON.stringify(m)); // full width at its true shape
        const strip = await page.locator('[data-block="masthead"] [data-testid="masthead-banner"] > div').innerText();
        check(`${label}: the strip under it carries issue, date and pages`, /Issue \d+/.test(strip) && /Pages \d+/.test(strip) && /December 2026/.test(strip), strip.replace(/\s+/g, ' '));
      };
      await page.goto(`${ADMIN}/issues/${r.issue.id}/pages/1`);
      await page.locator('[data-block="masthead"]').waitFor({ timeout: 60000 });
      await bannerCheck('Kalash');
      const pg1 = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
      const mh = pg1.blocks.find((b) => b.type === 'MASTHEAD');
      const below = pg1.blocks.filter((b) => b.id !== mh.id && !b.isHidden && !(b.type === 'BOX' && b.content?.props?.background) && b.yMm < mh.yMm + mh.heightMm - 0.5 && b.yMm + b.heightMm > mh.yMm + 0.5 && b.xMm < mh.xMm + mh.widthMm && b.xMm + b.widthMm > mh.xMm);
      check('nothing on the page sits under the taller masthead', below.length === 0, below.map((b) => b.name).join(','));
      await page.getByLabel('Zoom').selectOption('1');
      await page.waitForTimeout(800);
      await page.locator('[data-block="masthead"]').screenshot({ path: path.join(OUT, '4f-masthead-banner.png') });
      await page.getByLabel('Zoom').selectOption('0.7');
      await page.locator('[data-testid="guides"], input[type=checkbox]').first().evaluate(() => {});
      await page.waitForTimeout(800);
      await page.locator('.border.border-border.bg-white').first().screenshot({ path: path.join(OUT, '4f-front-page.png') }).catch(() => {});
      const off = (await call('/templates', { token: sa })).json.find((x) => x.familyKey === 'TT-REF-001');
      if (off) {
        const oi = (await call('/newspapers', { method: 'POST', token: sa, body: { publicationId: en.id, editionId: ed.id, issueDate: '2026-12-16', periodEnd: '2026-12-31', templateId: off.id, pageCount: 4, issueNumber: 77 } })).json;
        await page.goto(`${ADMIN}/issues/${oi.id}/pages/1`);
        await page.locator('[data-block="masthead"]').waitFor({ timeout: 60000 });
        await bannerCheck('Official design');
        await page.goto(`${ADMIN}/issues/${oi.id}`);
        await page.getByTestId('masthead-banner').click();
        await page.getByText(/already has the masthead banner/).waitFor({ timeout: 30000 });
        check('“Use the masthead banner on page 1” on an issue that already has it changes nothing', true);
        await call(`/delete/issue/${oi.id}`, { method: 'DELETE', token: sa });
      }
    }

    section('Icons and copy / paste (designer)');
    {
      await page.goto(`${ADMIN}/issues/${r.issue.id}/pages/1`);
      await page.locator('[data-block="masthead"]').waitFor({ timeout: 60000 });
      await page.getByText('All changes saved').waitFor({ timeout: 60000 });
      await page.getByTestId('icon-open').click();
      const ip = page.getByTestId('icon-picker');
      await ip.getByTestId('icon-whatsapp').click();
      await ip.getByTestId('icon-label').fill('+91 98765 43210');
      await ip.getByTestId('icon-size').selectOption('10');
      await ip.getByTestId('icon-add').click();
      await page.getByText(/WhatsApp icon added/).waitFor({ timeout: 30000 });
      await page.getByText('All changes saved').waitFor({ timeout: 60000 });
      let p1i = (await call(`/newspapers/${r.issue.id}/pages/1`, { token: sa })).json;
      const ic = p1i.blocks.find((b) => b.type === 'BOX' && b.content?.props?.icon === 'whatsapp');
      check('a WhatsApp icon with its number is added (10 mm high)', ic && ic.heightMm === 10 && ic.content.props.label === '+91 98765 43210', JSON.stringify(ic && { h: ic.heightMm, w: ic.widthMm, props: ic.content.props }));
      const drawn = await page.locator(`[data-block="${ic?.name}"] svg path`).count();
      const lbl = await page.locator(`[data-block="${ic?.name}"]`).innerText().catch(() => '');
      check('…drawn as a vector icon with the text beside it', drawn === 1 && lbl.includes('98765'), `${drawn} path · ${lbl}`);
      // Copy it, paste on page 2.
      await page.locator(`[data-block="${ic.name}"]`).click({ force: true });
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c');
      await page.getByText(/Copied “/).waitFor({ timeout: 10000 });
      await page.goto(`${ADMIN}/issues/${r.issue.id}/pages/2`);
      await page.getByText('All changes saved').waitFor({ timeout: 60000 });
      await page.evaluate(() => window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: new DataTransfer() })));
      await page.getByText(/Pasted “/).waitFor({ timeout: 30000 });
      await page.getByText('All changes saved').waitFor({ timeout: 60000 });
      const p2i = (await call(`/newspapers/${r.issue.id}/pages/2`, { token: sa })).json;
      const pasted = p2i.blocks.find((b) => b.type === 'BOX' && b.content?.props?.icon === 'whatsapp');
      check('copy on page 1, paste on page 2: the same icon, size and text', pasted && pasted.heightMm === 10 && pasted.content.props.label === '+91 98765 43210' && pasted.name.includes('copy'), JSON.stringify(pasted && { name: pasted.name, h: pasted.heightMm }));
      // An image copied from elsewhere (clipboard) is pasted onto the page.
      const png = (await sharp({ create: { width: 600, height: 400, channels: 3, background: '#3b5998' } }).png().toBuffer()).toString('base64');
      await page.evaluate((b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], 'logo.png', { type: 'image/png' }));
        window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt }));
      }, png);
      await page.getByText(/Image pasted/).waitFor({ timeout: 60000 });
      await page.getByText('All changes saved').waitFor({ timeout: 60000 });
      const p2j = (await call(`/newspapers/${r.issue.id}/pages/2`, { token: sa })).json;
      const img = p2j.blocks.find((b) => b.type === 'IMAGE' && b.name.startsWith('pasted-image'));
      check('an image pasted from the clipboard lands on the page (and in the media library)', img && img.media?.id && Math.abs(img.heightMm / img.widthMm - 400 / 600) < 0.02, JSON.stringify(img && { w: img.widthMm, h: img.heightMm, media: Boolean(img.media) }));
      await page.screenshot({ path: path.join(OUT, '4e-icons-paste.png'), fullPage: true });
    }
  }
  await cleanup(r.issue, s1);

  // 5. Nothing else fits: only very long stories remain — none is cut.
  s1 = [withAspect(await story('en', 'Civic body passes revised budget after marathon debate', repeat(EN, 16), small, true), small), await story('en', 'Very long investigation part one', repeat(EN, 70), null), await story('en', 'Very long investigation part two', repeat(EN, 80), wide)];
  r = await scenario('5 Nothing else fits — never cut', 'en', s1, { minStories: 1, notes: { label: 'the empty space is explained (no story fits completely)', re: /No remaining story fits completely|not needed|joined/ } });
  await cleanup(r.issue, s1);

  // 6. A lead longer than the whole page: reported for continuation (never dropped).
  s1 = [withAspect(await story('en', 'The full text of the commission report', repeat(EN, 150), small, true), small)];
  r = await scenario('6 Lead longer than the page', 'en', s1, { minStories: 1, leadContinues: true });
  await cleanup(r.issue, s1);

  // 7. Hindi (Devanagari measured by the browser).
  s1 = [withAspect(await story('hi', 'लंबी बहस के बाद नगर निगम का संशोधित बजट पास, सड़कों और नालों को ज़्यादा पैसा', repeat(HI, 18), small, true), small), await story('hi', 'अंधेरी पूर्व में नया वार्ड कार्यालय खुला', repeat(HI, 4), wide), await story('hi', 'मंगलवार को शहर में पानी की आपूर्ति बंद रहेगी', repeat(HI, 3), null), await story('hi', 'पूर्वी उपनगरों के लिए नए बस मार्ग', repeat(HI, 3), null)];
  r = await scenario('7 Hindi front page', 'hi', s1, { underPhoto: true, minStories: 2, maxBlankMm: 25 });
  await cleanup(r.issue, s1);

  async function cleanup(issue, stories) {
    if (!issue) return;
    await call(`/delete/issue/${issue.id}`, { method: 'DELETE', token: sa });
    for (const s of stories) await call(`/articles/${s.id}`, { method: 'DELETE', token: sa });
  }
  await browser.close();
  console.log(`\nScreenshots and PDFs: ${OUT}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
