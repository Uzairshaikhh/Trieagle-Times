import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDate, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import type { Request, Response } from 'express';
import { createHmac } from 'node:crypto';
import { slugify } from '@trieagle/validation';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators/auth.decorators.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { publicCache } from '../public-site/public-cache.js';
import { countDaily } from '../public-site/analytics.service.js';
import { StorageModule } from '../storage/storage.module.js';
import { StorageService } from '../storage/storage.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

class PollDto {
  @ApiProperty() @IsIn(['en', 'hi']) language!: 'en' | 'hi';
  @ApiProperty() @Transform(trim) @IsString() @Length(5, 300) question!: string;
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMinSize(2) @ArrayMaxSize(8) @IsString({ each: true }) @Length(1, 120, { each: true }) options!: string[];
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') articleId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() closesAt?: Date | null;
}
class PollStatusDto {
  @ApiProperty() @IsIn(['OPEN', 'CLOSED']) status!: 'OPEN' | 'CLOSED';
}
class VoteDto {
  @ApiProperty() @IsString() @MaxLength(20) optionId!: string;
}
class CommentDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 60) name!: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(3, 2000) body!: string;
  /** Honeypot: humans never fill it. */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) website?: string;
}
class ModerateDto {
  @ApiProperty() @IsIn(['APPROVED', 'REJECTED']) status!: 'APPROVED' | 'REJECTED';
}
class EpisodeDto {
  @ApiPropertyOptional() @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 120) show?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(3, 200) title?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(4000) description?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') audioMediaId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') coverMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(36000) durationSec?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
}
class EpisodeStatusDto {
  @ApiProperty() @IsIn(['PUBLISHED', 'DRAFT', 'ARCHIVED']) status!: 'PUBLISHED' | 'DRAFT' | 'ARCHIVED';
}

const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
const BANNED = /(https?:\/\/|www\.)\S+/i; // links in comments are held back for spam

@Injectable()
export class EngagementService {
  private readonly key: Buffer;
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    @Inject(ENV) env: Env,
  ) {
    this.key = createHmac('sha256', Buffer.from(env.FIELD_ENCRYPTION_KEY, 'base64')).update('tt-reader-v1').digest();
  }

  /** Anonymous reader identity for one purpose: a keyed hash of IP + browser (the IP itself is never stored). */
  private readerHash(req: Request, scope: string) {
    return createHmac('sha256', this.key).update(`${scope}|${req.ip ?? ''}|${req.headers['user-agent'] ?? ''}`).digest('base64url');
  }

  // ── Polls ──
  private async pollView(id: string, voted?: string | null) {
    const p = await this.prisma.poll.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    const counts = await this.prisma.pollVote.groupBy({ by: ['optionId'], where: { pollId: id }, _count: { _all: true } });
    const total = counts.reduce((n, c) => n + c._count._all, 0);
    const open = p.status === 'OPEN' && (!p.closesAt || p.closesAt > new Date());
    return {
      id: p.id,
      question: p.question,
      status: open ? 'OPEN' : 'CLOSED',
      total,
      voted: voted ?? null,
      options: (p.options as { id: string; label: string }[]).map((o) => {
        const n = counts.find((c) => c.optionId === o.id)?._count._all ?? 0;
        return { id: o.id, label: o.label, votes: n, percent: total ? Math.round((n / total) * 100) : 0 };
      }),
    };
  }
  listPolls() {
    return this.prisma.poll.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { _count: { select: { votes: true } } } });
  }
  async createPoll(dto: PollDto, u: AuthenticatedUser) {
    const options = dto.options.map((label, i) => ({ id: `o${i + 1}`, label: label.trim() }));
    if (new Set(options.map((o) => o.label.toLowerCase())).size !== options.length) throw new BadRequestException({ message: 'Options must be different', code: 'DUPLICATE_OPTIONS' });
    const p = await this.prisma.poll.create({ data: { language: dto.language, question: dto.question, options, articleId: dto.articleId ?? null, closesAt: dto.closesAt ?? null, createdById: u.id } });
    await this.audit.log({ action: 'poll.create', actorId: u.id, entityType: 'Poll', entityId: p.id });
    return p;
  }
  async pollStatus(id: string, status: 'OPEN' | 'CLOSED', u: AuthenticatedUser) {
    const p = await this.prisma.poll.update({ where: { id }, data: { status } }).catch(() => {
      throw new NotFoundException();
    });
    publicCache.bump();
    await this.audit.log({ action: `poll.${status.toLowerCase()}`, actorId: u.id, entityType: 'Poll', entityId: id });
    return p;
  }
  async adminPoll(id: string) {
    return this.pollView(id);
  }
  /** Public: the poll under a story, or the newest open poll for the homepage. */
  async publicPoll(req: Request, language: 'en' | 'hi', articleId?: string) {
    const p = await this.prisma.poll.findFirst({ where: { language, status: { in: ['OPEN', 'CLOSED'] }, ...(articleId ? { articleId } : { articleId: null, status: 'OPEN', OR: [{ closesAt: null }, { closesAt: { gt: new Date() } }] }) }, orderBy: { createdAt: 'desc' } });
    if (!p) return null;
    const mine = await this.prisma.pollVote.findUnique({ where: { pollId_voterHash: { pollId: p.id, voterHash: this.readerHash(req, `poll:${p.id}`) } } });
    return this.pollView(p.id, mine?.optionId);
  }
  async vote(req: Request, id: string, optionId: string) {
    const p = await this.prisma.poll.findUnique({ where: { id } });
    if (!p || p.status !== 'OPEN' || (p.closesAt && p.closesAt <= new Date())) throw new ConflictException({ message: 'This poll is closed', code: 'POLL_CLOSED' });
    if (!(p.options as { id: string }[]).some((o) => o.id === optionId)) throw new BadRequestException({ message: 'Unknown option', code: 'BAD_OPTION' });
    const voterHash = this.readerHash(req, `poll:${id}`);
    try {
      await this.prisma.pollVote.create({ data: { pollId: id, optionId, voterHash } });
    } catch {
      const mine = await this.prisma.pollVote.findUnique({ where: { pollId_voterHash: { pollId: id, voterHash } } });
      return { ...(await this.pollView(id, mine?.optionId)), alreadyVoted: true };
    }
    return this.pollView(id, optionId);
  }

  // ── Comments ──
  async postComment(req: Request, language: 'en' | 'hi', slug: string, dto: CommentDto) {
    if (dto.website) return { ok: true, status: 'PENDING' }; // bots get the same answer, nothing is stored
    const a = await this.prisma.article.findUnique({ where: { language_slug: { language, slug } }, select: { id: true, status: true } });
    if (!a || a.status !== 'PUBLISHED') throw new NotFoundException();
    const c = await this.prisma.readerComment.create({ data: { articleId: a.id, name: dto.name, body: dto.body, ipHash: this.readerHash(req, 'comment') } });
    return { ok: true, status: c.status, held: BANNED.test(dto.body) };
  }
  async publicComments(language: 'en' | 'hi', slug: string) {
    const a = await this.prisma.article.findUnique({ where: { language_slug: { language, slug } }, select: { id: true, status: true } });
    if (!a || a.status !== 'PUBLISHED') throw new NotFoundException();
    const rows = await this.prisma.readerComment.findMany({ where: { articleId: a.id, status: 'APPROVED' }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, name: true, body: true, createdAt: true } });
    return rows;
  }
  async queue(status: string) {
    const rows = await this.prisma.readerComment.findMany({ where: { status: ['PENDING', 'APPROVED', 'REJECTED'].includes(status) ? status : 'PENDING' }, orderBy: { createdAt: 'desc' }, take: 200 });
    const arts = new Map((await this.prisma.article.findMany({ where: { id: { in: rows.map((r) => r.articleId) } }, select: { id: true, headline: true, slug: true, language: true, category: { select: { slug: true } } } })).map((a) => [a.id, a]));
    return rows.map(({ ipHash: _h, ...r }) => ({ ...r, hasLink: BANNED.test(r.body), article: arts.get(r.articleId) ?? null }));
  }
  async moderate(id: string, status: 'APPROVED' | 'REJECTED', u: AuthenticatedUser) {
    const c = await this.prisma.readerComment.update({ where: { id }, data: { status, moderatedById: u.id, moderatedAt: new Date() } }).catch(() => {
      throw new NotFoundException();
    });
    await this.audit.log({ action: `comment.${status.toLowerCase()}`, actorId: u.id, entityType: 'ReaderComment', entityId: id });
    return c;
  }

  // ── Podcasts ──
  private async uniqueSlug(language: 'en' | 'hi', title: string) {
    const base = slugify(title, 80) || 'episode';
    for (let i = 1; ; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      if (!(await this.prisma.podcastEpisode.findUnique({ where: { language_slug: { language, slug } } }))) return slug;
    }
  }
  private async checkAudio(id?: string) {
    if (id && !(await this.prisma.media.findFirst({ where: { id, kind: 'AUDIO', scope: 'LIBRARY' } }))) throw new BadRequestException({ message: 'Choose an audio file from the media library', code: 'INVALID_AUDIO' });
  }
  listEpisodes() {
    return this.prisma.podcastEpisode.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  }
  async createEpisode(dto: EpisodeDto, u: AuthenticatedUser) {
    if (!dto.language || !dto.title || !dto.show || !dto.audioMediaId) throw new BadRequestException({ message: 'Language, show, title and audio are required', code: 'REQUIRED' });
    await this.checkAudio(dto.audioMediaId);
    const e = await this.prisma.podcastEpisode.create({ data: { ...clean(dto), language: dto.language, show: dto.show, title: dto.title, audioMediaId: dto.audioMediaId, slug: await this.uniqueSlug(dto.language, dto.title), createdById: u.id } });
    await this.audit.log({ action: 'podcast.create', actorId: u.id, entityType: 'PodcastEpisode', entityId: e.id });
    return e;
  }
  async updateEpisode(id: string, dto: EpisodeDto, u: AuthenticatedUser) {
    await this.checkAudio(dto.audioMediaId);
    const { language: _l, ...rest } = dto;
    const e = await this.prisma.podcastEpisode.update({ where: { id }, data: clean(rest) }).catch(() => {
      throw new NotFoundException();
    });
    await this.audit.log({ action: 'podcast.update', actorId: u.id, entityType: 'PodcastEpisode', entityId: id });
    return e;
  }
  async episodeStatus(id: string, status: 'PUBLISHED' | 'DRAFT' | 'ARCHIVED', u: AuthenticatedUser) {
    const cur = await this.prisma.podcastEpisode.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException();
    const e = await this.prisma.podcastEpisode.update({ where: { id }, data: { status, ...(status === 'PUBLISHED' ? { publishedAt: cur.publishedAt ?? new Date() } : {}) } });
    publicCache.bump();
    await this.audit.log({ action: `podcast.${status.toLowerCase()}`, actorId: u.id, entityType: 'PodcastEpisode', entityId: id });
    return e;
  }
  private episodeView(e: { id: string; slug: string; language: string; show: string; title: string; description: string | null; coverMediaId: string | null; durationSec: number | null; publishedAt: Date | null; playCount: number }) {
    return { id: e.id, slug: e.slug, path: `/${e.language}/podcasts/${encodeURIComponent(e.slug)}`, show: e.show, title: e.title, description: e.description, cover: e.coverMediaId ? this.storage.signFilePath(e.coverMediaId, 'web', 6 * 3600) : null, durationSec: e.durationSec, publishedAt: e.publishedAt?.toISOString() ?? null, plays: e.playCount, audio: `/api/v1/public/podcast-audio/${e.id}` };
  }
  async publicEpisodes(language: 'en' | 'hi') {
    const rows = await this.prisma.podcastEpisode.findMany({ where: { language, status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' }, take: 60 });
    return rows.map((e) => this.episodeView(e));
  }
  async publicEpisode(language: 'en' | 'hi', slug: string) {
    const e = await this.prisma.podcastEpisode.findUnique({ where: { language_slug: { language, slug } } });
    if (!e || e.status !== 'PUBLISHED') throw new NotFoundException();
    const more = await this.prisma.podcastEpisode.findMany({ where: { language, status: 'PUBLISHED', show: e.show, id: { not: e.id } }, orderBy: { publishedAt: 'desc' }, take: 8 });
    const tr = await this.prisma.transcript.findFirst({ where: { subjectType: 'PODCAST', subjectId: e.id, status: 'APPROVED' }, select: { text: true } });
    return { ...this.episodeView(e), more: more.map((x) => this.episodeView(x)), transcript: tr?.text ?? null };
  }
  async audioFor(id: string) {
    const e = await this.prisma.podcastEpisode.findUnique({ where: { id } });
    if (!e || e.status !== 'PUBLISHED') throw new NotFoundException();
    const m = await this.prisma.media.findUnique({ where: { id: e.audioMediaId } });
    if (!m) throw new NotFoundException();
    return m;
  }
  async countPlay(id: string) {
    const r = await this.prisma.podcastEpisode.updateMany({ where: { id, status: 'PUBLISHED' }, data: { playCount: { increment: 1 } } });
    if (r.count === 1) {
      const e = await this.prisma.podcastEpisode.findUnique({ where: { id }, select: { language: true } });
      await countDaily(this.prisma, 'PODCAST', id, e?.language ?? null);
    }
    return { counted: r.count === 1 };
  }
}

@ApiTags('engagement')
@ApiBearerAuth()
@Controller()
export class EngagementController {
  constructor(
    private readonly svc: EngagementService,
    private readonly storage: StorageService,
  ) {}

  // Polls (staff)
  @Get('polls') @RequirePermissions('engagement.read')
  polls() {
    return this.svc.listPolls();
  }
  @Get('polls/:id') @RequirePermissions('engagement.read')
  poll(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.adminPoll(id);
  }
  @Post('polls') @RequirePermissions('engagement.manage')
  createPoll(@Body() dto: PollDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createPoll(dto, u);
  }
  @Post('polls/:id/status') @HttpCode(200) @RequirePermissions('engagement.manage')
  pollStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PollStatusDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.pollStatus(id, dto.status, u);
  }
  // Polls (readers)
  @Public() @Get('public/poll/:lang')
  publicPoll(@Req() req: Request, @Param('lang') l: string, @Query('article') article?: string) {
    return this.svc.publicPoll(req, l === 'hi' ? 'hi' : 'en', article && /^[0-9a-f-]{36}$/.test(article) ? article : undefined);
  }
  @Public() @Throttle({ default: { limit: 30, ttl: 3_600_000 } }) @Post('public/poll/:id/vote') @HttpCode(200)
  vote(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VoteDto) {
    return this.svc.vote(req, id, dto.optionId);
  }

  // Comments
  @Public() @Throttle({ default: { limit: 5, ttl: 3_600_000 } }) @Post('public/comments/:lang/:slug')
  comment(@Req() req: Request, @Param('lang') l: string, @Param('slug') slug: string, @Body() dto: CommentDto) {
    return this.svc.postComment(req, l === 'hi' ? 'hi' : 'en', slug.normalize('NFC').slice(0, 200), dto);
  }
  @Public() @Get('public/comments/:lang/:slug')
  comments(@Param('lang') l: string, @Param('slug') slug: string) {
    return this.svc.publicComments(l === 'hi' ? 'hi' : 'en', slug.normalize('NFC').slice(0, 200));
  }
  @Get('comments') @RequirePermissions('engagement.moderate')
  queue(@Query('status') status = 'PENDING') {
    return this.svc.queue(status);
  }
  @Patch('comments/:id') @RequirePermissions('engagement.moderate')
  moderate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ModerateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.moderate(id, dto.status, u);
  }

  // Podcasts
  @Get('podcasts') @RequirePermissions('podcasts.read')
  episodes() {
    return this.svc.listEpisodes();
  }
  @Post('podcasts') @RequirePermissions('podcasts.create')
  createEpisode(@Body() dto: EpisodeDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createEpisode(dto, u);
  }
  @Patch('podcasts/:id') @RequirePermissions('podcasts.update')
  updateEpisode(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EpisodeDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateEpisode(id, dto, u);
  }
  @Post('podcasts/:id/status') @HttpCode(200) @RequirePermissions('podcasts.publish')
  episodeStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EpisodeStatusDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.episodeStatus(id, dto.status, u);
  }
  @Public() @Get('public/podcasts/:lang')
  publicEpisodes(@Param('lang') l: string) {
    return this.svc.publicEpisodes(l === 'hi' ? 'hi' : 'en');
  }
  @Public() @Get('public/podcast/:lang/:slug')
  publicEpisode(@Param('lang') l: string, @Param('slug') slug: string) {
    return this.svc.publicEpisode(l === 'hi' ? 'hi' : 'en', slug.normalize('NFC').slice(0, 120));
  }
  /** Published episodes only; HTTP Range so listeners can skip ahead. */
  @Public() @SkipThrottle() @Get('public/podcast-audio/:id')
  async audio(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res() res: Response) {
    const m = await this.svc.audioFor(id);
    const total = await this.storage.size('private', m.storageKey);
    const r = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    let start = 0;
    let end = total - 1;
    if (r) {
      start = r[1] ? Number(r[1]) : Math.max(0, total - Number(r[2] || 0));
      if (r[1] && r[2]) end = Math.min(Number(r[2]), total - 1);
      if (start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`);
        return res.end();
      }
    }
    const part = await this.storage.getRange('private', m.storageKey, start, end);
    res.status(r ? 206 : 200);
    res.setHeader('Content-Type', m.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', String(part.end - part.start + 1));
    if (r) res.setHeader('Content-Range', `bytes ${part.start}-${part.end}/${total}`);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    part.stream.pipe(res);
  }
  @Public() @Post('public/podcast-play/:id') @HttpCode(200)
  play(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.countPlay(id);
  }
}

@Module({ imports: [StorageModule], controllers: [EngagementController], providers: [EngagementService] })
export class EngagementModule {}

