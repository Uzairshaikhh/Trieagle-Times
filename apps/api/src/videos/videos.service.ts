import { countDaily } from '../public-site/analytics.service.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { ContentStatus, Prisma } from '@trieagle/database';
import { externalVideo, vimeoEmbedUrl, youTubeEmbedUrl, youTubeThumbnail } from '@trieagle/shared';
import { slugify } from '@trieagle/validation';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import type { ExternalVideoDto, VideoAction, VideoListQuery, VideoMetaDto } from './videos.dto.js';

export type Renditions = Record<string, { key: string; width: number; height: number; bytes: number }> & { poster?: string };
type VideoRow = Prisma.VideoGetPayload<{ include: { category: { include: { translations: true } }; reporter: true; edition: true; media: true } }>;

const PUBLISH_PERMISSION = 'videos.publish';

/** Rendition names ordered best-first. */
export const renditionNames = (r: Renditions | null | undefined) =>
  Object.keys(r ?? {})
    .filter((k) => k !== 'poster')
    .sort((a, b) => parseInt(b) - parseInt(a));

/**
 * Video library: direct uploads (processed by the media worker) and YouTube / Vimeo links,
 * with a database-backed editorial workflow: Draft → Pending review → Approved → Scheduled /
 * Published → Unpublished → Archived. File processing (Uploading → Queued → Processing →
 * Ready / Failed) is tracked separately, so a published video keeps playing while a replacement
 * file is processed.
 */
@Injectable()
export class VideosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  private canPublish(u: AuthenticatedUser) {
    return u.permissions.has(PUBLISH_PERMISSION as never) || u.roles.some((r) => r.key === 'SUPER_ADMIN');
  }

  private async uniqueSlug(language: 'en' | 'hi', title: string, excludeId?: string) {
    const base = slugify(title, 80) || 'video';
    for (let i = 1; ; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      const hit = await this.prisma.video.findUnique({ where: { language_slug: { language, slug } } });
      if (!hit || hit.id === excludeId) return slug;
    }
  }

  private async check(dto: VideoMetaDto) {
    if (dto.thumbnailMediaId) {
      const m = await this.prisma.media.findUnique({ where: { id: dto.thumbnailMediaId } });
      if (!m || m.kind !== 'IMAGE' || m.scope !== 'LIBRARY') throw new BadRequestException({ message: 'Choose a thumbnail image from the media library', code: 'INVALID_MEDIA' });
    }
    if (dto.categoryId && !(await this.prisma.category.findUnique({ where: { id: dto.categoryId } }))) throw new BadRequestException({ message: 'Unknown category', code: 'INVALID_CATEGORY' });
    if (dto.editionId && !(await this.prisma.edition.findUnique({ where: { id: dto.editionId } }))) throw new BadRequestException({ message: 'Unknown edition', code: 'INVALID_EDITION' });
    if (dto.reporterId && !(await this.prisma.reporter.findUnique({ where: { id: dto.reporterId } }))) throw new BadRequestException({ message: 'Unknown reporter', code: 'INVALID_REPORTER' });
  }

  private meta(dto: VideoMetaDto): Prisma.VideoUncheckedUpdateInput {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(dto)) if (v !== undefined && !['url', 'youtube', 'language'].includes(k)) out[k] = v;
    if (dto.tags) out['tags'] = [...new Set(dto.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 20);
    return out as Prisma.VideoUncheckedUpdateInput;
  }

  /** Signed playback sources for staff preview (works before publication). */
  private previewSources(v: { id: string; renditions: unknown }) {
    const r = v.renditions as Renditions | null;
    return renditionNames(r).map((name) => {
      const t = this.storage.signToken(`video:${v.id}:${name}`, 3600);
      return { name, width: r![name]!.width, height: r![name]!.height, url: `/api/v1/public/video-file/${v.id}/${name}?exp=${t.exp}&sig=${t.sig}` };
    });
  }

  thumbnailOf(v: { thumbnailMediaId: string | null; thumbnailUrl: string | null; renditions: unknown }, size: 'thumb' | 'web' = 'thumb') {
    const poster = (v.renditions as Renditions | null)?.poster;
    if (v.thumbnailMediaId) return this.storage.signFilePath(v.thumbnailMediaId, size);
    if (poster) return this.storage.signFilePath(poster, size);
    return v.thumbnailUrl;
  }

  private view(v: VideoRow) {
    const label = (s: ContentStatus) => s;
    return {
      ...v,
      media: v.media ? { id: v.media.id, originalName: v.media.originalName, mimeType: v.media.mimeType, sizeBytes: Number(v.media.sizeBytes) } : null,
      category: v.category ? { id: v.category.id, slug: v.category.slug, name: v.category.translations.find((t) => t.language === v.language)?.name ?? v.category.slug } : null,
      reporter: v.reporter ? { id: v.reporter.id, name: v.reporter.displayNameEn } : null,
      edition: v.edition ? { id: v.edition.id, name: v.edition.name } : null,
      statusLabel: label(v.status),
      thumbnail: this.thumbnailOf(v),
      sources: this.previewSources(v),
      embedUrl: v.provider === 'YOUTUBE' && v.externalId ? youTubeEmbedUrl(v.externalId) : v.provider === 'VIMEO' && v.externalId ? vimeoEmbedUrl(v.externalId) : null,
      playable: v.provider !== 'UPLOAD' || renditionNames(v.renditions as Renditions).length > 0,
    };
  }

  private include = { category: { include: { translations: true } }, reporter: true, edition: true, media: true } as const;

  async list(q: VideoListQuery) {
    const page = q.page ?? 1;
    const where: Prisma.VideoWhereInput = {
      language: q.language,
      ...(q.kind === 'shorts' ? { OR: [{ kind: 'SHORT' }, { alsoShort: true }] } : q.kind ? { kind: q.kind as 'STANDARD' | 'SHORT' } : {}),
      ...(q.status ? { status: q.status as ContentStatus } : {}),
      ...(q.processing ? { processing: q.processing as Prisma.VideoWhereInput['processing'] } : {}),
      ...(q.q?.trim() ? { OR: [{ title: { contains: q.q.trim(), mode: 'insensitive' } }, { tags: { has: q.q.trim() } }] } : {}),
    };
    const [rows, total, counts] = await Promise.all([
      this.prisma.video.findMany({ where, include: this.include, orderBy: { createdAt: 'desc' }, take: 30, skip: (page - 1) * 30 }),
      this.prisma.video.count({ where }),
      this.prisma.video.groupBy({ by: ['status'], _count: true }),
    ]);
    const processing = await this.prisma.video.groupBy({ by: ['processing'], _count: true });
    return {
      items: rows.map((v) => this.view(v)),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / 30)),
      counts: { byStatus: Object.fromEntries(counts.map((c) => [c.status, c._count])), byProcessing: Object.fromEntries(processing.map((c) => [c.processing, c._count])) },
    };
  }

  async detail(id: string) {
    const v = await this.prisma.video.findUnique({ where: { id }, include: { ...this.include, uploads: { orderBy: { createdAt: 'desc' }, take: 5 } } });
    if (!v) throw new NotFoundException({ message: 'Video not found', code: 'VIDEO_NOT_FOUND' });
    const usedIn = await this.usage(id);
    const { uploads, ...rest } = v;
    return { ...this.view(rest), uploads: uploads.map((u) => ({ ...u, sizeBytes: Number(u.sizeBytes) })), usedIn };
  }

  /** Articles whose body embeds this video. */
  async usage(id: string) {
    return this.prisma.$queryRaw<{ id: string; headline: string; status: string }[]>`SELECT id, headline, status::text AS status FROM articles WHERE body::text LIKE ${'%' + id + '%'} ORDER BY updated_at DESC LIMIT 20`;
  }

  async createExternal(dto: ExternalVideoDto, u: AuthenticatedUser) {
    const ext = externalVideo(dto.url ?? dto.youtube ?? '');
    if (!ext) throw new BadRequestException({ message: 'Enter a YouTube or Vimeo link', code: 'INVALID_VIDEO_LINK' });
    await this.check(dto);
    const v = await this.prisma.video.create({
      data: {
        ...(this.meta(dto) as Prisma.VideoUncheckedCreateInput),
        language: dto.language,
        title: dto.title,
        slug: await this.uniqueSlug(dto.language, dto.title),
        provider: ext.provider,
        externalId: ext.id,
        externalUrl: ext.provider === 'YOUTUBE' ? `https://www.youtube.com/watch?v=${ext.id}` : `https://vimeo.com/${ext.id}`,
        thumbnailUrl: ext.provider === 'YOUTUBE' ? youTubeThumbnail(ext.id) : null,
        processing: 'NONE',
        createdById: u.id,
      },
      include: this.include,
    });
    await this.audit.log({ action: 'video.create', actorId: u.id, entityType: 'Video', entityId: v.id, metadata: { provider: ext.provider, title: v.title } });
    return this.view(v);
  }

  async update(id: string, dto: VideoMetaDto, u: AuthenticatedUser) {
    const cur = await this.prisma.video.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException({ message: 'Video not found', code: 'VIDEO_NOT_FOUND' });
    if (cur.status === 'ARCHIVED') throw new ConflictException({ message: 'Restore the video before editing it', code: 'ARCHIVED' });
    await this.check(dto);
    const data = this.meta(dto);
    if (dto.title && dto.title !== cur.title && cur.status !== 'PUBLISHED') data.slug = await this.uniqueSlug(cur.language, dto.title, id); // published links never change
    const v = await this.prisma.video.update({ where: { id }, data, include: this.include });
    await this.audit.log({ action: 'video.update', actorId: u.id, entityType: 'Video', entityId: id, metadata: { fields: Object.keys(data) } });
    return this.view(v);
  }

  /** Editorial workflow. Approving, scheduling, publishing, unpublishing and archiving need `videos.publish`. */
  async transition(id: string, action: VideoAction, note: string | null | undefined, scheduledAt: Date | undefined, u: AuthenticatedUser) {
    const v = await this.prisma.video.findUnique({ where: { id } });
    if (!v) throw new NotFoundException({ message: 'Video not found', code: 'VIDEO_NOT_FOUND' });
    const playable = v.provider !== 'UPLOAD' || renditionNames(v.renditions as Renditions).length > 0;
    const needPublish = ['approve', 'reject', 'schedule', 'publish', 'unpublish', 'archive', 'restore'].includes(action);
    if (needPublish && !this.canPublish(u)) throw new ForbiddenException({ message: 'Only editors with video publishing permission can do this', code: 'FORBIDDEN' });
    const from = (allowed: ContentStatus[]) => {
      if (!allowed.includes(v.status)) throw new BadRequestException({ message: `“${action}” is not possible while the video is ${v.status.toLowerCase().replace('_', ' ')}`, code: 'INVALID_TRANSITION' });
    };
    const ready = () => {
      if (!playable) throw new ConflictException({ message: v.processing === 'FAILED' ? 'Processing failed — retry processing or upload the file again' : 'The video is still being processed; wait until it is ready', code: 'NOT_READY' });
    };
    let data: Prisma.VideoUpdateInput;
    switch (action) {
      case 'submit':
        from(['DRAFT', 'UNPUBLISHED']);
        ready();
        data = { status: 'PENDING_REVIEW', submittedAt: new Date(), reviewNote: null };
        break;
      case 'approve':
        from(['PENDING_REVIEW']);
        ready();
        data = { status: 'APPROVED', approvedById: u.id, reviewNote: note ?? null };
        break;
      case 'reject':
        from(['PENDING_REVIEW']);
        if (!note?.trim()) throw new BadRequestException({ message: 'Write what needs to change', code: 'COMMENT_REQUIRED' });
        data = { status: 'DRAFT', reviewNote: note };
        break;
      case 'schedule':
        from(['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'UNPUBLISHED']);
        ready();
        if (!scheduledAt || scheduledAt.getTime() < Date.now() + 60_000) throw new BadRequestException({ message: 'Choose a time at least a minute from now', code: 'INVALID_SCHEDULE' });
        data = { status: 'SCHEDULED', scheduledAt, approvedById: u.id };
        break;
      case 'publish':
        from(['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'SCHEDULED', 'UNPUBLISHED']);
        ready();
        data = { status: 'PUBLISHED', publishedAt: v.publishedAt ?? new Date(), scheduledAt: null, approvedById: v.approvedById ?? u.id };
        break;
      case 'unpublish':
        from(['PUBLISHED', 'SCHEDULED']);
        data = { status: 'UNPUBLISHED', scheduledAt: null };
        break;
      case 'archive':
        from(['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'UNPUBLISHED']);
        data = { status: 'ARCHIVED', scheduledAt: null };
        break;
      case 'restore':
        from(['ARCHIVED']);
        data = { status: 'DRAFT' };
        break;
    }
    const r = await this.prisma.video.update({ where: { id }, data, include: this.include });
    await this.audit.log({ action: `video.${action}`, actorId: u.id, entityType: 'Video', entityId: id, metadata: { from: v.status, to: r.status, note: note ?? undefined, scheduledAt: scheduledAt?.toISOString() } });
    return this.view(r);
  }

  async retry(id: string, u: AuthenticatedUser) {
    const v = await this.prisma.video.findUnique({ where: { id } });
    if (!v) throw new NotFoundException();
    if (!v.mediaId) throw new ConflictException({ message: 'Upload the video file first', code: 'NO_FILE' });
    if (v.processing !== 'FAILED') throw new ConflictException({ message: 'Only failed processing can be retried', code: 'NOT_FAILED' });
    await this.prisma.video.update({ where: { id }, data: { processing: 'QUEUED', processingError: null, processingAttempts: 0 } });
    await this.audit.log({ action: 'video.processing.retry', actorId: u.id, entityType: 'Video', entityId: id });
    return this.detail(id);
  }

  async remove(id: string, u: AuthenticatedUser) {
    const v = await this.prisma.video.findUnique({ where: { id }, include: { media: true } });
    if (!v) throw new NotFoundException();
    if (v.status === 'PUBLISHED' || v.status === 'SCHEDULED') throw new ConflictException({ message: 'Unpublish the video before deleting it', code: 'PUBLISHED' });
    const used = (await this.usage(id)).filter((a) => ['PUBLISHED', 'SCHEDULED', 'APPROVED'].includes(a.status));
    if (used.length) throw new ConflictException({ message: `This video is used in ${used.length} published or approved article(s); remove it from them first`, code: 'IN_USE', details: used.map((a) => a.headline) });
    const r = (v.renditions ?? {}) as Renditions;
    for (const name of renditionNames(r)) await this.storage.delete('media', r[name]!.key);
    if (v.media) await this.storage.delete('private', v.media.storageKey);
    await this.prisma.video.delete({ where: { id } });
    if (v.mediaId) await this.prisma.media.delete({ where: { id: v.mediaId } }).catch(() => undefined);
    if (r.poster) await this.prisma.media.delete({ where: { id: r.poster } }).catch(() => undefined); // poster image (still referenced elsewhere → kept)
    await this.audit.log({ action: 'video.delete', actorId: u.id, entityType: 'Video', entityId: id, metadata: { title: v.title } });
  }

  // ── Streaming ──────────────────────────────────────────────
  /** A rendition may be streamed when the video is published (public) or with a valid staff signature. */
  async streamable(id: string, name: string, exp?: string, sig?: string) {
    const v = await this.prisma.video.findUnique({ where: { id } });
    const r = (v?.renditions ?? {}) as Renditions;
    if (!v || name === 'poster' || !r[name]) throw new NotFoundException();
    const isPublic = v.status === 'PUBLISHED' && (!v.publishedAt || v.publishedAt <= new Date());
    const signed = exp && sig ? this.storage.verifyToken(`video:${id}:${name}`, Number(exp), sig) : false;
    if (!isPublic && !signed) throw new NotFoundException();
    return { key: r[name]!.key, isPublic };
  }

  async countView(id: string) {
    const n = await this.prisma.video.updateMany({ where: { id, status: 'PUBLISHED' }, data: { viewCount: { increment: 1 } } });
    if (n.count === 1) {
      const v = await this.prisma.video.findUnique({ where: { id }, select: { kind: true, language: true } });
      if (v) await countDaily(this.prisma, v.kind === 'SHORT' ? 'SHORT' : 'VIDEO', id, v.language);
    }
    return { counted: n.count === 1 };
  }
}
