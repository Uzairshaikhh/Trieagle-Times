/**
 * Phase 6: the text-layout engine in real Chromium.
 * Proves that what the DomMeasurer predicts is exactly what the browser renders when the
 * flowed runs are set column by column (the designer and the print renderer do this).
 *
 *   node tests/e2e/layout-engine.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { chromium } = require('playwright-core');
const esbuild = require('esbuild');
const ROOT = path.resolve(__dirname, '../..');
const NM = path.join(ROOT, 'node_modules');

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-layout-'));
  await esbuild.build({ entryPoints: [path.join(ROOT, 'packages/layout-engine/src/index.ts')], bundle: true, format: 'iife', globalName: 'TTLayout', outfile: path.join(dir, 'engine.js'), target: 'chrome120', logLevel: 'error' });
  const font = (p) => 'file://' + path.join(NM, p);
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:'Source Serif 4';src:url(${font('@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2')}) format('woff2');font-weight:200 900}
@font-face{font-family:'Noto Serif Devanagari';src:url(${font('@fontsource-variable/noto-serif-devanagari/files/noto-serif-devanagari-devanagari-wght-normal.woff2')}) format('woff2');font-weight:100 900;unicode-range:U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20A8,U+20B9,U+25CC,U+A830-A839,U+A8E0-A8FF}
@font-face{font-family:'Noto Serif Devanagari';src:url(${font('@fontsource-variable/noto-serif-devanagari/files/noto-serif-devanagari-latin-wght-normal.woff2')}) format('woff2');font-weight:100 900;unicode-range:U+0000-00FF,U+2000-206F}
body{margin:0}</style><script src="engine.js"></script></head><body><span style="font-family:'Source Serif 4'">a</span><span style="font-family:'Noto Serif Devanagari'">अ</span></body></html>`,
  );
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.join(dir, 'index.html'));
  await page.evaluate(() => document.fonts.ready);
  check('fonts loaded', await page.evaluate(() => document.fonts.check("12pt 'Source Serif 4'") && document.fonts.check("12pt 'Noto Serif Devanagari'", 'अ')));

  /** Flows the text, renders each column's runs, and compares rendered lines with the prediction. */
  const scenario = (args) =>
    page.evaluate((a) => {
      const { DomMeasurer, flowText, textCss, runCss, runText, cssText, dropCapCss, dropCapParts, paragraphStyle } = window.TTLayout;
      const m = new DomMeasurer(document);
      const r = flowText(a.paras, a.frames, a.style, m, { lang: a.lang, dropCap: a.dropCap });
      const lineHyphens = r.paragraphs.reduce((n, p) => n + m.lines(p.text, a.style, a.frames[0].widthMm / (a.frames[0].columns ?? 1), { lang: a.lang, indentFirst: false }).filter((l) => l.hyphenated).length, 0);
      m.dispose();
      const pxPerPt = 96 / 72;
      const report = [];
      for (const col of r.columns) {
        const box = document.createElement('div');
        box.lang = a.lang;
        box.style.cssText = `width:${col.widthMm}mm;position:absolute;left:0;top:0`;
        let predicted = 0;
        for (const run of col.runs) {
          const p = document.createElement('p');
          p.lang = a.lang;
          const ps = paragraphStyle(a.style, r.paragraphs[run.paragraph].kind);
          p.style.cssText = cssText({ ...textCss(ps, a.lang), ...runCss(ps, run) });
          const text = runText(r.paragraphs[run.paragraph].text, run);
          if (run.dropCap) {
            const { letter, rest } = dropCapParts(text);
            const cap = document.createElement('span');
            cap.style.cssText = cssText(dropCapCss(a.style, run.dropCap));
            cap.textContent = letter;
            p.append(cap, rest);
          } else p.textContent = text;
          box.appendChild(p);
          predicted += run.lineCount * a.style.leadingPt + run.spaceBeforePt;
        }
        document.body.appendChild(box);
        const renderedPt = box.getBoundingClientRect().height / pxPerPt;
        report.push({ predictedPt: predicted, renderedPt, lines: col.linesUsed, cap: col.lineCapacity });
        box.remove();
      }
      const placedChars = r.columns.flatMap((c) => c.runs).reduce((n, x) => n + (x.end - x.start), 0);
      const totalChars = r.paragraphs.reduce((n, p) => n + p.text.length, 0);
      const hyphens = lineHyphens;
      // Grapheme safety: every run boundary must be a grapheme boundary.
      const seg = new Intl.Segmenter(a.lang, { granularity: 'grapheme' });
      const safe = r.columns.flatMap((c) => c.runs).every((x) => {
        const b = new Set([...seg.segment(r.paragraphs[x.paragraph].text)].map((s) => s.index).concat(r.paragraphs[x.paragraph].text.length));
        return b.has(x.start) && b.has(x.end);
      });
      return { report, overflow: r.overflow, placedChars, totalChars, hyphens, safe, fill: r.fill, warnings: r.warnings };
    }, args);

  const EN_STYLE = { fontFamily: 'Source Serif 4', fontWeight: 400, fontSizePt: 9.5, leadingPt: 12, align: 'justify', firstLineIndentEm: 1, dropCapLines: 3 };
  const HI_STYLE = { fontFamily: 'Noto Serif Devanagari', fontWeight: 400, fontSizePt: 9.5, leadingPt: 13.5, align: 'justify', firstLineIndentEm: 1 };
  const EN_TEXT = [
    'Officials confirmed the decision on Thursday after a meeting that ran late into the evening, saying the changes would take effect from the first of next month across all districts of the state, including the newly formed municipal councils.',
    'The move follows weeks of consultation with residents, traders and civic groups, several of whom had raised concerns about the timeline and the cost of compliance for small businesses and neighbourhood establishments.',
    'A senior official said the department would publish detailed guidelines within a week and set up help desks in every ward office to answer questions from the public, with extended hours during the first fortnight.',
    'Opposition councillors criticised the administration for what they called an unnecessarily compressed implementation schedule, but welcomed the decision to waive penalties for the first three months.',
  ];
  const HI_TEXT = [
    'अधिकारियों ने गुरुवार देर शाम हुई बैठक के बाद फ़ैसले की पुष्टि की और कहा कि बदलाव अगले महीने की पहली तारीख़ से राज्य के सभी ज़िलों में लागू होंगे, जिनमें नवगठित नगर परिषदें भी शामिल हैं।',
    'यह क़दम निवासियों, व्यापारियों और नागरिक संगठनों के साथ कई हफ़्तों की बातचीत के बाद उठाया गया है, जिनमें से कई ने समय-सीमा और छोटे कारोबारों पर अनुपालन की लागत को लेकर चिंता जताई थी।',
    'एक वरिष्ठ अधिकारी ने बताया कि विभाग एक सप्ताह में विस्तृत दिशानिर्देश जारी करेगा और हर वार्ड कार्यालय में सहायता केंद्र बनाए जाएँगे, जहाँ पहले पखवाड़े में अतिरिक्त समय तक काम होगा।',
    'विपक्षी पार्षदों ने क्रियान्वयन की जल्दबाज़ी की आलोचना की, लेकिन पहले तीन महीनों के लिए जुर्माना माफ़ करने के फ़ैसले का स्वागत किया।',
  ];
  const para = (t) => t.map((text) => ({ text }));
  const frames = [
    { id: 'lead-text-1', widthMm: 88, heightMm: 40, columns: 2, gutterMm: 4 },
    { id: 'lead-text-2', widthMm: 88, heightMm: 40, columns: 2, gutterMm: 4 },
  ];
  const ok = (r) => r.report.every((c) => Math.abs(c.predictedPt - c.renderedPt) < 0.6);
  const show = (r) => r.report.map((c) => `${c.lines}/${c.cap}:${c.predictedPt.toFixed(1)}≈${c.renderedPt.toFixed(1)}`).join(' ');

  let r = await scenario({ paras: para(EN_TEXT), frames, style: EN_STYLE, lang: 'en' });
  check('EN: every column renders exactly the predicted number of lines', ok(r), show(r));
  check('EN: all text placed, nothing overflows in ample space', !r.overflow && r.placedChars <= r.totalChars && r.fill > 0.3, `fill ${r.fill.toFixed(2)}`);

  r = await scenario({ paras: para(EN_TEXT), frames, style: EN_STYLE, lang: 'en', dropCap: true });
  check('EN with drop cap: prediction matches rendering', ok(r), show(r));

  r = await scenario({ paras: para(EN_TEXT.concat(EN_TEXT)), frames: [{ id: 'narrow', widthMm: 30, heightMm: 60 }, { id: 'narrow2', widthMm: 30, heightMm: 60 }], style: EN_STYLE, lang: 'en' });
  check('EN narrow columns: automatic hyphenation happens and still matches', ok(r) && r.hyphens > 0, `${r.hyphens} hyphens; ${show(r)}`);
  check('EN narrow columns: surplus reported as overflow (not clipped)', r.overflow && r.overflow.words > 0, JSON.stringify(r.overflow));

  r = await scenario({ paras: [{ text: EN_TEXT[0] }, { text: 'What happens next for small traders and shops', kind: 'h' }, { text: EN_TEXT[1] }, { text: EN_TEXT[2], kind: 'quote' }, { text: EN_TEXT[3] }], frames, style: EN_STYLE, lang: 'en' });
  check('EN with sub-heading and quote: prediction matches rendering', ok(r), show(r));

  r = await scenario({ paras: para(HI_TEXT), frames, style: HI_STYLE, lang: 'hi' });
  check('HI: every column renders exactly the predicted number of lines', ok(r), show(r));
  check('HI: no Devanagari cluster split at a column break', r.safe);
  check('HI: no automatic hyphens in Hindi', r.hyphens === 0);

  r = await scenario({ paras: para(HI_TEXT.concat(HI_TEXT, HI_TEXT)), frames: [{ id: 'short', widthMm: 44, heightMm: 30 }], style: HI_STYLE, lang: 'hi' });
  check('HI overflow reported with word count', r.overflow && r.overflow.words > 50 && ok(r), JSON.stringify(r.overflow));

  const fit = await page.evaluate(() => {
    const { DomMeasurer, fitHeadline } = window.TTLayout;
    const m = new DomMeasurer(document);
    const style = { fontFamily: 'Source Serif 4', fontWeight: 700, fontSizePt: 54, leadingPt: 56, fit: { minSizePt: 40, maxSizePt: 66 } };
    const short = fitHeadline('Budget passed', style, { widthMm: 180, heightMm: 30 }, m, 'en');
    const long = fitHeadline('Civic body approves revised budget after a four-hour debate in the general body meeting', style, { widthMm: 180, heightMm: 70 }, m, 'en');
    const tooLong = fitHeadline('Civic body approves revised budget after a four-hour debate in the general body meeting on Friday evening as councillors clash', style, { widthMm: 120, heightMm: 25 }, m, 'en');
    const hi = fitHeadline('नगर निगम ने लंबी बहस के बाद संशोधित बजट को मंज़ूरी दी', { ...style, fontFamily: 'Noto Serif Devanagari', leadingPt: 64 }, { widthMm: 180, heightMm: 50 }, m, 'hi');
    m.dispose();
    return { short, long, tooLong, hi };
  });
  check('headline: short head set at the maximum size', fit.short.ok && fit.short.fontSizePt === 66, JSON.stringify(fit.short));
  check('headline: long head shrinks within limits', fit.long.ok && fit.long.fontSizePt < 66 && fit.long.fontSizePt >= 40, JSON.stringify(fit.long));
  check('headline: too long → overflow reported at the minimum size', !fit.tooLong.ok && fit.tooLong.fontSizePt === 40 && fit.tooLong.overflowLines > 0, JSON.stringify(fit.tooLong));
  check('headline: Hindi head fits', fit.hi.ok, JSON.stringify(fit.hi));

  const t0 = Date.now();
  await scenario({ paras: para(Array.from({ length: 10 }, () => EN_TEXT).flat()), frames: Array.from({ length: 6 }, (_, i) => ({ id: 'f' + i, widthMm: 88, heightMm: 120, columns: 2 })), style: EN_STYLE, lang: 'en' });
  const ms = Date.now() - t0;
  check('performance: a 1,600-word story flows in under a second', ms < 1000, `${ms} ms`);
  check('no page errors', errors.length === 0, errors.join(' | '));

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
