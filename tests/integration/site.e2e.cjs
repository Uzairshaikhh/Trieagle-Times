/**
 * Phase 5 public-site & site-CMS API suite against a RUNNING API on a FRESHLY SEEDED database.
 * Covers what the browser suite (tests/e2e/website.e2e.cjs) does not: role boundaries,
 * immediate takedowns, validation rules, grievance intake, analytics privacy and exports.
 *
 *   node tests/integration/site.e2e.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const { authenticator } = apiRequire('otplib');
const sharp = apiRequire('sharp');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = (process.env.API_URL ?? 'http://localhost:4000') + '/api/v1';
const READER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, form, headers = {} } = {}) {
  const h = { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers };
  const r = await fetch(B + p, { method, headers: h, body: form ?? (body ? JSON.stringify(body) : undefined) });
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
async function enrol(email, password, newPassword) {
  const r = await call('/auth/login', { method: 'POST', body: { email, password } });
  let token = r.json.accessToken;
  if ((await call('/auth/me', { token })).json.mustChangePassword) await call('/auth/password', { method: 'POST', token, body: { currentPassword: password, newPassword } });
  if (r.json.status === 'MFA_ENROLLMENT_REQUIRED') {
    const s = await call('/auth/mfa/setup', { method: 'POST', token });
    token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: await code(s.json.secret) } })).json.accessToken;
  }
  return token;
}
const doc = (...ps) => ({ type: 'doc', content: ps.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });
const BODY = doc('The municipal corporation approved the revised budget on Friday after a four-hour debate in the general body meeting.', 'Officials said the allocation for road repairs and storm-water drains was raised ahead of the monsoon season.');
async function photo(colour, alt) {
  const fd = new FormData();
  const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: colour } }).jpeg().toBuffer();
  fd.append('file', new Blob([png], { type: 'image/jpeg' }), 'p.jpg');
  if (alt) { fd.append('altTextEn', alt); fd.append('altTextHi', alt); }
  return fd;
}

(async () => {
  section('Setup');
  const sa = await enrol(env.SEED_SUPERADMIN_EMAIL, env.SEED_SUPERADMIN_PASSWORD);
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const roles = (await call('/rbac/roles', { token: sa })).json;
  const role = (k) => roles.find((r) => r.key === k).id;
  const edU = (await call('/users', { method: 'POST', token: sa, body: { email: 'desk5@example.com', displayName: 'Dev Desk', roleIds: [role('EDITOR')] } })).json;
  const ed = await enrol('desk5@example.com', edU.temporaryPassword, 'Night-Desk-Editor-Five-26');
  const repU = (await call('/users', { method: 'POST', token: sa, body: { email: 'rep5@example.com', displayName: 'Ravi Rep', roleIds: [role('REPORTER')] } })).json;
  const rep = await enrol('rep5@example.com', repU.temporaryPassword, 'Field-Reporter-Five-26');
  const cats = Object.fromEntries((await call('/categories', { token: sa })).json.map((c) => [c.slug, c.id]));
  const pubs = (await call('/publications', { token: sa })).json;
  const hiPub = pubs.find((p) => p.slug === 'trieagle-times-hi-daily');
  const hiEdition = (await call('/editions', { method: 'POST', token: sa, body: { publicationId: hiPub.id, slug: 'nagpur', name: 'नागपुर', type: 'CITY' } })).json;
  const m1 = (await call('/media', { method: 'POST', token: sa, form: await photo('#335577', 'Council hall') })).json.media;
  const m2 = (await call('/media', { method: 'POST', token: sa, form: await photo('#775533', 'Budget papers') })).json.media;
  const mNoAlt = (await call('/media', { method: 'POST', token: sa, form: await photo('#557733') })).json.media;
  check('library photos uploaded (one deliberately without alt text)', m1 && m2 && mNoAlt && !mNoAlt.altTextEn);
  async function story(lang, headline, extra = {}) {
    let a = (await call('/articles', { method: 'POST', token: sa, body: { language: lang, headline, categoryId: cats.national } })).json;
    a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A summary that is long enough to publish.', body: BODY, featuredMediaId: m1.id, ...extra } })).json;
    for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } });
    return a;
  }
  const A = await story('en', 'Civic body approves revised budget', { isFeatured: true });
  const Bst = await story('en', 'Storm-water drain works to begin next week');
  const H = await story('hi', 'नगर निगम ने संशोधित बजट को मंज़ूरी दी');

  section('Role boundaries');
  check('reporter cannot open the homepage CMS', (await call('/homepage/en', { token: rep })).status === 403);
  check('reporter cannot add videos', (await call('/videos', { method: 'POST', token: rep, body: { language: 'en', kind: 'STANDARD', title: 'x video', youtube: 'dQw4w9WgXcQ' } })).status === 403);
  check('reporter cannot read website analytics', (await call('/analytics/overview', { token: rep })).status === 403);
  check('editor can curate the homepage', (await call('/homepage/en', { token: ed })).status === 200);
  check('editor cannot edit legal/policy pages', (await call('/pages/en/privacy', { method: 'PUT', token: ed, body: { title: 'Privacy', body: doc('x'), status: 'DRAFT' } })).status === 403);
  check('editor cannot read website analytics', (await call('/analytics/overview', { token: ed })).status === 403);
  check('editor cannot delete videos (Editor-in-Chief only)', (await call('/videos/00000000-0000-4000-8000-000000000000', { method: 'DELETE', token: ed })).status === 403);

  section('Rate limiting does not block a busy desk');
  const burst = await Promise.all(Array.from({ length: 150 }, () => call('/homepage/en', { token: ed })));
  check('150 requests in a minute from one signed-in editor are all served', burst.every((r) => r.status === 200), burst.filter((r) => r.status !== 200).length + ' refused');
  const burst2 = await Promise.all(Array.from({ length: 20 }, () => call('/homepage/en', { token: sa })));
  check('…and do not consume a colleague’s budget on the same office IP', burst2.every((r) => r.status === 200));

  section('Homepage curation rules');
  check('Hindi story refused on the English homepage', (await call('/homepage/slots', { method: 'POST', token: ed, body: { language: 'en', zone: 'LEAD', articleId: H.id } })).json.code === 'INVALID_ARTICLE');
  check('Hindi edition refused for an English slot', (await call('/homepage/slots', { method: 'POST', token: ed, body: { language: 'en', zone: 'SUPPORTING', articleId: A.id, editionId: hiEdition.id } })).json.code === 'INVALID_EDITION');
  const expired = (await call('/homepage/slots', { method: 'POST', token: ed, body: { language: 'en', zone: 'LEAD', articleId: Bst.id, startsAt: new Date(Date.now() - 7200000).toISOString(), endsAt: new Date(Date.now() - 3600000).toISOString() } })).json;
  const cms = (await call('/homepage/en', { token: ed })).json;
  check('expired slot is kept for the record but marked not live', cms.slots.find((s) => s.id === expired.id)?.live === false);
  check('expired lead does not take over the homepage', (await call('/public/home/en')).json.lead?.id === A.id);
  const leadSlot = (await call('/homepage/slots', { method: 'POST', token: ed, body: { language: 'en', zone: 'LEAD', articleId: Bst.id } })).json;
  check('curated lead appears immediately (no cache delay)', (await call('/public/home/en')).json.lead?.id === Bst.id);
  check('section without a category refused', (await call('/homepage/sections', { method: 'PUT', token: ed, body: { language: 'en', sections: [{ type: 'CATEGORY', isVisible: true }] } })).json.code === 'CATEGORY_REQUIRED');
  check('unknown section fields refused', (await call('/homepage/sections', { method: 'PUT', token: ed, body: { language: 'en', sections: [{ type: 'LATEST', isVisible: true, sortOrder: 3 }] } })).status === 400);

  section('Takedowns are immediate');
  await call('/public/home/en'); // warm the cache
  const un = await call(`/articles/${Bst.id}/transitions`, { method: 'POST', token: sa, body: { action: 'unpublish', comment: 'Legal review' } });
  check('story unpublished', un.status < 300, String(un.status));
  const after = (await call('/public/home/en')).json;
  check('withdrawn story leaves the homepage at once', after.lead?.id !== Bst.id && !JSON.stringify(after).includes(Bst.id));
  check('withdrawn story page is 404 at once', (await call(`/public/article/en/${Bst.slug}`)).status === 404);
  check('withdrawn story drops out of related stories', !(await call(`/public/article/en/${A.slug}`)).json.related.some((r) => r.id === Bst.id));
  check('withdrawn story drops out of the sitemap', !(await call('/public/sitemap/en')).json.articles.some((r) => r.slug === Bst.slug));
  await call(`/homepage/slots/${leadSlot.id}`, { method: 'DELETE', token: ed });

  section('Videos');
  const forms = ['https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=30', 'https://youtu.be/aqz-KE-bpKQ', 'https://www.youtube.com/shorts/aqz-KE-bpKQ', 'https://www.youtube.com/embed/aqz-KE-bpKQ', 'https://m.youtube.com/watch?v=aqz-KE-bpKQ', 'aqz-KE-bpKQ'];
  const parsed = [];
  for (const [i, y] of forms.entries()) parsed.push((await call('/videos', { method: 'POST', token: ed, body: { language: 'en', kind: 'STANDARD', title: `Format test ${i + 1}`, youtube: y } })).json);
  check('all common YouTube link forms understood', parsed.every((v) => v.externalId === 'aqz-KE-bpKQ'), parsed.map((v) => v.externalId ?? v.code).join(','));
  for (const bad of ['https://evil.example/watch?v=aqz-KE-bpKQ', 'javascript:alert(1)', 'https://www.youtube.com/watch?v=short']) {
    check(`refused: ${bad.slice(0, 40)}`, (await call('/videos', { method: 'POST', token: ed, body: { language: 'en', kind: 'STANDARD', title: 'Bad link', youtube: bad } })).json?.code === 'INVALID_VIDEO_LINK');
  }
  const v = parsed[0];
  check('draft video is not public', (await call(`/public/video/en/${v.slug}`)).status === 404);
  await call(`/videos/${v.id}/publish`, { method: 'POST', token: ed });
  const pv = (await call(`/public/video/en/${v.slug}`)).json;
  check('published video embeds via youtube-nocookie only', pv?.embedUrl?.startsWith('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ'));
  check('without a library thumbnail, YouTube’s own thumbnail is used', pv?.thumbnail?.startsWith('https://i.ytimg.com/'));
  await call(`/videos/${v.id}/unpublish`, { method: 'POST', token: ed });
  check('unpublished video disappears at once', (await call(`/public/video/en/${v.slug}`)).status === 404);
  check('a résumé or ad file cannot be used as a video thumbnail', (await call(`/videos/${v.id}`, { method: 'PATCH', token: ed, body: { thumbnailMediaId: '00000000-0000-4000-8000-000000000000' } })).json?.code === 'INVALID_MEDIA');

  section('Photo stories');
  const g = (await call('/galleries', { method: 'POST', token: ed, body: { language: 'en', kind: 'GALLERY', title: 'Budget day in pictures' } })).json;
  await call(`/galleries/${g.id}/items`, { method: 'PUT', token: ed, body: { items: [{ mediaId: m1.id, caption: 'The council hall' }, { mediaId: mNoAlt.id, caption: 'Members arrive' }] } });
  check('gallery with a photo lacking alt text cannot publish', (await call(`/galleries/${g.id}/publish`, { method: 'POST', token: ed })).json?.code === 'ALT_TEXT');
  await call(`/galleries/${g.id}/items`, { method: 'PUT', token: ed, body: { items: [{ mediaId: m1.id, caption: 'The council hall' }, { mediaId: m2.id, caption: 'Budget papers' }] } });
  check('gallery publishes once every photo has alt text', (await call(`/galleries/${g.id}/publish`, { method: 'POST', token: ed })).json?.status === 'PUBLISHED');
  const pg = (await call(`/public/photo/en/${g.slug}`)).json;
  check('public gallery: ordered photos with captions and alt text', pg?.items?.length === 2 && pg.items[0].caption === 'The council hall' && pg.items[1].image.alt === 'Budget papers');
  check('unknown media id refused in a gallery', (await call(`/galleries/${g.id}/items`, { method: 'PUT', token: ed, body: { items: [{ mediaId: '00000000-0000-4000-8000-000000000000' }] } })).json?.code === 'INVALID_MEDIA');

  section('Pages & policies');
  check('only the defined page keys exist', (await call('/pages/en/random', { method: 'PUT', token: sa, body: { title: 'Random', body: doc('x'), status: 'DRAFT' } })).status === 404);
  const evil = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Click here', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] };
  check('script links in page content refused', (await call('/pages/en/privacy', { method: 'PUT', token: sa, body: { title: 'Privacy Policy', body: evil, status: 'PUBLISHED' } })).json?.code === 'INVALID_BODY');
  const clean = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Write to ' }, { type: 'text', text: 'our grievance officer', marks: [{ type: 'link', attrs: { href: '/en/contact', target: '_blank', onclick: 'x()' } }] }] }] };
  await call('/pages/en/privacy', { method: 'PUT', token: sa, body: { title: 'Privacy Policy', body: clean, status: 'DRAFT' } });
  check('draft policy page is not public', (await call('/public/page/en/privacy')).status === 404);
  await call('/pages/en/privacy', { method: 'PUT', token: sa, body: { title: 'Privacy Policy', body: clean, status: 'PUBLISHED', legalReviewConfirmed: true, legalReviewNote: 'Reviewed by test counsel' } });
  const pp = (await call('/public/page/en/privacy')).json;
  check('published page is public', pp?.title === 'Privacy Policy', JSON.stringify(pp)?.slice(0, 200));
  check('link attributes other than href are stripped', JSON.stringify(pp?.body ?? {}).includes('"href":"/en/contact"') && !JSON.stringify(pp?.body ?? {}).includes('onclick'));
  check('English and Hindi pages are separate', (await call('/public/page/hi/privacy')).status === 404);
  check('footer list shows published pages only', JSON.stringify((await call('/public/pages/en')).json) === JSON.stringify([{ key: 'privacy', title: 'Privacy Policy' }]), JSON.stringify((await call('/public/pages/en')).json));

  section('Grievances');
  const gBase = { name: 'Meera Joshi', email: 'Meera@Example.com', subject: 'Wrong figure in budget story', details: 'The story says the allocation rose by 20% but the budget document says 12%.', consent: true };
  check('consent is required', (await call('/public/grievances', { method: 'POST', body: { ...gBase, consent: false } })).status === 400);
  check('too-short complaint refused', (await call('/public/grievances', { method: 'POST', body: { ...gBase, details: 'wrong' } })).status === 400);
  check('only web links accepted as the related URL', (await call('/public/grievances', { method: 'POST', body: { ...gBase, relatedUrl: 'javascript:alert(1)' } })).status === 400);
  const notesBefore = (await call('/notifications', { token: sa })).json;
  const bot = await call('/public/grievances', { method: 'POST', body: { ...gBase, website: 'http://spam.example' } });
  check('honeypot: bot gets a reply indistinguishable from a real one', bot.status === 201 && /^TT\/GRV\/\d{4}-\d{2}\/\d{5}$/.test(bot.json.ticket) && Boolean(bot.json.dueBy));
  const real = await call('/public/grievances', { method: 'POST', body: gBase, headers: { 'user-agent': READER_UA } });
  check('grievance gets a gap-free ticket number', /^TT\/GRV\/\d{4}-\d{2}\/00001$/.test(real.json?.ticket ?? ''), real.json?.ticket);
  check('response due date is 15 days out', Math.round((new Date(real.json?.dueBy) - Date.now()) / 86400000) === 15, JSON.stringify(real.json));
  const notesAfter = (await call('/notifications', { token: sa })).json;
  const count = (n) => (Array.isArray(n) ? n : n?.items ?? []).filter((x) => x.type === 'grievance').length;
  check('grievance officer notified once (bot submission stored nothing)', count(notesAfter) - count(notesBefore) === 1, `${count(notesBefore)} → ${count(notesAfter)}`);

  section('Website analytics');
  const beacon = (body, ua = READER_UA) => call('/public/analytics/pv', { method: 'POST', body, headers: { 'user-agent': ua } });
  check('paths outside the site refused', (await beacon({ path: '/admin', language: 'en' })).status === 400);
  check('bad language refused', (await beacon({ path: '/en', language: 'fr' })).status === 400);
  await beacon({ path: '/en', language: 'en' }, 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)');
  await beacon({ path: '/en', language: 'en' }, 'Mozilla/5.0 HeadlessChrome/131.0');
  let ov = (await call('/analytics/overview', { token: sa })).json;
  check('crawlers and headless browsers are not counted', ov.totals.pageViews === 0);
  await beacon({ path: `/en/national/${A.slug}`, language: 'en', articleId: A.id, section: 'national', referrer: 'https://www.google.com/' });
  await beacon({ path: `/en/national/${A.slug}`, language: 'en', articleId: A.id, section: 'national', referrer: 'https://www.google.com/' }); // same reader reloads
  ov = (await call('/analytics/overview', { token: sa })).json;
  check('a reload by the same reader is not counted again (genuine views)', ov.totals.pageViews === 1, JSON.stringify(ov.totals));
  await beacon({ path: `/en/national/${A.slug}`, language: 'en', articleId: A.id, section: 'national', referrer: 'https://www.google.com/' }, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 SecondReader');
  await beacon({ path: '/hi', language: 'hi' }, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148');
  ov = (await call('/analytics/overview', { token: sa })).json;
  check('page views counted', ov.totals.pageViews === 3, JSON.stringify(ov.totals));
  check('visitors counted once per day without cookies', ov.totals.visitors === 3);
  check('search referrals classified', ov.sources.some((s) => s.key === 'search' && s.views === 2), JSON.stringify(ov.sources));
  check('mobile vs desktop split', ov.devices.some((d) => d.key === 'mobile') && ov.devices.some((d) => d.key === 'desktop'), JSON.stringify(ov.devices));
  check('most-read story with headline', ov.topArticles[0]?.id === A.id && ov.topArticles[0]?.views === 2 && ov.topArticles[0]?.article?.headline === 'Civic body approves revised budget', JSON.stringify(ov.topArticles));
  const hiOnly = (await call('/analytics/overview?language=hi', { token: sa })).json;
  check('language filter', hiOnly.totals.pageViews === 1);
  check('no IP addresses or user agents stored in the report', !/\d+\.\d+\.\d+\.\d+|Mozilla/.test(JSON.stringify(ov)));
  check('invalid date range refused', (await call('/analytics/overview?from=2026-12-01&to=2026-01-01', { token: sa })).json?.code === 'INVALID_RANGE');
  const csvRes = await fetch(`${B}/analytics/overview?format=csv`, { headers: { authorization: `Bearer ${sa}` } });
  const csvBytes = Buffer.from(await csvRes.arrayBuffer());
  check('CSV export (Excel-friendly: UTF-8 BOM, CRLF)', csvRes.headers.get('content-type')?.startsWith('text/csv') && csvBytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) && csvBytes.toString('utf8', 3).startsWith('Date,Page views,Visitors\r\n'));
  check('most-read shows on the public homepage', (await call('/public/home/en')).json.popular.some((c) => c.id === A.id));

  section('Public API hygiene');
  check('unknown language is 404', (await call('/public/home/fr')).status === 404);
  check('absurd page numbers are clamped, not errors', (await call('/public/latest/en?page=999999')).status === 200);
  check('non-numeric page falls back to page 1 (no server error)', (await call('/public/latest/en?page=abc')).json?.page === 1);
  check('search with only symbols returns nothing (no SQL errors)', (await call(`/public/search/en?q=${encodeURIComponent("%'_;--")}`)).json?.total === 0);
  const imgUrl = (await call(`/public/article/en/${A.slug}`)).json.image?.url;
  check('public images are signed URLs', /\/api\/v1\/files\/[0-9a-f-]+\/web\?exp=\d+&sig=/.test(imgUrl ?? ''));
  check('tampered image signature refused', (await fetch(B.replace('/api/v1', '') + imgUrl.replace(/sig=./, 'sig=X'))).status === 403);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
