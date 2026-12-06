/**
 * Video platform in the browser: drag/choose multiple files in the admin, upload progress,
 * background processing, editing and publishing, the public video page player (real playback),
 * TRIEAGLE SHORTS (vertical feed, next / mute), a video embedded in an article, mobile layout.
 * Needs API (:4000), web (:3000), admin (:3001) and the media worker on a FRESHLY SEEDED database.
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(__dirname, '../..');
const apiRequire = createRequire(path.join(ROOT, 'apps/api/package.json'));
const workerRequire = createRequire(path.join(ROOT, 'apps/worker/package.json'));
const { authenticator } = apiRequire('otplib');
const FFMPEG = process.env.FFMPEG_PATH || workerRequire('ffmpeg-static');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const API = 'http://localhost:4000/api/v1';
const ADMIN = 'http://localhost:3001';
const WEB = 'http://localhost:3000';
const OUT = process.env.SHOTS_DIR ?? path.join(os.tmpdir(), 'tt-e2e-shots');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
async function call(p, { method = 'GET', body, token } = {}) {
  const r = await fetch(API + p, { method, headers: { 'x-tt-csrf': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-vid-ui-'));
const ff = (args) => execFileSync(FFMPEG, ['-v', 'error', '-y', ...args], { stdio: 'pipe' });

(async () => {
  let r = await call('/auth/login', { method: 'POST', body: { email: env.SEED_SUPERADMIN_EMAIL, password: env.SEED_SUPERADMIN_PASSWORD } });
  let token = r.json.accessToken;
  const SECRET = (await call('/auth/mfa/setup', { method: 'POST', token })).json.secret;
  token = (await call('/auth/mfa/enable', { method: 'POST', token, body: { code: authenticator.generate(SECRET) } })).json.accessToken;
  await call('/settings/editorial', { method: 'PUT', token, body: { allowSelfApproval: true } });
  const cats = (await call('/categories', { token })).json;
  const national = cats.find((c) => c.slug === 'national') ?? cats[0];

  const wide = path.join(tmp, 'city-council-briefing.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=500', '-t', '8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', wide]);
  const tall = path.join(tmp, 'monsoon-short.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=700', '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', tall]);
  const tall2 = path.join(tmp, 'traffic-short.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30', '-t', '5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', tall2]);

  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message.slice(0, 160)}`));
  await page.goto(ADMIN + '/login');
  await page.fill('input[name=email]', env.SEED_SUPERADMIN_EMAIL);
  await page.fill('input[name=password]', env.SEED_SUPERADMIN_PASSWORD);
  await page.click('button[type=submit]');
  await page.getByText('Two-factor verification').waitFor();
  await new Promise((res) => setTimeout(res, 30000 - (Date.now() % 30000) + 500));
  await page.fill('input[name=code]', authenticator.generate(SECRET));
  await page.click('button[type=submit]');
  await page.getByText('Published articles').waitFor();

  // ── Admin: upload several files from the computer
  await page.goto(ADMIN + '/videos');
  await page.getByTestId('video-dropzone').waitFor();
  check('Videos & Shorts page with a drag-and-drop upload area', await page.getByText('Drag and drop video files here').isVisible());
  await page.getByTestId('video-file-input').setInputFiles([wide]);
  await page.getByLabel('Type').selectOption('SHORT');
  await page.getByTestId('video-file-input').setInputFiles([tall, tall2]);
  await page.locator('[data-upload-state="queued"]').nth(2).waitFor({ timeout: 120000 });
  check('three uploads finished with progress shown', (await page.locator('[data-upload-state="queued"]').count()) === 3 && (await page.getByRole('progressbar').count()) === 3);
  await page.screenshot({ path: path.join(OUT, 'admin-video-uploads.png'), fullPage: true });

  // Wait for background processing (the grid refreshes itself).
  const t0 = Date.now();
  let list;
  for (;;) {
    list = (await call('/videos', { token })).json;
    if (list.items.length >= 3 && list.items.every((v) => v.processing === 'READY')) break;
    if (Date.now() - t0 > 240000) break;
    await new Promise((res) => setTimeout(res, 2000));
  }
  check('all three processed in the background', list.items.filter((v) => v.processing === 'READY').length === 3, list.items.map((v) => v.processing).join(','));
  await page.reload();
  await page.getByTestId('video-grid').locator('li').nth(2).waitFor();
  check('grid shows automatic thumbnails', (await page.getByTestId('video-grid').locator('img').count()) >= 3);
  check('shorts are marked', (await page.getByTestId('video-grid').getByText('Short', { exact: true }).count()) === 2);

  // ── Admin: edit and publish the full-length video
  const wideItem = list.items.find((v) => v.kind === 'STANDARD');
  await page.goto(`${ADMIN}/videos/${wideItem.id}`);
  await page.getByTestId('video-preview').waitFor();
  const prevReady = await page.getByTestId('video-preview').evaluate((v) => new Promise((ok) => { if (v.readyState >= 1) ok(v.videoWidth); else v.addEventListener('loadedmetadata', () => ok(v.videoWidth), { once: true }); setTimeout(() => ok(0), 8000); }));
  check('admin preview player loads the processed video', prevReady > 0, String(prevReady));
  await page.getByLabel('Title', { exact: true }).fill('City council briefing on monsoon readiness');
  await page.getByLabel('Category').selectOption(national.id);
  await page.getByLabel('Location').fill('Mumbai');
  await page.getByLabel('Tags (comma separated)').fill('monsoon, civic');
  await page.getByRole('button', { name: 'Save details' }).click();
  await page.getByText('Saved.').waitFor();
  await page.getByRole('button', { name: 'Publish now' }).click();
  await page.getByText('Published.').waitFor();
  check('edited and published from the editor', (await call(`/videos/${wideItem.id}`, { token })).json.status === 'PUBLISHED');
  await page.screenshot({ path: path.join(OUT, 'admin-video-editor.png'), fullPage: true });
  for (const v of list.items.filter((x) => x.kind === 'SHORT')) {
    await call(`/videos/${v.id}`, { method: 'PATCH', token, body: { title: v.title.includes('monsoon') ? 'Rain lashes the city — 60-second update' : 'Evening traffic on the sea link', categoryId: national.id } });
    await call(`/videos/${v.id}/transitions`, { method: 'POST', token, body: { action: 'publish' } });
  }

  // ── Admin: insert the video into an article
  let art = (await call('/articles', { method: 'POST', token, body: { language: 'en', headline: 'Council readies wards for the monsoon', categoryId: national.id } })).json;
  await page.goto(`${ADMIN}/articles/${art.id}`);
  await page.getByRole('button', { name: 'Add video' }).click();
  const dlg = page.getByTestId('video-dialog');
  await dlg.getByText('City council briefing on monsoon readiness').click();
  await dlg.getByLabel('Caption (optional)').fill('The council briefing in full');
  await dlg.getByRole('button', { name: 'Insert video' }).click();
  await page.locator('figure.tt-embed[data-embed="video"]').waitFor();
  check('“Add video” inserts the video block into the article editor', await page.locator('figure.tt-embed').getByText('The council briefing in full').isVisible());
  await page.screenshot({ path: path.join(OUT, 'admin-article-video.png') });
  // Publish the article through the API with the same body shape the editor produces.
  art = (await call(`/articles/${art.id}`, { token })).json;
  const text = 'Ward officers were told to clear drains, test pumps and keep emergency teams ready before the first heavy rain, the council said after a review meeting on Monday. Residents can report waterlogging through the civic helpline, which will run round the clock.';
  art = (await call(`/articles/${art.id}`, { method: 'PATCH', token, body: { expectedVersion: art.version, summary: 'Wards told to clear drains and keep pumps ready.', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, { type: 'video', attrs: { videoId: wideItem.id, caption: 'The council briefing in full' } }, { type: 'paragraph', content: [{ type: 'text', text: 'Officials will review readiness again next week.' }] }] } } })).json;
  for (const action of ['submit', 'start_review', 'approve', 'publish']) await call(`/articles/${art.id}/transitions`, { method: 'POST', token, body: { action } });

  // ── Website: video page plays
  const web = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  web.on('pageerror', (e) => errors.push(`${web.url()}: ${e.message.slice(0, 160)}`));
  const ranges = [];
  web.on('response', (res) => { if (res.url().includes('/video-file/')) ranges.push(res.status()); });
  await web.goto(`${WEB}/en/videos`);
  check('public video list shows the published video', await web.getByText('City council briefing on monsoon readiness').first().isVisible());
  await web.getByText('City council briefing on monsoon readiness').first().click();
  await web.waitForURL(/\/en\/videos\//);
  const v = web.locator('video').first();
  await v.evaluate((el) => { el.muted = true; return el.play(); });
  await web.waitForTimeout(2500);
  const played = await v.evaluate((el) => ({ t: el.currentTime, w: el.videoWidth, h: el.videoHeight }));
  check('video actually plays on the public page', played.t > 0.5 && played.w > 0, JSON.stringify(played));
  check('video streams with range requests (206)', ranges.includes(206), ranges.join(','));
  check('quality menu offered', await web.getByRole('button', { name: 'Video quality' }).isVisible());
  let counted = 0;
  for (let k = 0; k < 20 && counted < 1; k++) {
    await web.waitForTimeout(500);
    counted = (await call(`/videos/${wideItem.id}`, { token })).json.viewCount;
  }
  check('a real play is counted', counted >= 1, String(counted));
  await web.screenshot({ path: path.join(OUT, 'web-video-page.png'), fullPage: true });

  // ── Website: article with the embedded video
  await web.goto(`${WEB}/en/national/${encodeURIComponent(art.slug)}`);
  check('article shows the embedded video player', (await web.locator('figure[data-embed="video"] video').count()) === 1 && (await web.getByText('The council briefing in full').isVisible()));
  check('article shows reading time and copy link', (await web.getByText(/min read/).isVisible()) && (await web.getByTestId('copy-link').isVisible()));
  check('article lists related videos', await web.getByRole('heading', { name: 'Related videos' }).isVisible());
  await web.screenshot({ path: path.join(OUT, 'web-article-video.png'), fullPage: true });

  // ── Website: TRIEAGLE SHORTS
  await web.goto(`${WEB}/en/shorts`);
  // Computer: details · player · up next (no full-width dark panel, nothing scrolls downwards).
  const desk = web.getByTestId('shorts-desktop');
  await desk.waitFor();
  const upNext = await desk.getByRole('complementary').locator('li').count();
  check('Shorts on a computer: one short playing with the rest listed under "Up next"', upNext === 1, String(upNext));
  await web.waitForTimeout(1500);
  const first = await desk.locator('video').evaluate((el) => ({ paused: el.paused, muted: el.muted, w: el.videoWidth, h: el.videoHeight }));
  check('the first short autoplays muted in 9:16', !first.paused && first.muted && first.h > first.w, JSON.stringify(first));
  const frame = await desk.locator('[data-frame]').boundingBox();
  check('the frame is vertical (not a stretched landscape box)', frame.height > frame.width * 1.6, `${Math.round(frame.width)}x${Math.round(frame.height)}`);
  const bg = await desk.evaluate((el) => getComputedStyle(el).backgroundColor);
  check('no dark full-width panel around the video', bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent', bg);
  await web.getByTestId('shorts-mute').click();
  check('unmute button works', await desk.locator('video').evaluate((el) => !el.muted));
  const startUrl = web.url();
  const y0 = await web.evaluate(() => scrollY);
  const firstSrc = await desk.locator('video').getAttribute('src');
  await web.getByTestId('shorts-next').click();
  await web.waitForTimeout(1500);
  check('next switches the short in place (link updates, page does not scroll down)', web.url() !== startUrl && web.url().includes('start=') && (await desk.locator('video').getAttribute('src')) !== firstSrc && (await web.evaluate(() => scrollY)) === y0);
  await web.keyboard.press('ArrowLeft');
  await web.waitForTimeout(1200);
  check('arrow keys navigate', (await desk.locator('video').getAttribute('src')) === firstSrc);
  await web.screenshot({ path: path.join(OUT, 'web-shorts.png') });

  // ── Mobile
  const m = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await m.goto(`${WEB}/en/shorts`);
  await m.getByTestId('shorts-feed').waitFor();
  const sw = await m.evaluate(() => document.documentElement.scrollWidth);
  check('Shorts on a phone: no sideways scroll', sw <= 391, String(sw));
  await m.getByTestId('shorts-feed').evaluate((el) => el.scrollBy(0, el.clientHeight));
  await m.waitForTimeout(1500);
  check('swiping up shows the next short', m.url().includes('start='));
  await m.screenshot({ path: path.join(OUT, 'mobile-shorts.png') });
  await m.goto(`${WEB}/en/videos`);
  check('video list on a phone: no sideways scroll', (await m.evaluate(() => document.documentElement.scrollWidth)) <= 391);

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\nScreenshots: ${OUT}\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
