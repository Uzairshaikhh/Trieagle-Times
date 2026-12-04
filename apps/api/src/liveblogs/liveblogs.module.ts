import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { slugify } from '@trieagle/validation';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageModule } from '../storage/storage.module.js';
import { StorageService } from '../storage/storage.service.js';
import { publicCache } from '../public-site/public-cache.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

class LiveBlogDto {
  @ApiPropertyOptional() @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(3, 200) title?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(600) summary?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') coverMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isBreaking?: boolean;
}
class UpdateDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(200) headline?: string | null;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 8000) body!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') mediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') videoId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPinned?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isKeyEvent?: boolean;
}
class UpdatePatchDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(200) headline?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(1, 8000) body?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPinned?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isKeyEvent?: boolean;
}
class StatusDto {
  @ApiProperty({ enum: ['LIVE', 'ENDED', 'ARCHIVED'] }) @IsIn(['LIVE', 'ENDED', 'ARCHIVED']) status!: 'LIVE' | 'ENDED' | 'ARCHIVED';
}

/** Live blogs reach readers only while LIVE or ENDED (ended ones stay as a record; archived ones disappear from lists). */
@Injectable()
export class LiveBlogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  private async uniqueSlug(language: 'en' | 'hi', title: string) {
    const base = slugify(title, 80) || 'live';
    for (let i = 1; ; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      if (!(await this.prisma.liveBlog.findUnique({ where: { language_slug: { language, slug } } }))) return slug;
    }
  }
  private clean<T extends object>(o: T) {
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
  }

  list(q: { status?: string; language?: string }) {
    return this.prisma.liveBlog.findMany({
      where: { ...(q.status ? { status: q.status } : { status: { not: 'ARCHIVED' } }), ...(q.language === 'en' || q.language === 'hi' ? { language: q.language } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: { _count: { select: { updates: { where: { deletedAt: null } } } } },
    });
  }

  async detail(id: string) {
    const b = await this.prisma.liveBlog.findUnique({ where: { id }, include: { updates: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } } } });
    if (!b) throw new NotFoundException();
    return b;
  }

  async create(dto: LiveBlogDto, u: AuthenticatedUser) {
    if (!dto.language || !dto.title) throw new BadRequestException({ message: 'Choose the language and write a title', code: 'REQUIRED' });
    const b = await this.prisma.liveBlog.create({ data: { ...this.clean(dto), language: dto.language, title: dto.title, slug: await this.uniqueSlug(dto.language, dto.title), createdById: u.id } });
    await this.audit.log({ action: 'liveblog.create', actorId: u.id, entityType: 'LiveBlog', entityId: b.id, metadata: { title: b.title } });
    return b;
  }

  async update(id: string, dto: LiveBlogDto, u: AuthenticatedUser) {
    const { language: _l, ...rest } = dto;
    const b = await this.prisma.liveBlog.update({ where: { id }, data: this.clean(rest) }).catch(() => {
      throw new NotFoundException();
    });
    await this.audit.log({ action: 'liveblog.update', actorId: u.id, entityType: 'LiveBlog', entityId: id });
    return b;
  }

  async status(id: string, status: 'LIVE' | 'ENDED' | 'ARCHIVED', u: AuthenticatedUser) {
    const b = await this.prisma.liveBlog.findUnique({ where: { id } });
    if (!b) throw new NotFoundException();
    const ok: Record<string, string[]> = { DRAFT: ['LIVE'], LIVE: ['ENDED'], ENDED: ['LIVE', 'ARCHIVED'], ARCHIVED: ['ENDED'] };
    if (!ok[b.status]?.includes(status)) throw new ConflictException({ message: `A ${b.status.toLowerCase()} live blog cannot become ${status.toLowerCase()}`, code: 'INVALID_TRANSITION' });
    if (status === 'LIVE' && !(await this.prisma.liveBlogUpdate.count({ where: { liveBlogId: id, deletedAt: null } }))) throw new ConflictException({ message: 'Post the first update before going live', code: 'NO_UPDATES' });
    const r = await this.prisma.liveBlog.update({ where: { id }, data: { status, ...(status === 'LIVE' ? { startedAt: b.startedAt ?? new Date(), endedAt: null } : {}), ...(status === 'ENDED' ? { endedAt: new Date() } : {}) } });
    publicCache.bump();
    await this.audit.log({ action: `liveblog.${status.toLowerCase()}`, actorId: u.id, entityType: 'LiveBlog', entityId: id });
    return r;
  }

  async post(id: string, dto: UpdateDto, u: AuthenticatedUser) {
    const b = await this.prisma.liveBlog.findUnique({ where: { id } });
    if (!b) throw new NotFoundException();
    if (b.status === 'ARCHIVED') throw new ConflictException({ message: 'Restore the live blog first', code: 'ARCHIVED' });
    if (dto.mediaId && !(await this.prisma.media.findFirst({ where: { id: dto.mediaId, kind: 'IMAGE', scope: 'LIBRARY' } }))) throw new BadRequestException({ message: 'Choose a library photo', code: 'INVALID_MEDIA' });
    if (dto.videoId && !(await this.prisma.video.findUnique({ where: { id: dto.videoId } }))) throw new BadRequestException({ message: 'Unknown video', code: 'INVALID_VIDEO' });
    const up = await this.prisma.liveBlogUpdate.create({ data: { ...this.clean(dto), body: dto.body, liveBlogId: id, authorId: u.id } });
    await this.prisma.liveBlog.update({ where: { id }, data: { updatedAt: new Date() } });
    publicCache.bump();
    await this.audit.log({ action: 'liveblog.post', actorId: u.id, entityType: 'LiveBlog', entityId: id, metadata: { updateId: up.id } });
    return up;
  }

  async editUpdate(id: string, updateId: string, dto: UpdatePatchDto, u: AuthenticatedUser) {
    const up = await this.prisma.liveBlogUpdate.findFirst({ where: { id: updateId, liveBlogId: id, deletedAt: null } });
    if (!up) throw new NotFoundException();
    const r = await this.prisma.liveBlogUpdate.update({ where: { id: updateId }, data: this.clean(dto) });
    publicCache.bump();
    await this.audit.log({ action: 'liveblog.update.edit', actorId: u.id, entityType: 'LiveBlog', entityId: id, metadata: { updateId } });
    return r;
  }

  /** Removal keeps the row (audit trail) but hides it from readers. */
  async removeUpdate(id: string, updateId: string, u: AuthenticatedUser) {
    const r = await this.prisma.liveBlogUpdate.updateMany({ where: { id: updateId, liveBlogId: id, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!r.count) throw new NotFoundException();
    publicCache.bump();
    await this.audit.log({ action: 'liveblog.update.remove', actorId: u.id, entityType: 'LiveBlog', entityId: id, metadata: { updateId } });
  }

  // ── Public ──
  private img(id: string | null) {
    return id ? this.storage.signFilePath(id, 'web', 6 * 3600) : null;
  }
  async publicList(language: 'en' | 'hi') {
    const rows = await this.prisma.liveBlog.findMany({ where: { language, status: { in: ['LIVE', 'ENDED'] } }, orderBy: [{ status: 'desc' }, { updatedAt: 'desc' }], take: 40 });
    return rows.map((b) => ({ slug: b.slug, path: `/${language}/live/${encodeURIComponent(b.slug)}`, title: b.title, summary: b.summary, isLive: b.status === 'LIVE', isBreaking: b.isBreaking, cover: this.img(b.coverMediaId), startedAt: b.startedAt?.toISOString() ?? null, updatedAt: b.updatedAt.toISOString() }));
  }
  /** `since`: only newer updates (the page polls for these). */
  async publicOne(language: 'en' | 'hi', slug: string, since?: string) {
    const b = await this.prisma.liveBlog.findUnique({ where: { language_slug: { language, slug } } });
    if (!b || !['LIVE', 'ENDED'].includes(b.status)) throw new NotFoundException();
    const after = since && !Number.isNaN(Date.parse(since)) ? new Date(since) : null;
    const ups = await this.prisma.liveBlogUpdate.findMany({ where: { liveBlogId: b.id, deletedAt: null, ...(after ? { OR: [{ createdAt: { gt: after } }, { updatedAt: { gt: after } }] } : {}) }, orderBy: { createdAt: 'desc' }, take: 300 });
    const vids = await this.prisma.video.findMany({ where: { id: { in: ups.map((x) => x.videoId).filter((x): x is string => Boolean(x)) }, status: 'PUBLISHED' } });
    return {
      slug: b.slug,
      title: b.title,
      summary: b.summary,
      isLive: b.status === 'LIVE',
      isBreaking: b.isBreaking,
      cover: this.img(b.coverMediaId),
      startedAt: b.startedAt?.toISOString() ?? null,
      endedAt: b.endedAt?.toISOString() ?? null,
      serverTime: new Date().toISOString(),
      updates: ups.map((x) => {
        const v = x.videoId ? vids.find((y) => y.id === x.videoId) : null;
        return { id: x.id, headline: x.headline, body: x.body, image: this.img(x.mediaId), video: v ? { path: `/${v.language}/videos/${encodeURIComponent(v.slug)}`, title: v.title } : null, isPinned: x.isPinned, isKeyEvent: x.isKeyEvent, at: x.createdAt.toISOString(), edited: x.updatedAt.getTime() - x.createdAt.getTime() > 60_000 };
      }),
    };
  }
}

@ApiTags('live blogs')
@ApiBearerAuth()
@Controller()
export class LiveBlogsController {
  constructor(private readonly svc: LiveBlogsService) {}

  @Get('liveblogs') @RequirePermissions('liveblogs.read')
  list(@Query() q: Record<string, string>) {
    return this.svc.list(q);
  }
  @Get('liveblogs/:id') @RequirePermissions('liveblogs.read')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.detail(id);
  }
  @Post('liveblogs') @RequirePermissions('liveblogs.create')
  create(@Body() dto: LiveBlogDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.create(dto, u);
  }
  @Patch('liveblogs/:id') @RequirePermissions('liveblogs.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LiveBlogDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.update(id, dto, u);
  }
  @Post('liveblogs/:id/status') @HttpCode(200) @RequirePermissions('liveblogs.publish')
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.status(id, dto.status, u);
  }
  @Post('liveblogs/:id/updates') @RequirePermissions('liveblogs.update')
  post(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.post(id, dto, u);
  }
  @Patch('liveblogs/:id/updates/:updateId') @RequirePermissions('liveblogs.update')
  edit(@Param('id', ParseUUIDPipe) id: string, @Param('updateId', ParseUUIDPipe) updateId: string, @Body() dto: UpdatePatchDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.editUpdate(id, updateId, dto, u);
  }
  @Delete('liveblogs/:id/updates/:updateId') @HttpCode(204) @RequirePermissions('liveblogs.update')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Param('updateId', ParseUUIDPipe) updateId: string, @CurrentUser() u: AuthenticatedUser) {
    await this.svc.removeUpdate(id, updateId, u);
  }

  @Public() @Get('public/live/:lang')
  publicList(@Param('lang') l: string) {
    return this.svc.publicList(l === 'hi' ? 'hi' : 'en');
  }
  @Public() @Get('public/live/:lang/:slug')
  publicOne(@Param('lang') l: string, @Param('slug') slug: string, @Query('since') since?: string) {
    return this.svc.publicOne(l === 'hi' ? 'hi' : 'en', slug.normalize('NFC').slice(0, 120), since);
  }
}

@Module({ imports: [StorageModule], controllers: [LiveBlogsController], providers: [LiveBlogsService] })
export class LiveBlogsModule {}
