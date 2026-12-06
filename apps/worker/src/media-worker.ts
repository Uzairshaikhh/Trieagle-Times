/**
 * Media worker — processes uploaded videos in the background (never inside a web request).
 *
 * Polls the database for queued videos (no Redis needed), so it runs the same way on a laptop
 * and on the server. For each video it:
 *   1. copies the preserved original from private storage to a temporary folder;
 *   2. reads technical metadata with ffprobe (duration, size, codecs, frame rate, rotation);
 *   3. makes a poster frame and stores it as a library image (thumb + web renditions);
 *   4. transcodes web-friendly H.264/AAC MP4 renditions (1080p / 720p / 360p by the short side,
 *      never upscaled), with fast start so playback and seeking begin immediately;
 *   5. swaps the new renditions in and removes the superseded ones.
 * Failures are retried (three attempts) and then marked FAILED with the reason; editors can retry.
 * Also publishes videos whose scheduled time has passed.
 *
 * FFmpeg is open source (LGPL/GPL); the binary comes from FFMPEG_PATH / FFPROBE_PATH or the
 * ffmpeg-static / ffprobe-static packages. No paid processing service is used.
 */
import { config as loadDotenv } from 'dotenv';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { getPrisma, placesTick, translationTick, type Prisma } from '@trieagle/database';
import { createStorage, storageConfigFromEnv } from '@trieagle/storage';
import { processImage } from './image-pipeline';
import { transcriptionTick } from './transcribe';

loadDotenv({ path: resolve(__dirname, '../../../.env') });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const FFMPEG = process.env.FFMPEG_PATH || (require('ffmpeg-static') as string);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const FFPROBE = process.env.FFPROBE_PATH || (require('ffprobe-static') as { path: string }).path;
const POLL_MS = Number(process.env.MEDIA_POLL_MS ?? 3000);
const MAX_ATTEMPTS = 3;
const STALE_MIN = 90;
const LADDER = [1080, 720, 360];

const prisma = getPrisma();
const storage = createStorage(storageConfigFromEnv());
const log = (msg: string, extra?: Record<string, unknown>) => console.log(JSON.stringify({ t: new Date().toISOString(), svc: 'media-worker', msg, ...extra }));

function run(cmd: string, args: string[], timeoutMs = 4 * 3600_000): Promise<string> {
  return new Promise((ok, fail) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    p.on('error', (e) => {
      clearTimeout(timer);
      fail(e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      code === 0 ? ok(out) : fail(new Error(`${cmd.split('/').pop()} exited ${code}: ${err.split('\n').filter(Boolean).slice(-3).join(' | ')}`));
    });
  });
}

interface Probe {
  streams: { codec_type: string; codec_name?: string; width?: number; height?: number; r_frame_rate?: string; bit_rate?: string; tags?: Record<string, string>; side_data_list?: { rotation?: number }[] }[];
  format: { duration?: string; bit_rate?: string; format_name?: string; size?: string };
}

async function probe(file: string): Promise<Probe> {
  return JSON.parse(await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], 120_000)) as Probe;
}

async function processVideo(id: string) {
  const v = await prisma.video.findUnique({ where: { id }, include: { media: true } });
  if (!v?.media) throw new Error('The video has no uploaded file');
  const work = join(process.env.MEDIA_TMP_DIR || tmpdir(), `tt-video-${id}-${randomUUID()}`);
  await mkdir(work, { recursive: true });
  try {
    const src = join(work, `original.${v.media.storageKey.split('.').pop()}`);
    await storage.getToFile('private', v.media.storageKey, src);

    const info = await probe(src);
    const vs = info.streams.find((s) => s.codec_type === 'video' && s.width && s.height);
    if (!vs) throw new Error('The file has no video track');
    const hasAudio = info.streams.some((s) => s.codec_type === 'audio');
    const rotation = Math.abs(Number(vs.tags?.['rotate'] ?? vs.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0)) % 180;
    const W = rotation === 90 ? vs.height! : vs.width!;
    const H = rotation === 90 ? vs.width! : vs.height!;
    const duration = Number(info.format.duration ?? 0);
    if (!(duration > 0)) throw new Error('Could not read the video duration (the file may be damaged)');
    const portrait = H > W;
    const short = Math.min(W, H);
    const rungs = LADDER.filter((n) => n <= short);
    if (!rungs.length) rungs.push(short - (short % 2));

    // Poster frame → library image (thumb + web), like any uploaded photo.
    const posterJpg = join(work, 'poster.jpg');
    await run(FFMPEG, ['-v', 'error', '-ss', String(Math.min(1.5, duration * 0.1)), '-i', src, '-frames:v', '1', '-q:v', '2', '-y', posterJpg], 300_000);
    const posterBuf = await readFile(posterJpg);
    const posterId = randomUUID();
    const month = new Date().toISOString().slice(0, 7);
    const pr: Record<string, { key: string; width: number; height: number }> = {};
    for (const [name, max] of [['web', 1600], ['thumb', 480]] as const) {
      const { data, info: i } = await sharp(posterBuf).resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      const key = `renditions/${month}/${posterId}-${name}.webp`;
      await storage.put('media', key, data, 'image/webp');
      pr[name] = { key, width: i.width, height: i.height };
    }
    const posterKey = `videos/${id}/poster-${posterId}.jpg`;
    await storage.put('private', posterKey, posterBuf, 'image/jpeg');
    const pm = await sharp(posterBuf).metadata();
    await prisma.media.create({
      data: {
        id: posterId, kind: 'IMAGE', scope: 'LIBRARY', bucket: storage.bucketName('private'), storageKey: posterKey, originalName: `${v.slug}-poster.jpg`, mimeType: 'image/jpeg',
        sizeBytes: BigInt(posterBuf.length), checksumSha256: createHash('sha256').update(posterBuf).digest('hex'), widthPx: pm.width ?? null, heightPx: pm.height ?? null,
        altTextEn: v.language === 'en' ? v.title : null, altTextHi: v.language === 'hi' ? v.title : null, captionEn: v.language === 'en' ? `Still from the video “${v.title}”` : null,
        renditions: pr as Prisma.InputJsonValue, scanStatus: 'NOT_SCANNED', uploadedById: v.createdById, assetType: 'THUMBNAIL', processingStatus: 'UPLOADED',
      },
    });

    // Web renditions.
    const run_ = randomUUID().slice(0, 8);
    const renditions: Record<string, unknown> = { poster: posterId };
    for (const r of rungs) {
      const out = join(work, `${r}.mp4`);
      const scale = portrait ? `scale=${r}:-2` : `scale=-2:${r}`;
      const args = ['-v', 'error', '-i', src, '-map', '0:v:0', ...(hasAudio ? ['-map', '0:a:0'] : []), '-vf', `${scale},format=yuv420p`, '-c:v', 'libx264', '-preset', process.env.FFMPEG_PRESET || 'veryfast', '-crf', r >= 1080 ? '23' : '24', '-profile:v', 'high', '-maxrate', r >= 1080 ? '5M' : r >= 720 ? '3M' : '1M', '-bufsize', r >= 1080 ? '10M' : r >= 720 ? '6M' : '2M', ...(hasAudio ? ['-c:a', 'aac', '-b:a', r >= 720 ? '128k' : '96k', '-ac', '2'] : ['-an']), '-movflags', '+faststart', '-max_muxing_queue_size', '1024', '-y', out];
      await run(FFMPEG, args);
      const o = await probe(out);
      const ov = o.streams.find((s) => s.codec_type === 'video')!;
      const key = `videos/${id}/${run_}/${r}p.mp4`;
      await storage.putFile('media', key, out, 'video/mp4');
      renditions[`${r}p`] = { key, width: ov.width, height: ov.height, bytes: (await stat(out)).size };
    }

    const fps = vs.r_frame_rate?.includes('/') ? Number(vs.r_frame_rate.split('/')[0]) / Number(vs.r_frame_rate.split('/')[1]) : null;
    const tech = { container: info.format.format_name, videoCodec: vs.codec_name, audioCodec: info.streams.find((s) => s.codec_type === 'audio')?.codec_name ?? null, fps: fps ? Math.round(fps * 100) / 100 : null, bitRate: Number(info.format.bit_rate ?? 0) || null, rotation, source: { width: W, height: H }, hasAudio, rungs: rungs.map((r) => `${r}p`) };
    const old = (await prisma.video.findUnique({ where: { id } }))?.renditions as Record<string, { key: string }> & { poster?: string } | null;
    await prisma.video.update({ where: { id }, data: { renditions: renditions as Prisma.InputJsonValue, widthPx: W, heightPx: H, durationSec: Math.round(duration), techInfo: tech as Prisma.InputJsonValue, processing: 'READY', processingError: null } });
    await prisma.media.update({ where: { id: v.media.id }, data: { widthPx: W, heightPx: H, durationSec: duration } });
    // Remove what the new renditions replaced (a replacement upload).
    if (old) {
      for (const [k, r] of Object.entries(old)) if (k !== 'poster' && r && typeof r === 'object' && 'key' in r) await storage.delete('media', (r as { key: string }).key).catch(() => undefined);
      if (old.poster && old.poster !== posterId) await prisma.media.delete({ where: { id: old.poster } }).catch(() => undefined);
    }
    log('video ready', { id, rungs: tech.rungs, duration: Math.round(duration) });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function publishDue() {
  const due = await prisma.video.findMany({ where: { status: 'SCHEDULED', scheduledAt: { lte: new Date() } }, select: { id: true, publishedAt: true } });
  for (const d of due) {
    await prisma.video.update({ where: { id: d.id }, data: { status: 'PUBLISHED', publishedAt: d.publishedAt ?? new Date(), scheduledAt: null } });
    await prisma.auditLog.create({ data: { action: 'video.publish.scheduled', entityType: 'Video', entityId: d.id } }).catch(() => undefined);
    log('scheduled video published', { id: d.id });
  }
}

/** A live blog with no update for 48 hours is ended automatically (it stays readable as a record). */
async function endStaleLiveBlogs() {
  const r = await prisma.liveBlog.updateMany({ where: { status: 'LIVE', updatedAt: { lt: new Date(Date.now() - 48 * 3600_000) } }, data: { status: 'ENDED', endedAt: new Date() } });
  if (r.count) log('live blogs ended after 48 h without updates', { count: r.count });
}

/** One queued library photo through the automatic pipeline (photos are quick, so they go first). */
async function imageTick() {
  await prisma.media.updateMany({ where: { processingStatus: { in: ['ANALYSING', 'EDITING', 'RESIZING', 'OPTIMISING'] }, updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } }, data: { processingStatus: 'UPLOADED' } });
  const next = await prisma.media.findFirst({ where: { kind: 'IMAGE', scope: 'LIBRARY', processingStatus: 'UPLOADED' }, orderBy: { createdAt: 'asc' }, select: { id: true, processingAttempts: true } });
  if (!next) return false;
  const claimed = await prisma.media.updateMany({ where: { id: next.id, processingStatus: 'UPLOADED' }, data: { processingStatus: 'ANALYSING', processingAttempts: { increment: 1 } } });
  if (claimed.count !== 1) return true;
  try {
    await processImage(prisma, storage, next.id, async (stage) => {
      await prisma.media.update({ where: { id: next.id }, data: { processingStatus: stage } });
    });
    log('photo processed', { id: next.id });
  } catch (e) {
    const message = (e as Error).message.slice(0, 500);
    const final = next.processingAttempts + 1 >= MAX_ATTEMPTS;
    // The original and its basic renditions stay usable either way.
    await prisma.media.update({ where: { id: next.id }, data: { processingStatus: final ? 'FAILED' : 'UPLOADED', processing: { error: message } } }).catch(() => undefined);
    log(final ? 'photo processing failed' : 'photo will retry', { id: next.id, error: message });
  }
  return true;
}

async function tick() {
  await publishDue();
  await endStaleLiveBlogs();
  // File new and edited stories / videos under State and City (cheap; a small batch each pass).
  await placesTick(prisma).catch((e) => log('places failed', { error: (e as Error).message }));
  if (await imageTick()) return true;
  // Jobs abandoned by a crashed worker go back in the queue.
  await prisma.video.updateMany({ where: { processing: 'PROCESSING', processingStartedAt: { lt: new Date(Date.now() - STALE_MIN * 60_000) } }, data: { processing: 'QUEUED' } });
  const next = await prisma.video.findFirst({ where: { processing: 'QUEUED' }, orderBy: { updatedAt: 'asc' }, select: { id: true, processingAttempts: true } });
  // Transcripts run when no video is waiting (videos must become playable first).
  if (!next) return (await transcriptionTick({ prisma, storage, ffmpeg: FFMPEG, run, log })) || (await translationTick(prisma));
  const claimed = await prisma.video.updateMany({ where: { id: next.id, processing: 'QUEUED' }, data: { processing: 'PROCESSING', processingStartedAt: new Date(), processingAttempts: { increment: 1 } } });
  if (claimed.count !== 1) return true; // another worker took it
  const t0 = Date.now();
  log('processing', { id: next.id, attempt: next.processingAttempts + 1 });
  try {
    await processVideo(next.id);
    log('done', { id: next.id, seconds: Math.round((Date.now() - t0) / 1000) });
  } catch (e) {
    const message = (e as Error).message.slice(0, 1000);
    const attempts = next.processingAttempts + 1;
    const final = attempts >= MAX_ATTEMPTS || /no video track|duration|no uploaded file/i.test(message);
    await prisma.video.update({ where: { id: next.id }, data: { processing: final ? 'FAILED' : 'QUEUED', processingError: message } }).catch(() => undefined);
    log(final ? 'failed' : 'will retry', { id: next.id, attempts, error: message });
  }
  return true;
}

async function main() {
  log('started', { ffmpeg: FFMPEG, poll: POLL_MS });
  await run(FFMPEG, ['-version'], 30_000).then((o) => log('ffmpeg ok', { version: o.split('\n')[0] }));
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  while (!stopping) {
    let busy = false;
    try {
      busy = await tick();
    } catch (e) {
      log('tick error', { error: (e as Error).message });
    }
    if (!busy) await new Promise((r) => setTimeout(r, POLL_MS));
  }
  await prisma.$disconnect();
  log('stopped');
}

void main();
