/**
 * Phase 5 end-to-end test of the public website and homepage CMS.
 * Requires a FRESHLY SEEDED database with API (:4000), website (:3000) and admin (:3001).
 *
 *   node tests/e2e/website.e2e.cjs      # PW_CHANNEL=chromium for Playwright's Chromium
 *
 * Builds a realistic newsroom through the API (stories with photographs in English and
 * Hindi across sections, editions, videos, shorts, a photo story, curation, web ads),
 * then checks the public site in a real browser at desktop, tablet and phone sizes.
 * All content is created by this test in the test database only.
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
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const API = (process.env.API_URL ?? 'http://localhost:4000') + '/api/v1';
const SITE = process.env.SITE_URL ?? 'http://localhost:3000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
/** Scroll through the page so lazy images load before a full-page screenshot. */
async function settle(p) {
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
  await p.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(500);
}
async function call(p, { method = 'GET', body, token, form, raw } = {}) {
  const h = { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) };
  const r = await fetch((raw ? '' : API) + p, { method, headers: h, body: form ?? (body ? JSON.stringify(body) : undefined), redirect: 'manual' });
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, headers: r.headers, json: ct.includes('json') ? await r.json().catch(() => null) : null, text: ct.includes('json') ? null : await r.text() };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};

// Generated "photographs": layered gradients and shapes (no third-party images).
const PALETTES = [['#0f3057', '#00587a', '#e7e7de'], ['#5c2a1e', '#a0522d', '#f2d0a4'], ['#1b4332', '#40916c', '#d8f3dc'], ['#3d0e61', '#7b2cbf', '#e0aaff'], ['#212529', '#495057', '#ced4da'], ['#7f1d1d', '#c60202', '#fde2e2'], ['#0b3954', '#087e8b', '#bfd7ea'], ['#3a2e0f', '#b08d57', '#f4e9cd']];
async function photo(i, w = 1800, h = 1200) {
  const [a, b, c] = PALETTES[i % PALETTES.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${w * (0.25 + (i % 3) * 0.2)}" cy="${h * 0.38}" r="${h * 0.22}" fill="${c}" opacity="0.55"/><rect x="0" y="${h * 0.68}" width="${w}" height="${h * 0.32}" fill="${a}" opacity="0.65"/><rect x="${w * 0.08}" y="${h * 0.5}" width="${w * 0.18}" height="${h * 0.3}" fill="${c}" opacity="0.35"/><rect x="${w * 0.62}" y="${h * 0.42}" width="${w * 0.22}" height="${h * 0.38}" fill="${c}" opacity="0.28"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const EN_BODY = [
  'Officials confirmed the decision on Thursday after a meeting that ran late into the evening, saying the changes would take effect from the first of next month across all districts.',
  'The move follows weeks of consultation with residents, traders and civic groups, several of whom had raised concerns about the timeline and the cost of compliance for small businesses.',
  'A senior official said the department would publish detailed guidelines within a week and set up help desks in every ward office to answer questions from the public.',
];
const HI_BODY = [
  'अधिकारियों ने गुरुवार देर शाम हुई बैठक के बाद फ़ैसले की पुष्टि की और कहा कि बदलाव अगले महीने की पहली तारीख़ से सभी ज़िलों में लागू होंगे।',
  'यह क़दम निवासियों, व्यापारियों और नागरिक संगठनों के साथ कई हफ़्तों की बातचीत के बाद उठाया गया है, जिनमें से कई ने समय-सीमा और छोटे कारोबारों पर लागत को लेकर चिंता जताई थी।',
  'एक वरिष्ठ अधिकारी ने बताया कि विभाग एक सप्ताह में विस्तृत दिशानिर्देश जारी करेगा और हर वार्ड कार्यालय में सहायता केंद्र बनाए जाएँगे।',
];
const EN = [
  ['national', 'Parliament clears data protection amendments after marathon debate', 'Opposition walks out before the final vote; new rules will apply to large platforms first.', { featured: true }],
  ['politics', 'Alliance partners agree seat-sharing formula ahead of state polls', 'Talks ran past midnight as smaller parties pressed for a bigger share.'],
  ['maharashtra', 'Mumbai coastal road’s final stretch opens to traffic', 'Commuters save up to 25 minutes on the western corridor, officials say.', { breaking: true }],
  ['business', 'Sensex closes at record high as banking stocks rally', 'Foreign investors were net buyers for the fifth straight session.'],
  ['legal', 'High Court asks civic body to explain delay in pothole repairs', 'The bench sought a compliance report within two weeks.'],
  ['investigation', 'How tender rules were rewritten weeks before bids opened', 'Documents show three eligibility clauses changed late in the process.', { featured: true }],
  ['world', 'Monsoon summit ends with new climate finance pledges', 'Developing nations call the commitments a first step.'],
  ['technology', 'Startups bet on Indian-language AI assistants', 'Investors say regional language products are the next growth frontier.'],
  ['sports', 'India clinch series with a thrilling final-over win', 'The captain praised the bowlers for holding their nerve.', { breaking: true }],
  ['entertainment', 'Film festival opens with a restored classic', 'The restoration took three years and used the original negatives.'],
  ['lifestyle', 'Why more city dwellers are taking up weekend treks', 'Trail groups report record sign-ups this season.'],
  ['education', 'Board exam results: pass rate rises in rural schools', 'Officials credit new remedial classes and teacher training.'],
  ['state', 'State cabinet approves new irrigation projects in drought districts', 'The projects will cover 1.2 lakh hectares, the minister said.'],
  ['city', 'Ward offices to stay open on Saturdays for property tax payments', 'Residents can also pay online without a late fee until month-end.'],
  ['national', 'Railways announces 40 new trains for the festive season', 'Bookings open next week on the official app and counters.'],
  ['business', 'Monsoon boost: tractor sales jump 18% in October', 'Dealers report strong demand from the northern states.'],
  ['politics', 'Assembly session to begin on December 4, Speaker says', 'The winter session is expected to take up five bills.'],
  ['legal', 'Supreme Court reserves verdict on electoral reforms petition', 'Hearings concluded after eleven days of arguments.'],
  ['technology', 'City to pilot smart traffic signals at 50 junctions', 'The system adjusts signal timing using live traffic data.'],
  ['sports', 'Local wrestler wins gold at national championships', 'She defeated the defending champion in the final bout.'],
  ['maharashtra', 'Pune metro extension to Hinjewadi completes trial runs', 'Commercial operations could begin early next year.'],
  ['world', 'Global markets steady as central banks hold rates', 'Analysts expect cuts to begin in the second quarter.'],
  ['education', 'New scholarship scheme for first-generation college students', 'Applications open on the state portal from Monday.'],
  ['entertainment', 'Folk music festival returns after five years', 'Over 200 artists from twelve states will perform.'],
];
const HI = [
  ['national', 'संसद ने लंबी बहस के बाद डेटा संरक्षण संशोधन पारित किए', 'अंतिम मतदान से पहले विपक्ष ने सदन से बहिर्गमन किया।', { featured: true }],
  ['maharashtra', 'मुंबई कोस्टल रोड का अंतिम हिस्सा यातायात के लिए खुला', 'पश्चिमी कॉरिडोर पर यात्रियों के 25 मिनट तक बचेंगे।', { breaking: true }],
  ['politics', 'राज्य चुनाव से पहले गठबंधन दलों में सीट बँटवारे पर सहमति', 'छोटे दलों ने ज़्यादा सीटों की माँग रखी।'],
  ['business', 'बैंकिंग शेयरों में तेज़ी से सेंसेक्स रिकॉर्ड ऊँचाई पर बंद', 'विदेशी निवेशक लगातार पाँचवें सत्र में ख़रीदार रहे।'],
  ['sports', 'आख़िरी ओवर में रोमांचक जीत के साथ भारत ने सीरीज़ जीती', 'कप्तान ने गेंदबाज़ों की तारीफ़ की।'],
  ['legal', 'हाईकोर्ट ने गड्ढों की मरम्मत में देरी पर नगर निगम से जवाब माँगा', 'पीठ ने दो सप्ताह में अनुपालन रिपोर्ट माँगी।'],
  ['education', 'बोर्ड परीक्षा परिणाम: ग्रामीण स्कूलों में उत्तीर्ण प्रतिशत बढ़ा', 'अधिकारियों ने नई उपचारात्मक कक्षाओं को श्रेय दिया।'],
  ['technology', 'भारतीय भाषाओं के एआई सहायकों पर स्टार्टअप का दांव', 'निवेशकों के अनुसार क्षेत्रीय भाषा उत्पाद अगला विकास क्षेत्र हैं।'],
];

(async () => {
  section('Building a realistic newsroom through the API');
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  let token = r.json.accessToken;
  const setup = await call('/auth/mfa/setup', { method: 'POST', token });
  const SECRET = setup.json.secret;
  token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(SECRET) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token, body: { allowSelfApproval: true } });
  const cats = Object.fromEntries((await call('/categories', { token })).json.map((c) => [c.slug, c.id]));
  check('Phase 5 categories seeded (Maharashtra, Entertainment, Education)', ['maharashtra', 'entertainment', 'education'].every((s) => cats[s]));
  const pubs = (await call('/publications', { token })).json;
  const en = pubs.find((p) => p.slug === 'trieagle-times-en-daily'), hi = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  const mumbai = (await call('/editions', { method: 'POST', token, body: { publicationId: en.id, slug: 'mumbai', name: 'Mumbai', type: 'CITY', sortOrder: 1 } })).json;
  const pune = (await call('/editions', { method: 'POST', token, body: { publicationId: en.id, slug: 'pune', name: 'Pune', type: 'CITY', sortOrder: 2 } })).json;
  const mumbaiHi = (await call('/editions', { method: 'POST', token, body: { publicationId: hi.id, slug: 'mumbai', name: 'मुंबई', type: 'CITY' } })).json;
  const reporter = (await call('/reporters', { method: 'POST', token, body: { displayNameEn: 'Ananya Rao', displayNameHi: 'अनन्या राव', designation: 'Senior Correspondent', beat: 'Politics' } })).json;

  const media = [];
  for (let i = 0; i < 8; i++) {
    const fd = new FormData();
    fd.append('file', new Blob([await photo(i)], { type: 'image/jpeg' }), `p${i}.jpg`);
    fd.append('altTextEn', `Illustrative photograph ${i + 1}`);
    fd.append('altTextHi', `सांकेतिक तस्वीर ${i + 1}`);
    fd.append('credit', 'Trieagle Times');
    media.push((await call('/media', { method: 'POST', token, form: fd })).json.media);
  }
  check('8 photographs uploaded with alt text', media.every(Boolean));

  async function story(lang, [cat, headline, summary, flags = {}], i, editions = []) {
    let a = (await call('/articles', { method: 'POST', token, body: { language: lang, headline, categoryId: cats[cat], reporterId: i % 3 === 0 ? reporter.id : undefined } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token, body: { expectedVersion: a.version, summary, body: doc(...(lang === 'hi' ? HI_BODY : EN_BODY)), featuredMediaId: i % 5 === 4 ? undefined : media[i % media.length].id, featuredCaption: lang === 'hi' ? 'सांकेतिक तस्वीर' : 'Representational image', isBreaking: Boolean(flags.breaking), isFeatured: Boolean(flags.featured), editionIds: editions } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) {
      const tr = await call(`/articles/${a.id}/transitions`, { method: 'POST', token, body: { action } });
      if (tr.status >= 300) console.log(`   ${headline}: ${action} → ${tr.status} ${JSON.stringify(tr.json).slice(0, 300)}`);
    }
    return a;
  }
  const enArts = [];
  for (const [i, s] of EN.entries()) enArts.push(await story('en', s, i, i % 4 === 0 ? [mumbai.id] : i % 4 === 1 ? [pune.id] : []));
  const hiArts = [];
  for (const [i, s] of HI.entries()) hiArts.push(await story('hi', s, i, i % 2 === 0 ? [mumbaiHi.id] : []));
  const states = (await call('/articles?status=PUBLISHED&pageSize=100', { token })).json;
  check(`${EN.length} English + ${HI.length} Hindi stories published`, states.total === EN.length + HI.length, String(states.total));
  const sponsored = await call('/articles', { method: 'POST', token, body: { language: 'en', headline: 'Partner content: planning a home loan in 2026', categoryId: cats.business } });
  let sp = (await call(`/articles/${sponsored.json.id}`, { method: 'PATCH', token, body: { expectedVersion: sponsored.json.version, summary: 'A step-by-step guide, produced with our partner.', body: doc(...EN_BODY), isSponsored: true, sponsorLabel: 'Sponsored by Example Bank' } })).json;
  for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${sp.id}/transitions`, { method: 'POST', token, body: { action } });
  const draft = (await call('/articles', { method: 'POST', token, body: { language: 'en', headline: 'UNPUBLISHED DRAFT must never appear', categoryId: cats.national } })).json;

  // Videos & shorts (thumbnails from the library; ids are format-valid placeholders)
  const vids = [];
  for (let i = 0; i < 5; i++) vids.push((await call('/videos', { method: 'POST', token, body: { language: 'en', kind: 'STANDARD', title: ['Ground report: the coastal road’s first week', 'Explained: what the new data law means for you', 'Inside the newsroom: how we verify viral videos', 'Interview: the minister on irrigation projects', 'Match highlights: the final over'][i], youtube: `https://youtu.be/tt0000000${i}${i}`, thumbnailMediaId: media[(i + 2) % 8].id, durationSec: 120 + i * 47, isFeatured: i === 0 } })).json);
  for (let i = 0; i < 6; i++) vids.push((await call('/videos', { method: 'POST', token, body: { language: 'en', kind: 'SHORT', title: ['60 seconds: today’s headlines', 'Why onion prices jumped', 'Metro trial run, up close', 'Three facts about the new rules', 'Festival crowds at the ghats', 'Monsoon in numbers'][i], youtube: `https://www.youtube.com/shorts/tt00000s0${i}${i}`, thumbnailMediaId: media[i % 8].id } })).json);
  for (const v of vids) await call(`/videos/${v.id}/publish`, { method: 'POST', token });
  check('11 videos (5 standard, 6 shorts) published', vids.length === 11 && vids.every((v) => v.externalId));
  check('non-YouTube links refused', (await call('/videos', { method: 'POST', token, body: { language: 'en', kind: 'STANDARD', title: 'Evil', youtube: 'https://evil.example/watch?v=dQw4w9WgXcQ' } })).status === 400);

  const g = (await call('/galleries', { method: 'POST', token, body: { language: 'en', kind: 'STORY', title: 'In pictures: the city wakes up to the monsoon', summary: 'Scenes from across the city on the first day of heavy rain.' } })).json;
  check('gallery cannot publish with fewer than two photos', (await call(`/galleries/${g.id}/publish`, { method: 'POST', token })).status === 409);
  await call(`/galleries/${g.id}/items`, { method: 'PUT', token, body: { items: [0, 3, 5].map((i, n) => ({ mediaId: media[i].id, caption: ['Morning traffic on the flyover', 'Vendors cover their stalls', 'Children at the seafront'][n] })) } });
  check('photo story published', (await call(`/galleries/${g.id}/publish`, { method: 'POST', token })).json.status === 'PUBLISHED');

  // Homepage curation
  const lead = enArts[5]; // investigation
  await call('/homepage/slots', { method: 'POST', token, body: { language: 'en', zone: 'LEAD', articleId: lead.id } });
  for (const [n, a] of [enArts[0], enArts[3], enArts[7]].entries()) await call('/homepage/slots', { method: 'POST', token, body: { language: 'en', zone: 'SUPPORTING', articleId: a.id, position: n } });
  await call('/homepage/slots', { method: 'POST', token, body: { language: 'en', zone: 'BREAKING', articleId: enArts[1].id } });
  const future = await call('/homepage/slots', { method: 'POST', token, body: { language: 'en', zone: 'LEAD', articleId: enArts[6].id, startsAt: new Date(Date.now() + 86400000).toISOString() } });
  check('scheduled lead accepted', future.status === 201);
  check('draft stories cannot be placed on the homepage', (await call('/homepage/slots', { method: 'POST', token, body: { language: 'en', zone: 'LEAD', articleId: draft.id } })).json.code === 'NOT_PUBLISHED');
  check('end before start refused', (await call('/homepage/slots', { method: 'POST', token, body: { language: 'en', zone: 'SUPPORTING', articleId: enArts[2].id, startsAt: new Date(Date.now() + 7200000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString() } })).json.code === 'INVALID_WINDOW');
  for (const [n, a] of [enArts[2], enArts[4], enArts[12], enArts[17]].entries()) await call('/homepage/slots', { method: 'POST', token, body: { language: 'en', zone: 'SPECIAL_COVERAGE', articleId: a.id, position: n } });
  for (const [n, label] of ['Coastal Road', 'Data Law', 'Assembly Polls', 'Monsoon', 'Sensex'].entries()) await call('/homepage/topics', { method: 'POST', token, body: { language: 'en', label, sortOrder: n } });
  await call('/homepage/topics', { method: 'POST', token, body: { language: 'hi', label: 'कोस्टल रोड', sortOrder: 0 } });

  // Website ads (Phase 4 bookings → served on the site)
  const adv = (await call('/advertisers', { method: 'POST', token, body: { companyName: 'Example Bank Ltd' } })).json;
  async function webAd(slot, w, h, colour) {
    const b = (await call('/ad-bookings', { method: 'POST', token, body: { advertiserId: adv.id, channel: 'WEB', adType: 'WEBSITE_BANNER', webSlot: slot, webStartAt: new Date(Date.now() - 3600000).toISOString(), webEndAt: new Date(Date.now() + 7 * 86400000).toISOString(), flatRate: '10000.00', gstRatePercent: 18, clickUrl: 'https://example.com/loans' } })).json.bookings[0];
    const fd = new FormData();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${colour}"/><rect x="12" y="12" width="${w - 24}" height="${h - 24}" fill="none" stroke="#fff" stroke-width="3"/></svg>`;
    fd.append('file', new Blob([await sharp(Buffer.from(svg)).png().toBuffer()], { type: 'image/png' }), `${slot}.png`);
    const up = (await call(`/ad-bookings/${b.id}/creatives`, { method: 'POST', token, form: fd })).json;
    await call(`/ad-creatives/${up.creatives[0].id}/review`, { method: 'POST', token, body: { decision: 'APPROVE' } });
    await call(`/ad-bookings/${b.id}/status`, { method: 'POST', token, body: { status: 'CONFIRMED' } });
    return b;
  }
  await webAd('home-top-banner', 970, 90, '#183451');
  await webAd('sidebar', 300, 250, '#a6814d');
  await webAd('home-between-sections', 970, 250, '#2d6a4f');
  await webAd('article-inline', 728, 90, '#6b2d5c');
  await webAd('category-top', 970, 90, '#1d4e89');
  const pendingAd = (await call('/ad-bookings', { method: 'POST', token, body: { advertiserId: adv.id, channel: 'WEB', adType: 'WEBSITE_BANNER', webSlot: 'footer', webStartAt: new Date(Date.now() - 3600000).toISOString(), webEndAt: new Date(Date.now() + 86400000).toISOString(), flatRate: '1000.00', gstRatePercent: 18 } })).json;
  check('web ads booked', Boolean(pendingAd.bookings));

  await call('/pages/en/about', { method: 'PUT', token, body: { title: 'About Trieagle Times', body: doc('Trieagle Times is an independent newspaper. (Test page created by the automated test suite.)'), status: 'PUBLISHED' } });

  section('Public API');
  const home = (await call('/public/home/en')).json;
  check('lead is the editor-curated story', home.lead?.id === lead.id, home.lead?.headline);
  check('future-scheduled lead not live yet', home.lead?.id !== enArts[6].id);
  check('supporting stories in curated order', home.supporting.slice(0, 3).map((c) => c.id).join() === [enArts[0], enArts[3], enArts[7]].map((a) => a.id).join());
  check('breaking ticker: pinned + recent breaking', home.breaking.some((c) => c.id === enArts[1].id) && home.breaking.some((c) => c.id === enArts[2].id));
  check('trending topics', home.trending.length === 5 && home.trending[0].label === 'Coastal Road');
  check('special coverage band', home.specialCoverage.length === 4);
  check('sections assembled in configured order with content', home.sections.length >= 12 && home.sections[0].type === 'BIG_NEWS', home.sections.map((s) => s.type).slice(0, 6).join(','));
  const homeSlots = home.ads.filter((a) => !['article-inline', 'category-top'].includes(a.slot));
  check('only approved, confirmed, in-window ads are served', homeSlots.length === 3 && !home.ads.some((a) => a.slot === 'footer'));
  const storyAds = (await call('/public/ads/en?slots=article-inline,article-sidebar')).json;
  check('story-page ads served by position', storyAds.length === 1 && storyAds[0].slot === 'article-inline');
  check('drafts never appear on the homepage', !JSON.stringify(home).includes('UNPUBLISHED DRAFT'));
  const hiHome = (await call('/public/home/hi')).json;
  check('Hindi homepage has its own stories only', hiHome.lead && hiHome.latest.every((c) => c.language === 'hi') && hiHome.trending[0].label === 'कोस्टल रोड');
  const punehome = (await call('/public/home/en?edition=pune')).json;
  const reg = punehome.sections.find((s) => s.type === 'REGIONAL');
  check('regional section follows the reader’s edition', reg?.edition.slug === 'pune' && reg.items.length > 0);
  check('search finds Hindi text', (await call(`/public/search/hi?q=${encodeURIComponent('सेंसेक्स')}`)).json.total === 1);
  check('search ignores one-letter queries', (await call('/public/search/en?q=a')).json.total === 0);
  const art = (await call(`/public/article/en/${lead.slug}`)).json;
  check('article API returns body, related and canonical path', art.body?.type === 'doc' && art.related.length > 0 && art.path === `/en/investigation/${lead.slug}`, JSON.stringify({ t: art.body?.type, rel: art.related?.length, path: art.path, keys: Object.keys(art ?? {}) }));
  check('draft article is 404', (await call(`/public/article/en/${draft.slug}`)).status === 404);
  const sm = (await call(`/public/sitemap/en`)).json;
  check('sitemap lists every published English story', sm.articles?.length === states.items.filter((a) => a.language === 'en').length + 1, `${sm.articles?.length} ${Object.keys(sm ?? {})}`);

  section('Website in the browser');
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true });
  const errors = [];
  // Analytics ignores headless browsers as bots, so the "readers" present an ordinary browser identity.
  const READER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const botBeacon = await fetch(`${SITE}/api/v1/public/analytics/pv`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'Googlebot/2.1' }, body: JSON.stringify({ path: '/en', language: 'en' }) });
  check('beacon endpoint accepts without cookies', botBeacon.status === 204);
  check('crawler page views are not counted', (await call('/analytics/overview?language=all', { token })).json?.totals?.pageViews === 0);
  const desk = await browser.newContext({ viewport: { width: 1440, height: 1000 }, userAgent: READER_UA });
  const page = await desk.newPage();
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message.slice(0, 90)}`));
  const badFiles = [];
  page.on('requestfailed', (r) => r.url().includes('/files/') && badFiles.push(`${r.failure()?.errorText} ${r.url().slice(0, 100)}`));
  page.on('response', (r) => r.url().includes('/files/') && r.status() >= 400 && badFiles.push(`${r.status()} ${r.url().slice(0, 100)}`));
  await page.goto(SITE + '/en');
  await page.locator('h2', { hasText: lead.headline }).first().waitFor();
  check('homepage shows the curated lead story', true);
  check('breaking ticker visible', await page.getByRole('region', { name: 'Breaking' }).isVisible());
  check('trending chips link to searches', (await page.getByRole('navigation', { name: 'Trending' }).getByRole('link').count()) === 5);
  check('advertisements are labelled', (await page.getByRole('complementary', { name: 'Advertisement' }).count()) >= 2 && (await page.getByText('Advertisement', { exact: true }).first().isVisible()));
  const adRel = await page.locator('[data-ad-slot] a').first().getAttribute('rel');
  check('ad links are marked sponsored', adRel?.includes('sponsored'));
  {
    const p2 = await desk.newPage();
    await p2.goto(`${SITE}/en/investigation/${lead.slug}`);
    const inline = p2.locator('[data-ad-slot="article-inline"]');
    await inline.scrollIntoViewIfNeeded().catch(() => {});
    check('story page shows its own ad position', (await inline.count()) === 1);
    await p2.waitForTimeout(1800);
    await p2.goto(SITE + '/en/national');
    check('section page shows the section ad', (await p2.locator('[data-ad-slot="category-top"]').count()) === 1);
    await p2.waitForTimeout(1800);
    await p2.close();
    const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    const ads = (await call(`/analytics/overview?from=${today}&to=${today}&language=all`, { token })).json.media;
    check('ad views counted from a real browser (on screen for one second)', ads.totals.adViews >= 2, JSON.stringify(ads.totals));
  }
  check('navigation includes the required sections', (await page.getByRole('navigation', { name: 'Sections' }).first().textContent()).match(/Maharashtra[\s\S]*World[\s\S]*Entertainment[\s\S]*Education/i) !== null);
  check('videos band, shorts strip and photo stories present', (await page.getByRole('heading', { name: 'Videos' }).count()) > 0 && (await page.getByRole('heading', { name: 'TRIEAGLE SHORTS' }).count()) > 0 && (await page.getByRole('heading', { name: 'Photo Stories' }).count()) > 0);
  check('“View all” links on sections', (await page.getByRole('link', { name: /^View all/ }).count()) >= 10);
  const ld = await page.evaluate(() => { const r = [...document.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth === 0 && i.getBoundingClientRect().top < 1500); return r.length; });
  check('above-the-fold images load', ld === 0, `${ld} broken`);
  await settle(page);
  await page.screenshot({ path: path.join(OUT, 'home-en-desktop.png'), fullPage: true });

  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button').first().click().catch(() => {});
  await page.locator('summary', { hasText: 'Regional' }).click();
  check('Regional dropdown lists editions', await page.getByRole('link', { name: 'Pune' }).first().isVisible());
  await page.keyboard.press('Escape');

  await page.getByLabel('Your edition', { exact: true }).selectOption('pune');
  await page.waitForURL(/edition=pune/);
  const regTitle = await page.getByRole('heading', { name: 'Pune News' }).count();
  check('edition picker switches the regional section', regTitle === 1);
  check('edition preference remembered (cookie)', (await desk.cookies()).some((c) => c.name === 'tt_edition' && c.value === 'pune'));

  await page.locator('h2', { hasText: lead.headline }).first().click();
  await page.waitForURL(new RegExp(`/en/investigation/${lead.slug}$`));
  check('article page: headline, byline area, body', (await page.getByRole('heading', { level: 1, name: lead.headline }).isVisible()) && (await page.locator('.tt-article p').count()) === 3);
  const jsonld = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText());
  check('NewsArticle structured data', jsonld['@type'] === 'NewsArticle' && jsonld.headline === lead.headline && jsonld.isAccessibleForFree === true);
  check('canonical + Open Graph', (await page.locator('link[rel=canonical]').getAttribute('href'))?.endsWith(`/en/investigation/${lead.slug}`) && (await page.locator('meta[property="og:type"]').getAttribute('content')) === 'article');
  await settle(page);
  await page.screenshot({ path: path.join(OUT, 'article-en.png'), fullPage: true });
  const wrong = await call(`${SITE}/en/sports/${lead.slug}`, { raw: true });
  check('wrong section in URL → permanent redirect to the canonical URL', wrong.status === 308 && wrong.headers.get('location')?.endsWith(`/en/investigation/${lead.slug}`));

  await page.goto(`${SITE}/en/business`);
  check('section page lists business stories', (await page.locator('article').count()) >= 3);
  await page.goto(`${SITE}/en/${'business'}/${sp.slug}`);
  check('sponsored article clearly labelled', await page.getByText('Sponsored: Sponsored by Example Bank').isVisible());
  await page.goto(`${SITE}/en/search?q=coastal`);
  check('search results page', (await page.locator('main article').count()) >= 1);
  await page.goto(`${SITE}/en/photos/${encodeURIComponent((await call('/public/photos/en')).json.items[0].slug)}`);
  check('photo story page shows 3 captioned photos', (await page.locator('figure').count()) === 3 && (await page.getByText('Vendors cover their stalls').isVisible()));
  await page.goto(`${SITE}/en/videos`);
  check('video library page', (await page.locator('main a[href^="/en/videos/"]').count()) >= 5);
  await page.goto(`${SITE}/en/videos/${vids[0].slug}`);
  check('video plays via youtube-nocookie only', (await page.locator('iframe').getAttribute('src'))?.startsWith('https://www.youtube-nocookie.com/embed/'));
  await page.goto(`${SITE}/en/page/about`);
  check('published static page renders', await page.getByRole('heading', { name: 'About Trieagle Times' }).isVisible());
  check('footer links published pages only', (await page.locator('footer').getByRole('link', { name: 'About Trieagle Times' }).count()) === 1 && (await page.locator('footer').getByText('Privacy Policy').count()) === 0);
  check('unpublished policy page is 404', (await call(`${SITE}/en/page/privacy`, { raw: true })).status === 404);

  await page.goto(`${SITE}/en/contact`);
  await page.getByLabel('Your name').fill('Test Reader');
  await page.getByLabel('Email').fill('reader@example.com');
  await page.getByLabel('Subject').fill('Correction request for a story');
  await page.getByLabel('Details of your complaint or request').fill('The story about the coastal road gives the wrong opening date in the second paragraph.');
  await page.getByLabel(/I agree that Trieagle Times may use/i).check();
  await page.getByRole('button', { name: 'Submit' }).click();
  await page.getByText(/Ticket number:/).waitFor();
  check('grievance submitted with a ticket number', /TT\/GRV\/\d{4}-\d{2}\/\d{5}/.test(await page.getByRole('status').innerText()));

  // Hindi
  await page.goto(`${SITE}/hi`);
  await page.locator('h2', { hasText: hiArts[0].headline }).first().waitFor();
  check('Hindi homepage: Hindi lead, Hindi navigation', (await page.getByRole('navigation', { name: 'Sections' }).innerText()).includes('महाराष्ट्र'));
  const hiFont = await page.locator('h2', { hasText: hiArts[0].headline }).first().evaluate((el) => getComputedStyle(el).fontFamily);
  check('Hindi headlines in Noto Serif Devanagari', hiFont.startsWith('"Noto Serif Devanagari'), hiFont);
  await settle(page);
  await page.screenshot({ path: path.join(OUT, 'home-hi-desktop.png'), fullPage: true });
  await page.locator('h2', { hasText: hiArts[0].headline }).first().click();
  await page.waitForURL(/\/hi\/national\//);
  check('Hindi article renders Devanagari body', (await page.locator('.tt-article').innerText()).includes('अधिकारियों ने गुरुवार'));
  await settle(page);
  await page.screenshot({ path: path.join(OUT, 'article-hi.png'), fullPage: true });

  // Tablet and phone
  for (const [name, vp] of [['tablet', { width: 820, height: 1180 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp, isMobile: name === 'phone', hasTouch: true, deviceScaleFactor: 2, userAgent: name === 'phone' ? PHONE_UA : READER_UA });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`${p.url()}: ${e.message.slice(0, 90)}`));
    for (const url of ['/en', '/hi', `/en/investigation/${lead.slug}`]) {
      await p.goto(SITE + url);
      await p.waitForLoadState('networkidle');
      const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(`${name} ${url.slice(0, 30)}: no horizontal overflow`, ov <= 0, `${ov}px`);
    }
    await p.goto(SITE + '/en');
    await settle(p);
    await p.screenshot({ path: path.join(OUT, `home-en-${name}.png`), fullPage: true });
    if (name === 'phone') {
      await p.getByRole('group').locator('summary[aria-label="Menu"]').click().catch(async () => p.locator('summary[aria-label="Menu"]').click());
      const menu = p.getByRole('navigation', { name: 'Menu' });
      check('phone menu opens with all sections', await menu.getByRole('link', { name: 'Education' }).isVisible());
      await p.screenshot({ path: path.join(OUT, 'menu-phone.png') });
      await p.locator('summary[aria-label="Menu"]').click();
      check('phone menu closes', !(await menu.isVisible()));
    }
    await ctx.close();
  }

  section('Homepage CMS in the admin');
  const adm = await desk.newPage();
  adm.on('pageerror', (e) => errors.push(`${adm.url()}: ${e.message.slice(0, 90)}`));
  await adm.goto(ADMIN + '/login');
  await adm.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await adm.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await adm.click('button[type=submit]');
  await adm.getByText('Two-factor verification').waitFor();
  await adm.fill('input[name=code]', await code(SECRET));
  await adm.click('button[type=submit]');
  await adm.getByText('Published articles').waitFor();
  await adm.goto(ADMIN + '/homepage');
  await adm.getByText('Sections (top to bottom)').waitFor();
  const secondTitle = await adm.locator('ol li').filter({ has: adm.getByLabel('Move up') }).nth(1).locator('span.font-medium').innerText();
  await adm.locator('ol li').filter({ has: adm.getByLabel('Move up') }).nth(1).getByLabel('Move up').click();
  await adm.getByRole('button', { name: 'Save order' }).click();
  await adm.getByText('Section order saved.').waitFor();
  const after = (await call('/public/home/en')).json.sections.map((s) => s.type);
  check('reordering in the CMS changes the live homepage', after[0] === 'LATEST' && after[1] === 'BIG_NEWS', `${secondTitle} → ${after.slice(0, 3).join(',')}`);
  await adm.getByLabel('Topic').fill('Budget 2026');
  await adm.getByRole('button', { name: 'Add', exact: true }).click();
  await adm.getByText('Topic added.').waitFor();
  check('trending topic added from the CMS appears on the site', (await call('/public/home/en')).json.trending.some((tp) => tp.label === 'Budget 2026'));
  await adm.screenshot({ path: path.join(OUT, 'admin-homepage-cms.png'), fullPage: true });

  // Analytics recorded from the browsing above
  await new Promise((r) => setTimeout(r, 1500));
  await adm.goto(ADMIN + '/analytics');
  await adm.getByText('Most-read stories').waitFor();
  const ov = (await call('/analytics/overview?language=all', { token: (await call('/auth/refresh', { method: 'POST' })).json?.accessToken ?? token })).json;
  check('page views recorded without cookies', ov?.totals?.pageViews > 5, String(ov?.totals?.pageViews));
  check('most-read includes the lead story', ov?.topArticles?.some((a) => a.id === lead.id));
  check('device and source breakdowns recorded (desktop + mobile)', ov?.devices?.length >= 2 && ov?.sources?.length > 0, JSON.stringify(ov?.devices));
  await adm.screenshot({ path: path.join(OUT, 'admin-analytics.png'), fullPage: true });

  // Feeds
  const smx = await call(`${SITE}/sitemap.xml`, { raw: true });
  check('sitemap.xml includes stories', smx.status === 200 && smx.text.includes(`/en/investigation/${lead.slug}`));
  const news = await call(`${SITE}/news-sitemap.xml`, { raw: true });
  check('Google News sitemap includes recent stories', news.text.includes('<news:news>'));
  const rss = await call(`${SITE}/hi/rss.xml`, { raw: true });
  check('Hindi RSS feed', rss.status === 200 && rss.text.includes('<rss') && rss.text.includes('संसद'));
  const robots = await call(`${SITE}/robots.txt`, { raw: true });
  check('robots.txt points to sitemaps', robots.text.includes('Sitemap:'));

  check('every image request succeeded', badFiles.length === 0, badFiles.slice(0, 4).join(' | '));
  check('no client-side JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\nScreenshots: ${OUT}\n${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
