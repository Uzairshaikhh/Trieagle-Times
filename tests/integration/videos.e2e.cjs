/**
 * Video platform: direct resumable uploads, content validation, background processing (FFmpeg),
 * streaming with HTTP Range, editorial workflow and permissions, Shorts, YouTube/Vimeo links,
 * scheduling, view counts, deletion rules. Real video files are generated with FFmpeg.
 * Needs API (:4000) + media worker on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const workerRequire = createRequire(path.join(ROOT, 'apps/worker/package.json'));
const { authenticator } = apiRequire('otplib');
const FFMPEG = process.env.FFMPEG_PATH || workerRequire('ffmpeg-static');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const B = 'http://localhost:4000/api/v1';
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const section = (s) => console.log(`\n── ${s}`);
async function call(p, { method = 'GET', body, token, raw, headers = {} } = {}) {
  const r = await fetch(B + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(raw ? { 'content-type': 'application/octet-stream' } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => null), headers: r.headers };
}
const used = new Map();
const code = async (secret) => {
  const step = () => Math.floor(Date.now() / 30000);
  if (used.get(secret) === step()) await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 300));
  used.set(secret, step());
  return authenticator.generate(secret);
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-videos-'));
const ff = (args) => execFileSync(FFMPEG, ['-v', 'error', '-y', ...args], { stdio: 'pipe' });

/** Uploads a file in chunks; options let a test skip chunks, send them out of order or stop. */
async function upload(token, file, init, { order, stopAfter } = {}) {
  const size = fs.statSync(file).size;
  const r = await call('/video-uploads', { method: 'POST', token, body: { fileName: path.basename(file), sizeBytes: size, mimeType: 'video/mp4', ...init } });
  if (r.status !== 201) return { init: r };
  const up = r.json;
  const buf = fs.readFileSync(file);
  const idx = order ?? Array.from({ length: up.chunks }, (_, i) => i);
  let sent = 0;
  for (const i of idx) {
    if (stopAfter !== undefined && sent >= stopAfter) break;
    const part = buf.subarray(i * up.chunkSize, Math.min(size, (i + 1) * up.chunkSize));
    const c = await call(`/video-uploads/${up.id}/chunks/${i}`, { method: 'PUT', token, raw: part });
    if (c.status !== 200) return { init: r, up, chunkError: c };
    sent++;
  }
  return { init: r, up };
}
async function waitFor(token, id, pred, ms = 240000) {
  const t0 = Date.now();
  let v;
  while (Date.now() - t0 < ms) {
    v = (await call(`/videos/${id}`, { token })).json;
    if (pred(v)) return v;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return v;
}

(async () => {
  section('Setup');
  let sa = (await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD, panel: 'super-admin' } })).json.accessToken;
  const S = (await call('/auth/mfa/setup', { method: 'POST', token: sa })).json.secret;
  sa = (await call('/auth/mfa/enable', { method: 'POST', token: sa, body: { code: await code(S) } })).json.accessToken;
  const made = (await call('/admin-accounts', { method: 'POST', token: sa, body: { email: 'video.desk@example.com', displayName: 'Video Desk', permissions: ['videos.read', 'videos.create', 'videos.update', 'videos.delete', 'media.read', 'media.upload', 'articles.read', 'articles.create', 'articles.update'] } })).json;
  let na = (await call('/auth/login', { method: 'POST', body: { email: 'video.desk@example.com', password: made.temporaryPassword, panel: 'admin' } })).json.accessToken;
  await call('/auth/password', { method: 'POST', token: na, body: { currentPassword: made.temporaryPassword, newPassword: 'Video-Desk-Password-2026!' } });
  na = (await call('/auth/login', { method: 'POST', body: { email: 'video.desk@example.com', password: 'Video-Desk-Password-2026!', panel: 'admin' } })).json.accessToken;
  const NS = (await call('/auth/mfa/setup', { method: 'POST', token: na })).json.secret;
  na = (await call('/auth/mfa/enable', { method: 'POST', token: na, body: { code: await code(NS) } })).json.accessToken;
  const cats = (await call('/categories', { token: sa })).json;
  const sports = cats.find((c) => c.slug === 'sports') ?? cats[0];

  // Real test files.
  const landscape = path.join(tmp, 'press-conference.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', landscape]);
  const vertical = path.join(tmp, 'ground-report.mov');
  ff(['-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=660', '-t', '5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-f', 'mov', vertical]);
  const webm = path.join(tmp, 'explainer.webm');
  ff(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-t', '3', '-c:v', 'libvpx', '-b:v', '500k', webm]);
  const big = path.join(tmp, 'documentary.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-t', '12', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '16M', '-pix_fmt', 'yuv420p', big]);
  const fake = path.join(tmp, 'not-a-video.mp4');
  fs.writeFileSync(fake, Buffer.alloc(4096, 'This is a text file renamed to .mp4 '));
  const broken = path.join(tmp, 'damaged.mp4');
  fs.writeFileSync(broken, Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(200000, 7)]));
  check('test videos generated (MP4, vertical MOV, WebM, a multi-chunk 1080p file)', [landscape, vertical, webm, big].every((f) => fs.statSync(f).size > 10000) && fs.statSync(big).size > 16 * 1024 * 1024, `${(fs.statSync(big).size / 1048576).toFixed(1)} MB`);

  section('Upload validation');
  const lim = (await call('/video-uploads/limits', { token: na })).json;
  check('limits are configurable and reported', lim.maxBytes >= 1024 * 1024 * 1024 && lim.chunkBytes === 8 * 1024 * 1024 && lim.accepted.includes('mov'));
  let r = await call('/video-uploads', { method: 'POST', token: na, body: { fileName: 'huge.mp4', sizeBytes: lim.maxBytes + 1, language: 'en' } });
  check('a file over the limit is refused before uploading', r.status === 413 && r.json?.code === 'FILE_TOO_LARGE');
  r = await call('/video-uploads', { method: 'POST', token: na, body: { fileName: 'virus.exe', sizeBytes: 1000, language: 'en' } });
  check('a non-video extension is refused', r.json?.code === 'UNSUPPORTED_TYPE');
  const f1 = await upload(na, fake, { language: 'en' });
  r = await call(`/video-uploads/${f1.up.id}/complete`, { method: 'POST', token: na });
  check('a renamed non-video file is rejected by its content', r.json?.code === 'NOT_A_VIDEO', JSON.stringify(r.json).slice(0, 120));

  section('Resumable upload (pause, resume, retry, out of order)');
  const bigSize = fs.statSync(big).size;
  const part = await upload(na, big, { language: 'en', kind: 'STANDARD' }, { order: [2, 0], stopAfter: 2 });
  check('chunks can arrive out of order', !part.chunkError, JSON.stringify(part.chunkError?.json ?? ''));
  let st = (await call(`/video-uploads/${part.up.id}`, { token: na })).json;
  check('upload status shows what has arrived (paused part-way)', st.received.join(',') === '0,2' && st.chunks === Math.ceil(bigSize / (8 * 1024 * 1024)));
  r = await call(`/video-uploads/${part.up.id}/complete`, { method: 'POST', token: na });
  check('completing with missing chunks is refused and lists them', r.json?.code === 'CHUNKS_MISSING' && r.json.details.includes(1));
  const buf = fs.readFileSync(big);
  r = await call(`/video-uploads/${part.up.id}/chunks/1`, { method: 'PUT', token: na, raw: buf.subarray(8 * 1024 * 1024, 8 * 1024 * 1024 + 100) });
  check('a truncated chunk is rejected (size checked)', r.json?.code === 'BAD_CHUNK_SIZE');
  r = await call(`/video-uploads/${part.up.id}/chunks/2`, { method: 'PUT', token: na, raw: buf.subarray(16 * 1024 * 1024) });
  check('re-sending a chunk (retry) is accepted', r.status === 200);
  r = await call(`/video-uploads/${part.up.id}/chunks/1`, { method: 'PUT', token: na, raw: buf.subarray(8 * 1024 * 1024, 16 * 1024 * 1024) });
  r = await call(`/video-uploads/${part.up.id}/complete`, { method: 'POST', token: na });
  check('resumed upload completes and is queued for processing', r.json?.processing === 'QUEUED' && r.json.sizeBytes === bigSize, JSON.stringify(r.json).slice(0, 160));
  const bigId = r.json.videoId;

  const cancelMe = await upload(na, landscape, { language: 'en' }, { stopAfter: 0 });
  r = await call(`/video-uploads/${cancelMe.up.id}`, { method: 'DELETE', token: na });
  check('an upload can be cancelled (its empty video is removed)', r.json?.status === 'CANCELLED' && (await call(`/videos/${cancelMe.up.videoId}`, { token: na })).status === 404);

  section('Multiple uploads and processing');
  const u1 = await upload(na, landscape, { language: 'en', kind: 'STANDARD' });
  const c1 = (await call(`/video-uploads/${u1.up.id}/complete`, { method: 'POST', token: na })).json;
  const u2 = await upload(na, vertical, { language: 'hi', kind: 'SHORT' });
  const c2 = (await call(`/video-uploads/${u2.up.id}/complete`, { method: 'POST', token: na })).json;
  const u3 = await upload(na, webm, { language: 'en', kind: 'STANDARD' });
  const c3 = (await call(`/video-uploads/${u3.up.id}/complete`, { method: 'POST', token: na })).json;
  check('MP4, MOV and WebM uploads all accepted', c1.mime === 'video/mp4' && c2.mime === 'video/quicktime' && c3.mime === 'video/webm', [c1.mime, c2.mime, c3.mime].join(' '));
  const ub = await upload(na, broken, { language: 'en' });
  const cb = (await call(`/video-uploads/${ub.up.id}/complete`, { method: 'POST', token: na })).json;

  const v1 = await waitFor(na, c1.videoId, (v) => ['READY', 'FAILED'].includes(v.processing));
  check('MP4 processed in the background (READY)', v1.processing === 'READY', v1.processingError ?? '');
  check('duration and size extracted', v1.durationSec === 6 && v1.widthPx === 1280 && v1.heightPx === 720, `${v1.durationSec}s ${v1.widthPx}x${v1.heightPx}`);
  check('web renditions made without upscaling (720p + 360p)', v1.sources.map((s) => s.name).join(',') === '720p,360p', v1.sources.map((s) => s.name).join(','));
  check('technical metadata recorded', v1.techInfo?.videoCodec === 'h264' && v1.techInfo.hasAudio === true && v1.techInfo.fps === 25);
  check('a poster thumbnail generated automatically', typeof v1.thumbnail === 'string' && v1.thumbnail.includes('/files/'));
  const thumbRes = await fetch(`http://localhost:4000${v1.thumbnail}`);
  check('thumbnail image is served', thumbRes.status === 200 && (thumbRes.headers.get('content-type') ?? '').startsWith('image/'));
  const v2 = await waitFor(na, c2.videoId, (v) => ['READY', 'FAILED'].includes(v.processing));
  check('vertical MOV keeps its 9:16 shape', v2.processing === 'READY' && v2.heightPx === 1280 && v2.widthPx === 720 && v2.sources[0].height > v2.sources[0].width, `${v2.widthPx}x${v2.heightPx}`);
  const v3 = await waitFor(na, c3.videoId, (v) => ['READY', 'FAILED'].includes(v.processing));
  check('WebM converted to web MP4', v3.processing === 'READY' && v3.sources.some((s) => s.name === '360p'));
  const vb = await waitFor(na, bigId, (v) => ['READY', 'FAILED'].includes(v.processing));
  check('1080p source gets 1080p / 720p / 360p', vb.sources.map((s) => s.name).join(',') === '1080p,720p,360p', vb.sources.map((s) => s.name).join(','));
  const vbad = await waitFor(na, cb.videoId, (v) => ['READY', 'FAILED'].includes(v.processing));
  check('a damaged video fails processing with a reason', vbad.processing === 'FAILED' && Boolean(vbad.processingError), vbad.processingError ?? vbad.processing);
  r = await call(`/videos/${cb.videoId}/retry-processing`, { method: 'POST', token: na });
  check('failed processing can be retried', r.json?.processing === 'QUEUED');

  section('Streaming');
  const src = v1.sources[0];
  r = await fetch(`http://localhost:4000${src.url}`, { headers: { range: 'bytes=0-1023' } });
  check('staff preview streams with a signed link (206 partial content)', r.status === 206 && r.headers.get('content-range')?.startsWith('bytes 0-1023/') && (await r.arrayBuffer()).byteLength === 1024);
  r = await fetch(`http://localhost:4000/api/v1/public/video-file/${c1.videoId}/720p`);
  check('an unpublished video cannot be streamed without a signature', r.status === 404);
  r = await fetch(`http://localhost:4000${src.url.replace(/sig=[^&]+/, 'sig=forged')}`);
  check('a forged signature is refused', r.status === 404);

  section('Metadata and workflow');
  const reporter = (await call('/reporters', { method: 'POST', token: sa, body: { displayNameEn: 'Asha Kulkarni', displayNameHi: 'आशा कुलकर्णी' } })).json;
  r = await call(`/videos/${c1.videoId}`, { method: 'PATCH', token: na, body: { title: 'Mayor answers questions on water supply', description: 'Full press conference.', categoryId: sports.id, reporterId: reporter?.id, location: 'Mumbai', tags: ['civic', 'water', 'civic'], copyright: '© Trieagle Times', sourceInfo: 'Own footage', seoTitle: 'Mayor on water supply', seoDescription: 'Watch the press conference.', isFeatured: true } });
  check('metadata saved (tags de-duplicated)', r.json?.title === 'Mayor answers questions on water supply' && r.json.tags.join(',') === 'civic,water' && r.json.location === 'Mumbai' && r.json.isFeatured === true, JSON.stringify(r.json).slice(0, 160));
  r = await call(`/videos/${c1.videoId}/transitions`, { method: 'POST', token: na, body: { action: 'publish' } });
  check('Normal Admin without publishing permission cannot publish', r.status === 403);
  r = await call(`/videos/${c1.videoId}/transitions`, { method: 'POST', token: na, body: { action: 'submit' } });
  check('Normal Admin submits for review', r.json?.status === 'PENDING_REVIEW');
  r = await call(`/videos/${c1.videoId}/transitions`, { method: 'POST', token: sa, body: { action: 'reject' } });
  check('rejecting needs a note', r.json?.code === 'COMMENT_REQUIRED');
  r = await call(`/videos/${c1.videoId}/transitions`, { method: 'POST', token: sa, body: { action: 'approve' } });
  check('Super Admin approves', r.json?.status === 'APPROVED');
  r = await call(`/videos/${c1.videoId}/transitions`, { method: 'POST', token: sa, body: { action: 'publish' } });
  check('Super Admin publishes', r.json?.status === 'PUBLISHED');
  r = await fetch(`http://localhost:4000/api/v1/public/video-file/${c1.videoId}/720p`, { headers: { range: 'bytes=0-' } });
  check('published video streams publicly (range, cacheable)', r.status === 206 && (r.headers.get('cache-control') ?? '').includes('public') && r.headers.get('accept-ranges') === 'bytes');
  const pub = (await call('/public/videos/en')).json;
  const mine = pub.items.find((x) => x.slug === r.url?.split('/').pop() || x.title === 'Mayor answers questions on water supply');
  check('listed on the public video page with sources and poster', mine && mine.sources.length === 2 && mine.thumbnail && mine.reporter?.name === 'Asha Kulkarni' && mine.category, JSON.stringify(mine ?? pub).slice(0, 200));
  const one = (await call(`/public/video/en/${encodeURIComponent(mine.slug)}`)).json;
  check('public video page data', one.title === mine.title && Array.isArray(one.more));
  r = await call(`/public/video-view/${c1.videoId}`, { method: 'POST' });
  r = await call(`/public/video-view/${c1.videoId}`, { method: 'POST' });
  check('real plays are counted', (await call(`/videos/${c1.videoId}`, { token: sa })).json.viewCount === 2);
  r = await call(`/public/video-view/${c2.videoId}`, { method: 'POST' });
  check('views of unpublished videos are not counted', r.json?.counted === false);

  section('Shorts');
  await call(`/videos/${c2.videoId}`, { method: 'PATCH', token: na, body: { title: 'बारिश के बाद सड़कों का हाल', categoryId: sports.id } });
  await call(`/videos/${c2.videoId}/transitions`, { method: 'POST', token: sa, body: { action: 'publish' } });
  await call(`/videos/${bigId}`, { method: 'PATCH', token: na, body: { title: 'Documentary trailer', alsoShort: true } });
  await call(`/videos/${bigId}/transitions`, { method: 'POST', token: sa, body: { action: 'publish' } });
  const shortsHi = (await call('/public/shorts/hi')).json;
  check('Hindi Shorts feed has the vertical short', shortsHi.items.some((x) => x.title === 'बारिश के बाद सड़कों का हाल' && x.height > x.width));
  const shortsEn = (await call('/public/shorts/en')).json;
  check('a full-length video marked “also a short” joins the Shorts feed', shortsEn.items.some((x) => x.title === 'Documentary trailer' && x.isShort && x.width > x.height));
  const startAt = (await call(`/public/shorts/hi?start=${encodeURIComponent(shortsHi.items[0].slug)}`)).json;
  check('Shorts feed can start at a chosen short', startAt.items[0].slug === shortsHi.items[0].slug);

  section('External videos');
  r = await call('/videos', { method: 'POST', token: na, body: { language: 'en', title: 'Budget explainer (YouTube)', url: 'https://youtu.be/dQw4w9WgXcQ' } });
  check('YouTube link added (privacy-enhanced player)', r.json?.provider === 'YOUTUBE' && r.json.embedUrl.startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'));
  const yt = r.json.id;
  r = await call('/videos', { method: 'POST', token: na, body: { language: 'en', title: 'Festival film (Vimeo)', url: 'https://vimeo.com/76979871' } });
  check('Vimeo link added (do-not-track player)', r.json?.provider === 'VIMEO' && r.json.embedUrl === 'https://player.vimeo.com/video/76979871?dnt=1');
  r = await call('/videos', { method: 'POST', token: na, body: { language: 'en', title: 'Bad link', url: 'https://example.com/clip.mp4' } });
  check('unsupported links refused', r.json?.code === 'INVALID_VIDEO_LINK');
  r = await call(`/videos/${yt}/transitions`, { method: 'POST', token: sa, body: { action: 'schedule', scheduledAt: new Date(Date.now() + 70_000).toISOString() } });
  check('a video can be scheduled', r.json?.status === 'SCHEDULED');
  const sched = await waitFor(sa, yt, (v) => v.status === 'PUBLISHED', 150000);
  check('the media worker publishes it at the scheduled time', sched.status === 'PUBLISHED');

  section('Articles, unpublishing and deletion');
  let a = (await call('/articles', { method: 'POST', token: sa, body: { language: 'en', headline: 'Water supply plan explained', categoryId: sports.id } })).json;
  const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The mayor explained the plan at a press conference on Monday, answering questions from residents about supply hours, new pipelines, tanker routes and the repair schedule for the old reservoir before the monsoon. Officials said the work would be finished in stages so that no ward is left without water for more than a few hours at a time.' }] }, { type: 'video', attrs: { videoId: c1.videoId, caption: 'Press conference', credit: 'Trieagle Times' } }] };
  a = (await call(`/articles/${a.id}`, { method: 'PATCH', token: sa, body: { expectedVersion: a.version, summary: 'A summary long enough to publish this story.', body } })).json;
  check('an uploaded video can be embedded in an article', JSON.stringify(a.body ?? '').includes(c1.videoId), JSON.stringify(a).slice(0, 200));
  await call('/settings/editorial', { method: 'PUT', token: sa, body: { allowSelfApproval: true } });
  const steps = [];
  for (const action of ['submit', 'start_review', 'approve', 'publish']) steps.push((await call(`/articles/${a.id}/transitions`, { method: 'POST', token: sa, body: { action } })).json);
  const art = (await call(`/public/article/en/${encodeURIComponent(a.slug)}`)).json;
  const vNode = art?.body?.content?.find((n) => n.type === 'video');
  check('the published article carries the playable video', vNode?.attrs?.sources?.[0]?.url?.includes('/api/v1/public/video-file/' + c1.videoId) && vNode.attrs.caption === 'Press conference', JSON.stringify(steps.map((x) => x?.status ?? x?.code ?? x?.message)) + ' ' + JSON.stringify(art ?? '').slice(0, 160));
  check('article page shows reading time and related videos', art?.readingMinutes >= 1 && Array.isArray(art.relatedVideos));
  r = await call(`/videos/${c1.videoId}`, { method: 'DELETE', token: sa });
  check('a published video cannot be deleted', r.json?.code === 'PUBLISHED');
  await call(`/videos/${c1.videoId}/transitions`, { method: 'POST', token: sa, body: { action: 'unpublish' } });
  r = await fetch(`http://localhost:4000/api/v1/public/video-file/${c1.videoId}/720p`);
  check('unpublished: no longer streams publicly', r.status === 404);
  r = await call(`/videos/${c1.videoId}`, { method: 'DELETE', token: sa });
  check('a video used in a published article cannot be deleted', r.json?.code === 'IN_USE', JSON.stringify(r.json).slice(0, 120));
  r = await call(`/videos/${c3.videoId}`, { method: 'DELETE', token: na });
  check('an unused draft video can be deleted', r.status === 204 && (await call(`/videos/${c3.videoId}`, { token: na })).status === 404);

  section('Replace file');
  const rep = await upload(na, landscape, { videoId: c2.videoId });
  r = await call(`/video-uploads/${rep.up.id}/complete`, { method: 'POST', token: na });
  check('a new file can replace a video (re-processed, still published)', r.json?.processing === 'QUEUED' && (await call(`/videos/${c2.videoId}`, { token: na })).json.status === 'PUBLISHED');
  const v2b = await waitFor(na, c2.videoId, (v) => v.processing === 'READY' && v.widthPx === 1280);
  check('replacement processed; old renditions swapped', v2b.widthPx === 1280 && v2b.sources[0].name === '720p');

  const audit = JSON.stringify((await call('/audit?action=video.&pageSize=100', { token: sa })).json);
  check('audit: upload, publish, delete, replace', ['video.upload.complete', 'video.publish', 'video.delete', 'video.file.replace', 'video.publish.scheduled'].every((x) => audit.includes(x)));

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
