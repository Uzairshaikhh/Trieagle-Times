import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { slugify } from '@trieagle/validation';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { ENV, type Env } from '../config/env.js';
import { sniffVideo } from '../media/sniff.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import type { InitUploadDto } from './videos.dto.js';

/** Chunk size for resumable uploads: small enough to retry cheaply, large enough to be fast. */
export const CHUNK_BYTES = 8 * 1024 * 1024;
const ALLOWED_EXT = ['mp4', 'mov', 'm4v', 'webm', 'mkv'];
const STALE_HOURS = 48;

/**
 * Resumable direct video uploads. The browser sends the file in numbered chunks; any chunk can be
 * re-sent (retry), the upload can stop and continue later (pause / resume) and be cancelled.
 * On completion the file is identified by its content (never by its name), stored privately as the
 * preserved original, and queued for the media worker. Nothing is transcoded inside a web request.
 */
@Injectable()
export class VideoUploadsService {
  private readonly logger = new Logger(VideoUploadsService.name);
  private readonly root: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.root = env.UPLOAD_TMP_DIR || join(tmpdir(), 'trieagle-uploads');
  }

  limits() {
    return { maxBytes: this.env.VIDEO_MAX_UPLOAD_MB * 1024 * 1024, chunkBytes: CHUNK_BYTES, accepted: ALLOWED_EXT };
  }

  private dir(id: string) {
    return join(this.root, id);
  }

  private async received(id: string): Promise<number[]> {
    try {
      return (await readdir(this.dir(id))).filter((f) => /^\d+\.part$/.test(f)).map((f) => Number(f.split('.')[0])).sort((a, b) => a - b);
    } catch {
      return [];
    }
  }

  private async own(id: string, u: AuthenticatedUser) {
    const up = await this.prisma.videoUpload.findUnique({ where: { id } });
    if (!up) throw new NotFoundException({ message: 'Upload not found', code: 'UPLOAD_NOT_FOUND' });
    if (up.userId !== u.id && !u.roles.some((r) => r.key === 'SUPER_ADMIN')) throw new ForbiddenException({ message: 'This upload belongs to someone else', code: 'NOT_OWNER' });
    return up;
  }

  private async uniqueSlug(language: 'en' | 'hi', title: string) {
    const base = slugify(title, 80) || 'video';
    for (let i = 1; ; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      if (!(await this.prisma.video.findUnique({ where: { language_slug: { language, slug } } }))) return slug;
    }
  }

  /** Removes abandoned uploads (older than two days) and their temporary chunks. */
  private async sweep() {
    const old = await this.prisma.videoUpload.findMany({ where: { status: 'OPEN', updatedAt: { lt: new Date(Date.now() - STALE_HOURS * 3600_000) } }, take: 50 });
    for (const up of old) {
      await rm(this.dir(up.id), { recursive: true, force: true });
      await this.prisma.videoUpload.update({ where: { id: up.id }, data: { status: 'CANCELLED', error: 'Abandoned (no activity for two days)' } });
    }
  }

  async init(dto: InitUploadDto, u: AuthenticatedUser) {
    void this.sweep().catch((e) => this.logger.warn(`sweep: ${(e as Error).message}`));
    const { maxBytes } = this.limits();
    if (dto.sizeBytes > maxBytes) throw new PayloadTooLargeException({ message: `This file is ${(dto.sizeBytes / 1048576).toFixed(0)} MB; the limit is ${this.env.VIDEO_MAX_UPLOAD_MB} MB.`, code: 'FILE_TOO_LARGE' });
    const ext = dto.fileName.toLowerCase().split('.').pop() ?? '';
    if (!ALLOWED_EXT.includes(ext)) throw new BadRequestException({ message: `Upload a video file (${ALLOWED_EXT.join(', ').toUpperCase()}).`, code: 'UNSUPPORTED_TYPE' });

    let videoId = dto.videoId;
    if (videoId) {
      const v = await this.prisma.video.findUnique({ where: { id: videoId } });
      if (!v) throw new NotFoundException({ message: 'Video not found', code: 'VIDEO_NOT_FOUND' });
      if (v.status === 'ARCHIVED') throw new ConflictException({ message: 'Restore the video before replacing its file', code: 'ARCHIVED' });
      if (await this.prisma.videoUpload.findFirst({ where: { videoId, status: 'OPEN' } })) throw new ConflictException({ message: 'A file is already being uploaded for this video', code: 'UPLOAD_IN_PROGRESS' });
    } else {
      if (!dto.language) throw new BadRequestException({ message: 'Choose the language', code: 'LANGUAGE_REQUIRED' });
      const base = dto.fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const title = (base.length >= 3 ? base : `Video ${base}`).slice(0, 200);
      const v = await this.prisma.video.create({
        data: { language: dto.language, kind: dto.kind ?? 'STANDARD', title, slug: await this.uniqueSlug(dto.language, title), provider: 'UPLOAD', status: 'DRAFT', processing: 'UPLOADING', createdById: u.id },
      });
      videoId = v.id;
    }
    const up = await this.prisma.videoUpload.create({ data: { videoId, userId: u.id, fileName: dto.fileName, mimeType: dto.mimeType ?? 'application/octet-stream', sizeBytes: BigInt(dto.sizeBytes), chunkSize: CHUNK_BYTES } });
    await mkdir(this.dir(up.id), { recursive: true });
    await this.audit.log({ action: 'video.upload.start', actorId: u.id, entityType: 'Video', entityId: videoId, metadata: { uploadId: up.id, fileName: dto.fileName, sizeBytes: dto.sizeBytes } });
    return this.view(up.id, up);
  }

  private chunkCount(size: bigint, chunk: number) {
    return Math.max(1, Math.ceil(Number(size) / chunk));
  }

  async view(id: string, row?: Awaited<ReturnType<PrismaService['videoUpload']['findUnique']>>) {
    const up = row ?? (await this.prisma.videoUpload.findUnique({ where: { id } }));
    if (!up) throw new NotFoundException();
    return { id: up.id, videoId: up.videoId, fileName: up.fileName, sizeBytes: Number(up.sizeBytes), chunkSize: up.chunkSize, chunks: this.chunkCount(up.sizeBytes, up.chunkSize), received: await this.received(up.id), status: up.status, error: up.error };
  }

  async status(id: string, u: AuthenticatedUser) {
    await this.own(id, u);
    return this.view(id);
  }

  async chunk(id: string, index: number, body: unknown, u: AuthenticatedUser) {
    const up = await this.own(id, u);
    if (up.status !== 'OPEN') throw new ConflictException({ message: `This upload is ${up.status.toLowerCase()}`, code: 'UPLOAD_CLOSED' });
    const total = this.chunkCount(up.sizeBytes, up.chunkSize);
    if (!Number.isInteger(index) || index < 0 || index >= total) throw new BadRequestException({ message: 'Chunk number out of range', code: 'BAD_CHUNK' });
    if (!Buffer.isBuffer(body)) throw new BadRequestException({ message: 'Send the chunk as application/octet-stream', code: 'BAD_CHUNK' });
    const expected = index === total - 1 ? Number(up.sizeBytes) - index * up.chunkSize : up.chunkSize;
    if (body.length !== expected) throw new BadRequestException({ message: `Chunk ${index} should be ${expected} bytes, got ${body.length}`, code: 'BAD_CHUNK_SIZE' });
    await mkdir(this.dir(id), { recursive: true });
    const tmp = join(this.dir(id), `${index}.tmp-${randomUUID()}`);
    await writeFile(tmp, body);
    await rename(tmp, join(this.dir(id), `${index}.part`)); // atomic: a half-written chunk never counts
    await this.prisma.videoUpload.update({ where: { id }, data: { updatedAt: new Date() } });
    const received = await this.received(id);
    return { index, received: received.length, chunks: total };
  }

  async complete(id: string, u: AuthenticatedUser) {
    const up = await this.own(id, u);
    if (up.status !== 'OPEN') throw new ConflictException({ message: `This upload is ${up.status.toLowerCase()}`, code: 'UPLOAD_CLOSED' });
    const total = this.chunkCount(up.sizeBytes, up.chunkSize);
    const got = new Set(await this.received(id));
    const missing = Array.from({ length: total }, (_, i) => i).filter((i) => !got.has(i));
    if (missing.length) throw new ConflictException({ message: `${missing.length} chunk(s) still missing`, code: 'CHUNKS_MISSING', details: missing.slice(0, 50) });

    // Assemble the chunks into one file while hashing it (streamed; never loaded into memory).
    const assembled = join(this.dir(id), 'assembled');
    const hash = createHash('sha256');
    const out = await open(assembled, 'w');
    try {
      for (let i = 0; i < total; i++) {
        const part = await readFile(join(this.dir(id), `${i}.part`)); // one chunk (8 MB) at a time
        hash.update(part);
        await out.write(part);
      }
    } finally {
      await out.close();
    }
    const size = (await stat(assembled)).size;
    const head = Buffer.alloc(64);
    const fh = await open(assembled, 'r');
    await fh.read(head, 0, 64, 0);
    await fh.close();
    const kind = sniffVideo(head);
    const fail = async (message: string, code: string) => {
      await this.prisma.videoUpload.update({ where: { id }, data: { status: 'FAILED', error: message } });
      await rm(this.dir(id), { recursive: true, force: true });
      const v = up.videoId ? await this.prisma.video.findUnique({ where: { id: up.videoId } }) : null;
      if (v && !v.mediaId && v.processing === 'UPLOADING') await this.prisma.video.update({ where: { id: v.id }, data: { processing: 'FAILED', processingError: message } });
      throw new BadRequestException({ message, code });
    };
    if (size !== Number(up.sizeBytes)) return fail('The assembled file size does not match; upload it again.', 'SIZE_MISMATCH');
    if (!kind) return fail('This file is not a supported video (MP4, MOV, M4V, WebM or MKV), whatever its name says.', 'NOT_A_VIDEO');

    const checksum = hash.digest('hex');
    const video = await this.prisma.video.findUniqueOrThrow({ where: { id: up.videoId! } });
    const duplicate = await this.prisma.media.findFirst({ where: { checksumSha256: checksum, kind: 'VIDEO', videos: { some: { id: { not: video.id } } } }, include: { videos: { select: { id: true, title: true }, take: 1 } } });
    const key = `videos/${video.id}/original-${up.id}.${kind.ext}`;
    await this.storage.putFile('private', key, assembled, kind.mime);
    const media = await this.prisma.media.create({
      data: { kind: 'VIDEO', scope: 'LIBRARY', bucket: this.storage.bucketName('private'), storageKey: key, originalName: up.fileName.slice(0, 255), mimeType: kind.mime, sizeBytes: BigInt(size), checksumSha256: checksum, isPrivate: true, scanStatus: 'NOT_SCANNED', uploadedById: u.id },
    });
    const previous = video.mediaId;
    await this.prisma.$transaction([
      this.prisma.video.update({ where: { id: video.id }, data: { mediaId: media.id, provider: 'UPLOAD', processing: 'QUEUED', processingError: null, processingAttempts: 0, processingStartedAt: null } }),
      this.prisma.videoUpload.update({ where: { id }, data: { status: 'COMPLETED' } }),
    ]);
    await rm(this.dir(id), { recursive: true, force: true });
    if (previous) {
      // Replacement: the superseded original is removed; renditions are swapped by the worker when the new file is ready.
      const old = await this.prisma.media.findUnique({ where: { id: previous } });
      if (old) {
        await this.storage.delete('private', old.storageKey);
        await this.prisma.media.delete({ where: { id: old.id } }).catch(() => undefined);
      }
    }
    await this.audit.log({ action: previous ? 'video.file.replace' : 'video.upload.complete', actorId: u.id, entityType: 'Video', entityId: video.id, metadata: { uploadId: id, sizeBytes: size, type: kind.mime, checksum } });
    return { videoId: video.id, processing: 'QUEUED', mime: kind.mime, sizeBytes: size, duplicateOf: duplicate?.videos[0] ? { id: duplicate.videos[0].id, title: duplicate.videos[0].title } : null };
  }

  async cancel(id: string, u: AuthenticatedUser) {
    const up = await this.own(id, u);
    if (up.status !== 'OPEN') return { status: up.status };
    await rm(this.dir(id), { recursive: true, force: true });
    await this.prisma.videoUpload.update({ where: { id }, data: { status: 'CANCELLED' } });
    // A video created only for this upload (no file yet) goes with it.
    if (up.videoId) {
      const v = await this.prisma.video.findUnique({ where: { id: up.videoId } });
      if (v && !v.mediaId && v.processing === 'UPLOADING') await this.prisma.video.delete({ where: { id: v.id } });
    }
    await this.audit.log({ action: 'video.upload.cancel', actorId: u.id, entityType: 'VideoUpload', entityId: id });
    return { status: 'CANCELLED' };
  }
}
