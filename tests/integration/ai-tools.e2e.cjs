/**
 * Free AI tools (publisher's brief, part 21/33). Built-in (no model): grammar, summaries, SEO.
 * Optional local models: translation drafts, caption ideas (Ollama-compatible) and transcription
 * (OpenAI-compatible Whisper server) — exercised against STAND-IN servers started by this test on
 * 127.0.0.1, so the whole pipeline (API, media worker, approval, website) is tested without
 * installing models. Real model quality is not what this test measures.
 * Needs API (:4000), web (:3000) and the media worker on a FRESHLY SEEDED database.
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
const W = 'http://localhost:3000';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token, form } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function wav(seconds = 2, rate = 44100) {
  const n = seconds * rate * 2;
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n / 2; i++) b.writeInt16LE(Math.round(Math.sin(i / 20) * 3000), 44 + i * 2);
  return b;
}

// ── Stand-in local model servers ──
const seen = { generate: [], asr: [] };
let asrFailures = 0;
const ollama = http.createServer((req, res) => {
  let data = '';
  req.on('data', (c) => (data += c));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'stand-in-text' }, { name: 'stand-in-vision' }] }));
    const b = JSON.parse(data || '{}');
    seen.generate.push(b);
    if (b.images) return res.end(JSON.stringify({ response: 'A crowded railway platform with passengers waiting beside a train\nPassengers board a train at a busy station' }));
    if (b.format === 'json') {
      const src = JSON.parse(b.prompt.slice(b.prompt.lastIndexOf('{"headline"')));
      if (src.headline.includes('SHORT')) return res.end(JSON.stringify({ response: JSON.stringify({ headline: 'छोटा', summary: '', paragraphs: [src.paragraphs[0]] }) }));
      const changeNumber = src.headline.includes('MISMATCH');
      const out = { headline: `हिंदी: ${src.headline}`, summary: 'हिंदी सारांश', paragraphs: src.paragraphs.map((p) => `अनुवाद: ${changeNumber ? p.replace('40', '45') : p}`) };
      return res.end(JSON.stringify({ response: JSON.stringify(out) }));
    }
    res.end(JSON.stringify({ response: 'Idea one for the story\nIdea two for the story\nIdea three for the story' }));
  });
});
const whisper = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'stand-in-whisper' }] }));
    const body = Buffer.concat(chunks);
    const at = body.indexOf('RIFF');
    const info = at >= 0 ? { channels: body.readUInt16LE(at + 22), rate: body.readUInt32LE(at + 24) } : null;
    const field = (name) => { const m = new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(body.toString('latin1')); return m?.[1]; };
    seen.asr.push({ info, language: field('language'), model: field('model'), format: field('response_format') });
    if (asrFailures > 0) { asrFailures--; res.statusCode = 500; return res.end(JSON.stringify({ error: 'model crashed' })); }
    res.end(JSON.stringify({ text: 'नमस्कार, यह शहर की ख़बरों का पॉडकास्ट है। आज झील किनारे की योजना पर बात करेंगे।', segments: [{ start: 0, end: 3.2, text: 'नमस्कार, यह शहर की ख़बरों का पॉडकास्ट है।' }, { start: 3.2, end: 6.9, text: 'आज झील किनारे की योजना पर बात करेंगे।' }] }));
  });
});

(async () => {
  await new Promise((r) => ollama.listen(11555, '127.0.0.1', r));
  await new Promise((r) => whisper.listen(11556, '127.0.0.1', r));
  let t = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: t })).json.secret;
  t = (await call('/auth/mfa/enable', { method: 'POST', token: t, body: { code: authenticator.generate(S) } })).json.accessToken;

  // ── Built in, no model ──
  const g = (await call('/assist/grammar', { method: 'POST', token: t, body: { language: 'en', headline: 'Railways add trains.', text: 'The the railway ministry said it would recieve more coaches.Officials could of added more. passengers welcomed the move ,but asked for more.' } })).json;
  const kinds = g.issues.map((i) => i.message).join(' | ');
  check('grammar: repeated word, misspelling, “could of”, missing/extra spaces, lowercase start, headline full stop', ['repeated', 'recieve', 'could of', 'space after', 'No space before', 'small letter', 'full stop'].every((k) => kinds.includes(k)), kinds);
  check('grammar: suggestions offered', g.issues.some((i) => i.suggestion === 'receive') && g.issues.some((i) => i.suggestion === 'could have'));
  const gh = (await call('/assist/grammar', { method: 'POST', token: t, body: { language: 'hi', headline: 'रेलवे चलाएगा ट्रेनें।', text: 'रेल मंत्रालय ने कहा कि ट्रेनें चलेंगी ।यात्री खुश हैं.' } })).json.issues.map((i) => i.message).join(' | ');
  check('grammar (Hindi): danda spacing, "." instead of "।", headline punctuation', gh.includes('पूर्ण विराम (।) से पहले') && gh.includes('के बाद स्पेस') && gh.includes('"।"') && gh.includes('शीर्षक'), gh);
  check('grammar: clean text has no issues', (await call('/assist/grammar', { method: 'POST', token: t, body: { language: 'en', headline: 'Railways to add 40 trains', text: 'The railway ministry said the trains would run in October. Bookings open next week.' } })).json.issues.length === 0);
  const story = 'The railway ministry said 40 additional trains would run on the busiest routes between October and November. Officials said the timetable was drawn up after analysing waiting lists from the last three years. Passenger groups welcomed the move but asked for more unreserved coaches. The weather was pleasant on Monday. Bookings for the additional trains open next week on the official app and at station counters.';
  const sm = (await call('/assist/summary', { method: 'POST', token: t, body: { language: 'en', text: story, sentences: 2 } })).json;
  check('summary: two sentences taken word for word from the story (nothing invented)', sm.sentences.length === 2 && sm.sentences.every((s) => story.includes(s)) && sm.sentences[0].startsWith('The railway ministry'), sm.summary);
  check('summary: the off-topic sentence is left out', !sm.summary.includes('weather'));
  const seo = (await call('/assist/seo', { method: 'POST', token: t, body: { language: 'en', headline: 'Railways to add 40 festive-season trains on the busiest routes across the country this year', text: story, hasImage: true, imageAlt: '', tagCount: 0 } })).json;
  check('SEO: score, failed checks with advice, suggested title ≤65 and description ≤158 characters', seo.score < 100 && seo.checks.some((c) => !c.ok && c.advice) && seo.suggestions.seoTitle.length <= 65 && seo.suggestions.seoDescription.length <= 158 && seo.suggestions.keywords.includes('trains'), JSON.stringify(seo.suggestions));
  check('writing aids need a signed-in editor', (await call('/assist/grammar', { method: 'POST', body: { language: 'en', headline: 'x', text: 'y' } })).status === 401);

  // ── Off by default; only local addresses ──
  check('local AI is off by default: translation refused politely', (await call('/assist/translate', { method: 'POST', token: t, body: { from: 'en', headline: 'Railways', paragraphs: ['Text'] } })).json?.code === 'AI_DISABLED');
  check('paid/external AI endpoints are refused', (await call('/settings/ai', { method: 'PUT', token: t, body: { enabled: true, endpoint: 'https://api.openai.com' } })).json?.code === 'NOT_LOCAL');
  check('external speech-to-text endpoints are refused', (await call('/settings/ai', { method: 'PUT', token: t, body: { transcription: { enabled: true, endpoint: 'https://api.example.com' } } })).json?.code === 'NOT_LOCAL');
  const saved = (await call('/settings/ai', { method: 'PUT', token: t, body: { enabled: true, endpoint: 'http://127.0.0.1:11555', model: 'stand-in-text', visionModel: 'stand-in-vision' } })).json;
  check('local model switched on; transcription still off (settings kept separately)', saved.enabled === true && saved.visionModel === 'stand-in-vision' && saved.transcription.enabled === false);
  const st = (await call('/settings/ai', { token: t })).json;
  check('status shows the model server connected', st.reachable === true && st.models.includes('stand-in-vision'));

  // ── Translation drafts ──
  const paras = ['The railway ministry said 40 additional trains would run.', 'Bookings open next week.'];
  const tr = (await call('/assist/translate', { method: 'POST', token: t, body: { from: 'en', headline: 'Railways to add 40 trains', summary: 'Bookings open next week.', paragraphs: paras } })).json;
  check('translation draft: Hindi headline and every paragraph, numbers kept, clear notice', tr.language === 'hi' && tr.paragraphs.length === 2 && tr.warnings.length === 0 && /DRAFT/.test(tr.notice), JSON.stringify(tr).slice(0, 160));
  const prompt = seen.generate.at(-1).prompt;
  check('the model is told to keep every name, number and quotation and add nothing', /keep every name, number, date, quotation/.test(prompt) && /add nothing/.test(prompt));
  const mm = (await call('/assist/translate', { method: 'POST', token: t, body: { from: 'en', headline: 'MISMATCH test', paragraphs: paras } })).json;
  check('a changed number is flagged', mm.warnings.some((w) => /numbers differ/.test(w)));
  check('an incomplete translation is refused', (await call('/assist/translate', { method: 'POST', token: t, body: { from: 'en', headline: 'SHORT test', paragraphs: paras } })).json?.code === 'AI_INCOMPLETE');

  // ── Caption ideas ──
  const fd = new FormData();
  fd.append('file', new Blob([await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#5a6b7c' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'platform.jpg');
  const photo = (await call('/media', { method: 'POST', token: t, form: fd })).json.media;
  const cap = (await call('/assist/caption', { method: 'POST', token: t, body: { mediaId: photo.id, language: 'en' } })).json;
  const vreq = seen.generate.at(-1);
  check('caption ideas: two suggestions from the vision model, with the photo sent', cap.suggestions?.length === 2 && vreq.model === 'stand-in-vision' && vreq.images?.[0]?.length > 1000, JSON.stringify(cap).slice(0, 160));
  check('the vision model is told never to name people or guess', /Do NOT name or identify any person/.test(vreq.prompt) && /do not guess/.test(vreq.prompt));

  // ── Transcription ──
  const afd = new FormData();
  afd.append('file', new Blob([wav()], { type: 'audio/wav' }), 'episode.wav');
  const audio = (await call('/media', { method: 'POST', token: t, form: afd })).json.media;
  const ep = (await call('/podcasts', { method: 'POST', token: t, body: { language: 'hi', show: 'शहर की बात', title: 'झील किनारे की योजना', audioMediaId: audio.id } })).json;
  await call(`/podcasts/${ep.id}/status`, { method: 'POST', token: t, body: { status: 'PUBLISHED' } });
  check('transcription is off until switched on', (await call(`/podcasts/${ep.id}/transcript`, { method: 'POST', token: t, body: { language: 'hi' } })).json?.code === 'TRANSCRIPTION_DISABLED');
  await call('/settings/ai', { method: 'PUT', token: t, body: { transcription: { enabled: true, endpoint: 'http://127.0.0.1:11556', model: 'stand-in-whisper' } } });
  check('speech-to-text server shown as connected', (await call('/settings/ai', { token: t })).json.transcriptionReachable === true);
  const q = (await call(`/podcasts/${ep.id}/transcript`, { method: 'POST', token: t, body: { language: 'hi' } })).json;
  check('transcript queued', q.status === 'QUEUED');
  let tx;
  for (let i = 0; i < 60; i++) {
    tx = (await call(`/podcasts/${ep.id}/transcript`, { token: t })).json;
    if (['READY', 'FAILED'].includes(tx.status)) break;
    await wait(1000);
  }
  check('the media worker transcribed it', tx.status === 'READY' && tx.text.includes('झील') && tx.segments.length === 2 && tx.model === 'stand-in-whisper', `${tx.status} ${tx.error ?? ''}`);
  const sent = seen.asr.at(-1);
  check('audio sent as 16 kHz mono WAV with the chosen language and model', sent?.info?.rate === 16000 && sent.info.channels === 1 && sent.language === 'hi' && sent.model === 'stand-in-whisper' && sent.format === 'verbose_json', JSON.stringify(sent));
  check('readers do not see an unapproved transcript', (await call(`/public/podcast/hi/${encodeURIComponent(ep.slug)}`)).json.transcript === null);
  await call(`/podcasts/${ep.id}/transcript`, { method: 'PATCH', token: t, body: { text: 'नमस्कार, यह शहर की ख़बरों का पॉडकास्ट है। आज झील किनारे की नई योजना पर बात करेंगे।' } });
  check('corrections are saved and marked as edited', (await call(`/podcasts/${ep.id}/transcript`, { token: t })).json.edited === true);
  const ap = (await call(`/podcasts/${ep.id}/transcript/approve`, { method: 'POST', token: t })).json;
  check('an approver publishes it', ap.status === 'APPROVED');
  check('readers now see the corrected transcript', (await call(`/public/podcast/hi/${encodeURIComponent(ep.slug)}`)).json.transcript?.includes('नई योजना'));
  const page = await fetch(`${W}/hi/podcasts/${encodeURIComponent(ep.slug)}`).then((r) => r.text());
  check('website episode page shows the transcript', page.includes('data-testid="transcript"') && page.includes('नई योजना'));
  await call(`/podcasts/${ep.id}/transcript`, { method: 'PATCH', token: t, body: { text: 'बदला हुआ पाठ' } });
  check('editing an approved transcript hides it again until re-approved', (await call(`/public/podcast/hi/${encodeURIComponent(ep.slug)}`)).json.transcript === null);
  const yt = (await call('/videos', { method: 'POST', token: t, body: { language: 'en', title: 'Linked clip', url: 'https://youtu.be/dQw4w9WgXcQ' } })).json;
  check('YouTube/Vimeo links cannot be transcribed (no file here)', (await call(`/videos/${yt.id}/transcript`, { method: 'POST', token: t, body: { language: 'en' } })).json?.code === 'NO_FILE');

  // A failing server: retried, then reported as failed with the reason.
  const ep2 = (await call('/podcasts', { method: 'POST', token: t, body: { language: 'en', show: 'City Talk', title: 'Failing episode', audioMediaId: audio.id } })).json;
  asrFailures = 3;
  await call(`/podcasts/${ep2.id}/transcript`, { method: 'POST', token: t, body: { language: 'en' } });
  let tf;
  for (let i = 0; i < 60; i++) {
    tf = (await call(`/podcasts/${ep2.id}/transcript`, { token: t })).json;
    if (tf.status === 'FAILED') break;
    await wait(1000);
  }
  check('a failing speech-to-text server: retried 3 times, then FAILED with the reason', tf.status === 'FAILED' && tf.attempts === 3 && /HTTP 500/.test(tf.error ?? ''), `${tf.status} ${tf.attempts} ${tf.error}`);

  ollama.close();
  whisper.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
