/**
 * Speech-to-text for videos and podcast episodes, at zero cost: the audio is extracted with FFmpeg
 * and sent to a Whisper server running on the publisher's OWN machine or office network
 * (OpenAI-compatible endpoint /v1/audio/transcriptions, e.g. faster-whisper-server / speaches,
 * or whisper.cpp's server). No external or paid service can be configured: only loopback and
 * private addresses are accepted. Switched off by default (Settings → AI assistance).
 *
 * The transcript is a draft: editors correct it and approve it before readers see it.
 */
import { readFile, rm, mkdir } from 'node:fs/promises';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { getPrisma } from '@trieagle/database';
import type { createStorage } from '@trieagle/storage';

type Prisma = ReturnType<typeof getPrisma>;
type Storage = ReturnType<typeof createStorage>;
interface Ctx {
  prisma: Prisma;
  storage: Storage;
  ffmpeg: string;
  run: (cmd: string, args: string[], timeoutMs?: number) => Promise<string>;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}
interface Policy { enabled: boolean; endpoint: string; model: string }
const MAX_ATTEMPTS = 3;
const STALE_MIN = 120;

function isLocal(endpoint: string) {
  try {
    const u = new URL(endpoint);
    const h = u.hostname.replace(/^\[|\]$/g, '');
    return ['http:', 'https:'].includes(u.protocol) && (h === 'localhost' || h === 'host.docker.internal' || h === '::1' || h.endsWith('.local') || (isIP(h) === 4 && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)));
  } catch {
    return false;
  }
}

async function policy(prisma: Prisma): Promise<Policy | null> {
  const s = await prisma.systemSetting.findUnique({ where: { key: 'ai.policy' } });
  const t = (s?.value as { transcription?: Partial<Policy> } | null)?.transcription;
  if (!t?.enabled || !t.endpoint || !t.model) return null;
  return isLocal(t.endpoint) ? { enabled: true, endpoint: t.endpoint, model: t.model } : null;
}

/** Where the original audio/video file lives (private bucket). */
async function sourceKey(prisma: Prisma, type: string, id: string): Promise<string> {
  if (type === 'VIDEO') {
    const v = await prisma.video.findUnique({ where: { id }, include: { media: true } });
    if (!v) throw new Error('The video no longer exists');
    if (!v.media) throw new Error('Only uploaded videos can be transcribed (YouTube/Vimeo links have no file here)');
    return v.media.storageKey;
  }
  const e = await prisma.podcastEpisode.findUnique({ where: { id } });
  if (!e) throw new Error('The episode no longer exists');
  const m = await prisma.media.findUnique({ where: { id: e.audioMediaId } });
  if (!m) throw new Error('The episode audio file is missing');
  return m.storageKey;
}

/** One queued transcript per call. Returns true when something was done. */
export async function transcriptionTick(c: Ctx): Promise<boolean> {
  const p = await policy(c.prisma);
  if (!p) return false; // switched off: requests wait in the queue
  await c.prisma.transcript.updateMany({ where: { status: 'PROCESSING', startedAt: { lt: new Date(Date.now() - STALE_MIN * 60_000) } }, data: { status: 'QUEUED' } });
  const next = await c.prisma.transcript.findFirst({ where: { status: 'QUEUED' }, orderBy: { updatedAt: 'asc' } });
  if (!next) return false;
  const claimed = await c.prisma.transcript.updateMany({ where: { id: next.id, status: 'QUEUED' }, data: { status: 'PROCESSING', startedAt: new Date(), attempts: { increment: 1 } } });
  if (claimed.count !== 1) return true;
  const work = join(tmpdir(), `tt-asr-${randomUUID()}`);
  await mkdir(work, { recursive: true });
  const t0 = Date.now();
  try {
    const key = await sourceKey(c.prisma, next.subjectType, next.subjectId);
    const src = join(work, `source.${key.split('.').pop() ?? 'bin'}`);
    await c.storage.getToFile('private', key, src);
    const wav = join(work, 'audio.wav');
    // 16 kHz mono PCM: what Whisper models expect (at most 4 hours).
    await c.run(c.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vn', '-ac', '1', '-ar', '16000', '-t', '14400', '-c:a', 'pcm_s16le', wav]);
    const fd = new FormData();
    fd.append('file', new Blob([await readFile(wav)], { type: 'audio/wav' }), 'audio.wav');
    fd.append('model', p.model);
    fd.append('language', next.language);
    fd.append('response_format', 'verbose_json');
    fd.append('temperature', '0');
    const r = await fetch(`${p.endpoint.replace(/\/$/, '')}/v1/audio/transcriptions`, { method: 'POST', body: fd, signal: AbortSignal.timeout(4 * 3600_000) });
    if (!r.ok) throw new Error(`Speech-to-text server answered HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = (await r.json()) as { text?: string; segments?: { start: number; end: number; text: string }[] };
    const segments = (j.segments ?? []).map((s) => ({ start: Math.round(s.start * 10) / 10, end: Math.round(s.end * 10) / 10, text: String(s.text ?? '').trim() })).filter((s) => s.text);
    const text = (j.text ?? segments.map((s) => s.text).join(' ')).trim();
    if (!text) throw new Error('No speech was recognised in this file');
    await c.prisma.transcript.update({ where: { id: next.id }, data: { status: 'READY', text, segments, model: p.model, error: null, edited: false } });
    c.log('transcript ready', { id: next.id, seconds: Math.round((Date.now() - t0) / 1000), chars: text.length });
  } catch (e) {
    const failed = next.attempts + 1 >= MAX_ATTEMPTS;
    await c.prisma.transcript.update({ where: { id: next.id }, data: { status: failed ? 'FAILED' : 'QUEUED', error: (e as Error).message.slice(0, 500) } });
    c.log('transcript failed', { id: next.id, attempt: next.attempts + 1, error: (e as Error).message });
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
  return true;
}
