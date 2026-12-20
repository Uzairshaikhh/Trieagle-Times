import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { Readable } from 'node:stream';
import type { Media, MediaScope, Prisma } from '@trieagle/database';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { StorageService } from '../storage/storage.service.js';
import { VirusScanService } from '../common/virus-scan.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { paginate, type Page } from '../common/dto/pagination.dto.js';
import { sniff } from './sniff.js';
import type { MediaMetadataDto, MediaQueryDto } from './dto/media.dto.js';

/** Images larger than this are refused (decompression-bomb guard). ~120 MP covers any press camera. */
const MAX_PIXELS = 120_000_000;

interface Rendition {
  key: string;
  width: number;
  height: number;
}
type Renditions = { thumb?: Rendition; web?: Rendition; print?: Rendition };

export interface MediaView extends Omit<Media, 'sizeBytes' | 'renditions' | 'storageKey' | 'bucket'> {
  sizeBytes: number;
  urls: { thumb: string | null; web: string | null; audio?: string | null };
  /** Effective print resolution if printed 1 column (≈ 40 mm) and full width (≈ 260 mm) at the default spec. */
  printPpi: { oneColumn: number; fullWidth: number } | null;
  versions: { auto: Record<string, string>; original: Record<string, string> };
}

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
    private readonly scanner: VirusScanService,
  ) {}

  view(m: Media): MediaView {
    const { sizeBytes, renditions, storageKey: _k, bucket: _b, ...rest } = m;
    const r = (renditions ?? {}) as Renditions;
    return {
      ...rest,
      sizeBytes: Number(sizeBytes),
      urls: {
        thumb: r.thumb ? this.storage.signFilePath(m.id, 'thumb') : null,
        web: r.web ? this.storage.signFilePath(m.id, 'web') : null,
        ...(m.kind === 'AUDIO' ? { audio: this.storage.signFilePath(m.id, 'audio') } : {}),
      },
      printPpi: m.widthPx ? { oneColumn: Math.round((m.widthPx / 40) * 25.4), fullWidth: Math.round((m.widthPx / 260) * 25.4) } : null,
      versions: {
        auto: Object.fromEntries(Object.keys(((r as Record<string, unknown>)['auto'] ?? {}) as object).map((k) => [k, this.storage.signFilePath(m.id, `auto:${k}`)])),
        original: Object.fromEntries(Object.keys(((r as Record<string, unknown>)['original'] ?? {}) as object).map((k) => [k, this.storage.signFilePath(m.id, `original:${k}`)])),
      },
    };
  }

  async upload(file: Express.Multer.File | undefined, meta: MediaMetadataDto, user: AuthenticatedUser, scope: MediaScope = 'LIBRARY') {
    if (!file?.buffer?.length) throw new BadRequestException({ message: 'No file received', code: 'NO_FILE' });
    if (file.size > this.env.MEDIA_MAX_UPLOAD_MB * 1024 * 1024) throw new PayloadTooLargeException();
    const type = sniff(file.buffer);
    if (!type) throw new BadRequestException({ message: 'Unsupported file type. Upload JPEG, PNG, WebP, TIFF, GIF, PDF or audio (MP3, M4A, AAC, WAV, OGG). Videos go to Videos & Shorts.', code: 'UNSUPPORTED_TYPE' });

    const checksum = createHash('sha256').update(file.buffer).digest('hex');
    const existing = scope === 'LIBRARY' ? await this.prisma.media.findFirst({ where: { checksumSha256: checksum, scope: 'LIBRARY' } }) : null;
    if (existing) return { media: this.view(existing), deduplicated: true };

    const id = randomUUID();
    const month = new Date().toISOString().slice(0, 7).replace('-', '/');
    const originalKey = `originals/${month}/${id}.${type.ext}`;
    let widthPx: number | null = null;
    let heightPx: number | null = null;
    let colorSpace: string | null = null;
    const renditions: Renditions = {};
    const written: { kind: 'media' | 'private'; key: string }[] = [];

    try {
      if (type.kind === 'IMAGE') {
        const r = await this.imageRenditions(file.buffer, id, written);
        ({ widthPx, heightPx, colorSpace } = r);
        Object.assign(renditions, r.renditions);
      }
      // Virus scan before anything is stored (malware is refused; large files: background sweep).
      const scanStatus = await this.scanner.checkUpload(file.buffer, `media ${file.originalname ?? ''}`);
      // Master file goes to the private bucket untouched (print needs full quality).
      await this.storage.put('private', originalKey, file.buffer, type.mime);
      written.push({ kind: 'private', key: originalKey });

      const media = await this.prisma.media.create({
        data: {
          id,
          kind: type.kind,
          scope,
          bucket: this.storage.bucketName('private'),
          storageKey: originalKey,
          originalName: file.originalname?.slice(0, 255) ?? null,
          mimeType: type.mime,
          sizeBytes: BigInt(file.size),
          checksumSha256: checksum,
          widthPx,
          heightPx,
          colorSpace,
          renditions: renditions as Prisma.InputJsonValue,
          isPrivate: true,
          scanStatus,
          uploadedById: user.id,
          assetType: type.kind === 'IMAGE' ? 'PHOTO' : type.kind === 'AUDIO' ? 'AUDIO' : 'DOCUMENT',
          // Library photos go through the automatic pipeline in the background (basic renditions work at once).
          processingStatus: type.kind === 'IMAGE' && scope === 'LIBRARY' ? 'UPLOADED' : 'COMPLETED',
          // Only fields the uploader actually sent (validated DTO instances carry every declared key).
          ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined)),
          ...(meta.tags ? { tags: [...new Set(meta.tags.map((t) => t.trim()).filter(Boolean))] } : {}),
        },
      });
      await this.audit.log({ action: 'media.upload', actorId: user.id, entityType: 'Media', entityId: id, metadata: { mime: type.mime, size: file.size } });
      return { media: this.view(media), deduplicated: false };
    } catch (e) {
      await Promise.all(written.map((w) => this.storage.delete(w.kind, w.key)));
      throw e;
    }
  }

  /** Web + thumbnail renditions: auto-oriented, sRGB, metadata stripped (no EXIF/GPS), never upscaled. */
  private async imageRenditions(buffer: Buffer, id: string, written: { kind: 'media' | 'private'; key: string }[]) {
    let meta0: sharp.Metadata;
    try {
      meta0 = await sharp(buffer, { limitInputPixels: MAX_PIXELS }).metadata();
    } catch {
      throw new BadRequestException({ message: 'The image could not be read. It may be corrupt or too large.', code: 'IMAGE_UNREADABLE' });
    }
    const rotated = (meta0.orientation ?? 1) >= 5;
    const month = new Date().toISOString().slice(0, 7).replace('-', '/');
    const renditions: Renditions = {};
    const stamp = Date.now().toString(36);
    for (const [name, max, quality] of [
      ['web', 2000, 82],
      ['thumb', 480, 72],
    ] as const) {
      const { data, info } = await sharp(buffer, { limitInputPixels: MAX_PIXELS, animated: false })
        .rotate()
        .resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true })
        .toColourspace('srgb')
        .webp({ quality })
        .toBuffer({ resolveWithObject: true });
      const key = `renditions/${month}/${id}-${stamp}-${name}.webp`;
      await this.storage.put('media', key, data, 'image/webp');
      written.push({ kind: 'media', key });
      renditions[name] = { key, width: info.width, height: info.height };
    }
    return { widthPx: (rotated ? meta0.height : meta0.width) ?? null, heightPx: (rotated ? meta0.width : meta0.height) ?? null, colorSpace: meta0.space ?? null, renditions };
  }

  /**
   * Replaces a library file in place: same id, so every article, gallery, page and video that
   * uses it shows the new file at once. Same kind only (a photo stays a photo). Old files removed.
   */
  async replace(id: string, file: Express.Multer.File | undefined, user: AuthenticatedUser) {
    const m = await this.get(id);
    if (!file?.buffer?.length) throw new BadRequestException({ message: 'No file received', code: 'NO_FILE' });
    if (file.size > this.env.MEDIA_MAX_UPLOAD_MB * 1024 * 1024) throw new PayloadTooLargeException();
    const type = sniff(file.buffer);
    if (!type || type.kind !== m.kind) throw new BadRequestException({ message: `Replace it with the same kind of file (${m.kind.toLowerCase()}).`, code: 'KIND_MISMATCH' });
    const written: { kind: 'media' | 'private'; key: string }[] = [];
    try {
      const r = type.kind === 'IMAGE' ? await this.imageRenditions(file.buffer, id, written) : { widthPx: null, heightPx: null, colorSpace: null, renditions: {} as Renditions };
      const month = new Date().toISOString().slice(0, 7).replace('-', '/');
      const originalKey = `originals/${month}/${id}-${Date.now().toString(36)}.${type.ext}`;
      await this.storage.put('private', originalKey, file.buffer, type.mime);
      written.push({ kind: 'private', key: originalKey });
      const updated = await this.prisma.media.update({
        where: { id },
        data: { processingStatus: type.kind === 'IMAGE' ? 'UPLOADED' : 'COMPLETED', processingAttempts: 0, storageKey: originalKey, mimeType: type.mime, sizeBytes: BigInt(file.size), checksumSha256: createHash('sha256').update(file.buffer).digest('hex'), widthPx: r.widthPx, heightPx: r.heightPx, colorSpace: r.colorSpace, renditions: r.renditions as Prisma.InputJsonValue, originalName: file.originalname?.slice(0, 255) ?? m.originalName },
      });
      const old = (m.renditions ?? {}) as Renditions;
      await Promise.all([this.storage.delete('private', m.storageKey), ...Object.values(old).map((x) => this.storage.delete('media', x!.key))]);
      await this.audit.log({ action: 'media.replace', actorId: user.id, entityType: 'Media', entityId: id, metadata: { from: m.originalName, to: file.originalname } });
      return this.view(updated);
    } catch (e) {
      await Promise.all(written.map((w) => this.storage.delete(w.kind, w.key)));
      throw e;
    }
  }

  /** Which version the website uses: the automatically processed one or the original (resized, uncorrected). */
  async useVersion(id: string, version: 'auto' | 'original', user: AuthenticatedUser) {
    const m = await this.get(id);
    const all = (m.renditions ?? {}) as Record<string, unknown>;
    const set = all[version] as Record<string, unknown> | undefined;
    if (!set?.['web']) throw new ConflictException({ message: m.processingStatus === 'COMPLETED' ? 'This version is not available' : 'Processing has not finished yet', code: 'VERSION_UNAVAILABLE' });
    const updated = await this.prisma.media.update({ where: { id }, data: { activeVersion: version, renditions: { ...all, web: set['web'], thumb: set['thumb'] } as Prisma.InputJsonValue } });
    await this.audit.log({ action: 'media.version', actorId: user.id, entityType: 'Media', entityId: id, metadata: { version } });
    return this.view(updated);
  }

  async reprocess(id: string, user: AuthenticatedUser) {
    const m = await this.get(id);
    if (m.kind !== 'IMAGE') throw new BadRequestException({ message: 'Only photos are processed automatically', code: 'NOT_A_PHOTO' });
    const updated = await this.prisma.media.update({ where: { id }, data: { processingStatus: 'UPLOADED', processingAttempts: 0 } });
    await this.audit.log({ action: 'media.reprocess', actorId: user.id, entityType: 'Media', entityId: id });
    return this.view(updated);
  }

  /** Everywhere a library file is used — shown before deleting, and blocks deletion while used. */
  async usage(id: string) {
    await this.get(id);
    const [featured, embedded, galleries, covers, videoThumbs, videoPosters, pages, creatives, reporters, brand] = await Promise.all([
      this.prisma.article.findMany({ where: { featuredMediaId: id }, select: { id: true, headline: true, status: true } }),
      this.prisma.$queryRaw<{ id: string; headline: string; status: string }[]>`SELECT id, headline, status::text AS status FROM articles WHERE body::text LIKE ${'%"mediaId": "' + id + '"%'} OR body::text LIKE ${'%"mediaId":"' + id + '"%'} LIMIT 50`,
      this.prisma.photoGallery.findMany({ where: { items: { some: { mediaId: id } } }, select: { id: true, title: true, status: true } }),
      this.prisma.photoGallery.findMany({ where: { coverMediaId: id }, select: { id: true, title: true, status: true } }),
      this.prisma.video.findMany({ where: { thumbnailMediaId: id }, select: { id: true, title: true, status: true } }),
      this.prisma.$queryRaw<{ id: string; title: string; status: string }[]>`SELECT id, title, status::text AS status FROM videos WHERE renditions->>'poster' = ${id}`,
      this.prisma.pageBlock.findMany({ where: { mediaId: id }, select: { page: { select: { pageNumber: true, newspaper: { select: { id: true, issueDate: true, status: true, edition: { select: { name: true } } } } } } } }),
      this.prisma.adCreative.count({ where: { mediaId: id } }),
      this.prisma.reporter.findMany({ where: { photoMediaId: id }, select: { id: true, displayNameEn: true } }),
      this.prisma.brandAsset.count({ where: { mediaId: id } }),
    ]);
    const articles = [...featured.map((a) => ({ ...a, how: 'featured image' })), ...embedded.filter((a) => !featured.some((f) => f.id === a.id)).map((a) => ({ ...a, how: 'in the story' }))];
    const total = articles.length + galleries.length + covers.length + videoThumbs.length + videoPosters.length + pages.length + creatives + reporters.length + brand;
    return {
      total,
      articles,
      galleries: [...galleries, ...covers.filter((c) => !galleries.some((g) => g.id === c.id))],
      videos: [...videoThumbs, ...videoPosters],
      newspaperPages: pages.map((p) => ({ issueId: p.page.newspaper.id, page: p.page.pageNumber, edition: p.page.newspaper.edition.name, date: p.page.newspaper.issueDate, status: p.page.newspaper.status })),
      adCreatives: creatives,
      reporters,
      brandAssets: brand,
    };
  }

  async moveTo(ids: string[], folderId: string | null | undefined, user: AuthenticatedUser) {
    if (folderId && !(await this.prisma.mediaFolder.findUnique({ where: { id: folderId } }))) throw new NotFoundException({ message: 'Folder not found', code: 'FOLDER_NOT_FOUND' });
    const r = await this.prisma.media.updateMany({ where: { id: { in: ids }, scope: 'LIBRARY' }, data: { folderId: folderId ?? null } });
    await this.audit.log({ action: 'media.move', actorId: user.id, entityType: 'Media', metadata: { count: r.count, folderId: folderId ?? null } });
    return { moved: r.count };
  }

  // ── Folders ──
  async folders() {
    const rows = await this.prisma.mediaFolder.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { media: true } } } });
    return rows.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId, count: f._count.media }));
  }
  async createFolder(name: string, parentId: string | null | undefined, user: AuthenticatedUser) {
    if (parentId && !(await this.prisma.mediaFolder.findUnique({ where: { id: parentId } }))) throw new NotFoundException({ message: 'Parent folder not found', code: 'FOLDER_NOT_FOUND' });
    if (await this.prisma.mediaFolder.findFirst({ where: { parentId: parentId ?? null, name } })) throw new ConflictException({ message: 'A folder with this name already exists here', code: 'FOLDER_EXISTS' });
    const f = await this.prisma.mediaFolder.create({ data: { name, parentId: parentId ?? null } });
    await this.audit.log({ action: 'media.folder.create', actorId: user.id, entityType: 'MediaFolder', entityId: f.id, metadata: { name } });
    return f;
  }
  async renameFolder(id: string, name: string, user: AuthenticatedUser) {
    const f = await this.prisma.mediaFolder.update({ where: { id }, data: { name } }).catch(() => {
      throw new ConflictException({ message: 'A folder with this name already exists here', code: 'FOLDER_EXISTS' });
    });
    await this.audit.log({ action: 'media.folder.rename', actorId: user.id, entityType: 'MediaFolder', entityId: id, metadata: { name } });
    return f;
  }
  /** Deleting a folder never deletes files: they move to "No folder". */
  async deleteFolder(id: string, user: AuthenticatedUser) {
    const ids = [id];
    for (let i = 0; i < ids.length; i++) ids.push(...(await this.prisma.mediaFolder.findMany({ where: { parentId: ids[i] }, select: { id: true } })).map((c) => c.id));
    await this.prisma.media.updateMany({ where: { folderId: { in: ids } }, data: { folderId: null } });
    await this.prisma.mediaFolder.delete({ where: { id } });
    await this.audit.log({ action: 'media.folder.delete', actorId: user.id, entityType: 'MediaFolder', entityId: id });
  }

  async list(q: MediaQueryDto, user: AuthenticatedUser): Promise<Page<MediaView>> {
    const where: Prisma.MediaWhereInput = {
      scope: 'LIBRARY', // resumes and other restricted files never appear in the library
      kind: q.kind,
      uploadedById: q.mine ? user.id : undefined,
      ...(q.folder === 'none' ? { folderId: null } : q.folder ? { folderId: q.folder } : {}),
      ...(q.assetType ? { assetType: q.assetType } : {}),
      ...(q.tag ? { tags: { has: q.tag.trim() } } : {}),
      ...(q.language ? { language: q.language } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.reporterId ? { reporterId: q.reporterId } : {}),
      ...(q.editionId ? { editionId: q.editionId } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(`${q.to.slice(0, 10)}T23:59:59.999Z`) } : {}) } } : {}),
      ...(q.q
        ? {
            OR: [
              { originalName: { contains: q.q, mode: 'insensitive' } },
              { captionEn: { contains: q.q, mode: 'insensitive' } },
              { captionHi: { contains: q.q, mode: 'insensitive' } },
              { credit: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.media.findMany({ where, orderBy: { createdAt: 'desc' }, ...paginate(q) }),
      this.prisma.media.count({ where }),
    ]);
    return { items: items.map((m) => this.view(m)), total, page: q.page, pageSize: q.pageSize };
  }

  /** Library files only: resumes etc. are reachable solely through their own modules. */
  async get(id: string) {
    const m = await this.prisma.media.findUnique({ where: { id } });
    if (!m || m.scope !== 'LIBRARY') throw new NotFoundException();
    return m;
  }

  async update(id: string, dto: MediaMetadataDto, user: AuthenticatedUser) {
    const m = await this.get(id);
    if (!user.permissions.has('media.update') && m.uploadedById !== user.id)
      throw new ForbiddenException({ message: 'You can only edit media you uploaded', code: 'PERMISSION_DENIED' });
    const updated = await this.prisma.media.update({ where: { id }, data: { ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)), ...(dto.tags ? { tags: [...new Set(dto.tags.map((t) => t.trim()).filter(Boolean))] } : {}) } });
    await this.audit.log({ action: 'media.update', actorId: user.id, entityType: 'Media', entityId: id });
    return this.view(updated);
  }

  async remove(id: string, user: AuthenticatedUser) {
    const m = await this.get(id);
    const used = await this.usage(id);
    if (used.total > 0) throw new ConflictException({ message: `This file is used in ${used.total} place(s) and cannot be deleted. Remove it from them first.`, code: 'MEDIA_IN_USE', details: used });
    await this.prisma.media.delete({ where: { id } });
    // Renditions are flat (web, thumb, print) or nested sets (auto/original versions from the photo pipeline).
    const keys = new Set<string>();
    for (const v of Object.values((m.renditions ?? {}) as Record<string, unknown>)) {
      if (v && typeof v === 'object' && typeof (v as { key?: unknown }).key === 'string') keys.add((v as { key: string }).key);
      else if (v && typeof v === 'object') for (const x of Object.values(v as Record<string, { key?: unknown }>)) if (x && typeof x.key === 'string') keys.add(x.key);
    }
    await Promise.all([this.storage.delete('private', m.storageKey), ...[...keys].map((k) => this.storage.delete('media', k).catch(() => undefined))]);
    await this.audit.log({ action: 'media.delete', actorId: user.id, entityType: 'Media', entityId: id, metadata: { originalName: m.originalName } });
  }

  /** Signed-URL renditions: library images and ad creatives (never resumes). */
  async rendition(id: string, name: string) {
    const m = await this.prisma.media.findUnique({ where: { id } });
    if (!m || m.scope === 'RESUME' || m.scanStatus === 'INFECTED') throw new NotFoundException();
    if (name === 'audio') {
      if (m.kind !== 'AUDIO') throw new NotFoundException();
      return this.storage.get('private', m.storageKey);
    }
    const all = (m.renditions ?? {}) as Record<string, unknown>;
    const [set, sub] = name.includes(':') ? name.split(':') : [null, name];
    const r = (set ? ((all[set] ?? {}) as Record<string, { key: string }>)[sub!] : (all[name] as { key: string } | undefined)) ?? null;
    if (!r?.key) throw new NotFoundException();
    return this.storage.get('media', r.key);
  }

  /**
   * A smaller copy of the website photo for responsive `srcset` (640 / 1024 / 1400 px wide), made on
   * first request from the current `web` rendition and stored next to it. The file name follows the web
   * rendition's key, so a new crop or a switch between the corrected and original photo gets fresh
   * copies automatically. If the photo is not wider than the requested size, the web photo is served.
   */
  async sizedRendition(id: string, width: number): Promise<Readable> {
    const m = await this.prisma.media.findUnique({ where: { id }, select: { scope: true, renditions: true } });
    if (!m || m.scope === 'RESUME') throw new NotFoundException();
    const web = ((m.renditions ?? {}) as { web?: { key: string; width?: number } }).web;
    if (!web?.key) throw new NotFoundException();
    if (!web.width || web.width <= width) return this.storage.get('media', web.key);
    // q70: the smaller website copies (phones, cards) — no visible difference at these sizes, ~25% lighter.
    const key = web.key.replace(/(\.webp)?$/, `-w${width}q70.webp`);
    try {
      return await this.storage.get('media', key);
    } catch (e) {
      if (!(e instanceof NotFoundException)) throw e;
    }
    let job = this.sizing.get(key);
    if (!job) {
      job = (async () => {
        const chunks: Buffer[] = [];
        for await (const c of await this.storage.get('media', web.key)) chunks.push(Buffer.from(c as Buffer));
        const data = await sharp(Buffer.concat(chunks), { limitInputPixels: MAX_PIXELS })
          .resize({ width, withoutEnlargement: true, kernel: 'lanczos3' })
          .webp({ quality: 70, smartSubsample: true })
          .toBuffer();
        await this.storage.put('media', key, data, 'image/webp');
        return data;
      })().finally(() => this.sizing.delete(key));
      this.sizing.set(key, job);
    }
    return Readable.from(await job);
  }
  private readonly sizing = new Map<string, Promise<Buffer>>();

  /**
   * Full-resolution print rendition (JPEG q95, orientation applied, EXIF/GPS stripped),
   * generated on first use and cached. Only library photos and ad creatives; never résumés.
   * Reached only through server-signed URLs issued for print rendering.
   */
  async printRendition(id: string): Promise<Readable> {
    const m = await this.prisma.media.findUnique({ where: { id } });
    if (!m || !['LIBRARY', 'AD_CREATIVE', 'BRAND'].includes(m.scope) || !m.mimeType.startsWith('image/')) throw new NotFoundException();
    const r = (m.renditions ?? {}) as Renditions & { auto?: { print?: Rendition } };
    // The automatically corrected master is printed while the processed version is in use.
    if (m.activeVersion === 'auto' && r.auto?.print) return this.storage.get('media', r.auto.print.key);
    if (r.print) return this.storage.get('media', r.print.key);
    const chunks: Buffer[] = [];
    for await (const c of await this.storage.get('private', m.storageKey)) chunks.push(Buffer.from(c as Buffer));
    const { data, info } = await sharp(Buffer.concat(chunks), { limitInputPixels: MAX_PIXELS }).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer({ resolveWithObject: true });
    const key = `renditions/${id}/print.jpg`;
    await this.storage.put('media', key, data, 'image/jpeg');
    await this.prisma.media.update({ where: { id }, data: { renditions: { ...r, print: { key, width: info.width, height: info.height } } as unknown as Prisma.InputJsonValue } });
    return Readable.from(data);
  }

  async original(id: string, user: AuthenticatedUser, scope: MediaScope = 'LIBRARY') {
    const m = await this.prisma.media.findUnique({ where: { id } });
    if (!m || m.scope !== scope) throw new NotFoundException();
    await this.audit.log({ action: 'media.download_original', actorId: user.id, entityType: 'Media', entityId: id });
    return { stream: await this.storage.get('private', m.storageKey), media: m };
  }
}
