import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, Req, DefaultValuePipe, ForbiddenException } from '@nestjs/common';
import { StorageService } from '../storage/storage.service.js';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { randomInt } from 'node:crypto';
import { financialYear } from '@trieagle/shared';
import type { Language } from '@trieagle/database';
import { Public } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AuditService } from '../audit/audit.service.js';
import { nextDocumentNumber } from '../commercial/sequence.js';
import { requestMeta } from '../common/http/request-context.js';
import { PublicContentService } from './public-content.service.js';
import { AnalyticsService, countDaily } from './analytics.service.js';
import { AdEventDto, GrievanceDto, PageViewDto } from './public-site.dto.js';
import { NotFoundException } from '@nestjs/common';

const lang = (l: string): Language => {
  if (l !== 'en' && l !== 'hi') throw new NotFoundException();
  return l;
};
const pageNo = (p: number) => Math.min(Math.max(1, p), 500);
const GRIEVANCE_RESPONSE_DAYS = 15;

/** Read-only public endpoints for the website (published content only). */
@ApiTags('public')
@SkipThrottle()
@Controller('public')
export class PublicSiteController {
  constructor(
    private readonly content: PublicContentService,
    private readonly analytics: AnalyticsService,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  @Public() @Get('home/:lang')
  home(@Param('lang') l: string, @Query('edition') edition?: string) {
    return this.content.home(lang(l), edition?.slice(0, 60));
  }
  /** Running website ads for given slots (story, section and video pages). */
  @Public() @Get('ads/:lang')
  async adsFor(@Param('lang') l: string, @Query('slots') slots = '') {
    const want = new Set(slots.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 10));
    return (await this.content.ads(lang(l))).filter((a) => want.has(a.slot));
  }
  @Public() @Get('editions/:lang')
  editions(@Param('lang') l: string) {
    return this.prisma.edition.findMany({ where: { isActive: true, publication: { language: lang(l), frequency: 'DAILY' } }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, slug: true, name: true, type: true } });
  }
  /** News by date (India time). ?date=YYYY-MM-DD, default today. */
  @Public() @Get('by-date/:lang')
  byDate(@Param('lang') l: string, @Query('date') date?: string) {
    return this.content.byDate(lang(l), date);
  }
  @Public() @Get('latest/:lang')
  latest(@Param('lang') l: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
    return this.content.latestList(lang(l), pageNo(page));
  }
  /** Staff preview of any story via a signed one-hour link (never indexed, never cached). */
  @Public() @Get('preview/:id')
  async preview(@Param('id', ParseUUIDPipe) id: string, @Query('exp') exp: string, @Query('sig') sig: string) {
    if (!this.storage.verifyToken(`preview:${id}`, Number(exp), String(sig ?? ''))) throw new ForbiddenException({ message: 'This preview link has expired', code: 'BAD_SIGNATURE' });
    return this.content.article('en', '', id);
  }
  @Public() @Get('article/:lang/:slug')
  article(@Param('lang') l: string, @Param('slug') slug: string) {
    return this.content.article(lang(l), slug.normalize('NFC'));
  }
  @Public() @Get('category/:lang/:slug')
  category(@Param('lang') l: string, @Param('slug') slug: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number, @Query('sub') sub?: string) {
    return this.content.category(lang(l), slug, pageNo(page), sub);
  }
  @Public() @Get('topic/:lang/:slug')
  topic(@Param('lang') l: string, @Param('slug') slug: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
    return this.content.topic(lang(l), slug.normalize('NFC'), pageNo(page));
  }
  @Public() @Get('edition/:lang/:slug')
  edition(@Param('lang') l: string, @Param('slug') slug: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
    return this.content.edition(lang(l), slug, pageNo(page));
  }
  // Fetched server-side by the website (one shared IP): abuse limits belong at the edge/CDN.
  @Public() @Get('search/:lang')
  search(@Param('lang') l: string, @Query('q') q = '', @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number, @Query() f: Record<string, string>) {
    const type = ['articles', 'videos', 'shorts', 'photos', 'live', 'epaper'].includes(f['type'] ?? '') ? f['type'] : undefined;
    const section = /^[a-z0-9-]{1,60}$/.test(f['section'] ?? '') ? f['section'] : undefined;
    return this.content.search(lang(l), q, pageNo(page), { type, section, from: f['from']?.slice(0, 10), to: f['to']?.slice(0, 10) });
  }
  @Public() @Get('author/:lang/:slug')
  author(@Param('lang') l: string, @Param('slug') slug: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
    return this.content.author(slug, lang(l), pageNo(page));
  }
  @Public() @Get('team/:lang')
  team(@Param('lang') l: string) {
    return this.content.team(lang(l));
  }
  @Public() @Get('videos/:lang')
  videos(@Param('lang') l: string, @Query('kind') kind?: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1, @Query('category') category?: string) {
    return this.content.videoList(lang(l), kind === 'short' ? 'SHORT' : kind === 'standard' ? 'STANDARD' : undefined, pageNo(page), category && /^[a-z0-9-]{1,60}$/.test(category) ? category : undefined);
  }
  @Public() @Get('shorts/:lang')
  shorts(@Param('lang') l: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1, @Query('start') start?: string) {
    return this.content.shorts(lang(l), pageNo(page), start?.normalize('NFC').slice(0, 120));
  }
  @Public() @Get('video/:lang/:slug')
  video(@Param('lang') l: string, @Param('slug') slug: string) {
    return this.content.videoOne(lang(l), slug.normalize('NFC'));
  }
  @Public() @Get('photos/:lang')
  photos(@Param('lang') l: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
    return this.content.galleryList(lang(l), pageNo(page));
  }
  @Public() @Get('photo/:lang/:slug')
  photo(@Param('lang') l: string, @Param('slug') slug: string) {
    return this.content.galleryOne(lang(l), slug.normalize('NFC'));
  }
  /** Official social media links for the footer (only what the publisher has set). */
  @Public() @Get('social')
  async social() {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: 'site.social' } });
    return (row?.value ?? {}) as Record<string, string>;
  }
  /** Publisher contact details for the Contact page (only what has been filled in). */
  @Public() @Get('site-contact')
  siteContact() {
    return this.content.siteContact();
  }
  @Public() @Get('pages/:lang')
  pages(@Param('lang') l: string) {
    return this.content.pageList(lang(l));
  }
  @Public() @Get('page/:lang/:key')
  page(@Param('lang') l: string, @Param('key') key: string) {
    return this.content.staticPage(lang(l), key);
  }
  @Public() @Get('sitemap/:lang')
  sitemap(@Param('lang') l: string) {
    return this.content.sitemap(lang(l));
  }

  /** Page-view beacon (no cookies, no personal data stored). */
  @Public() @SkipThrottle({ default: false }) @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post('analytics/pv') @HttpCode(204) @Header('Cache-Control', 'no-store')
  async pv(@Body() dto: PageViewDto, @Req() req: Request) {
    if (!(dto.path === `/${dto.language}` || dto.path.startsWith(`/${dto.language}/`))) throw new BadRequestException({ message: 'The page language does not match its address', code: 'LANGUAGE_MISMATCH' });
    const host = (req.headers['x-forwarded-host'] as string | undefined) ?? req.headers.host;
    await this.analytics.record(dto, req.ip ?? null, String(req.headers['user-agent'] ?? ''), host?.split(':')[0]);
  }

  /** Ad view (shown on screen) or click beacon: per-booking daily counts only, nothing about the reader. */
  @Public() @SkipThrottle({ default: false }) @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post('analytics/ad') @HttpCode(204) @Header('Cache-Control', 'no-store')
  async adEvent(@Body() dto: AdEventDto, @Req() req: Request) {
    if (!req.headers['user-agent'] || /bot|crawl|spider|slurp|preview/i.test(String(req.headers['user-agent']))) return;
    // Only real website ads: a booking, or an ad the newsroom placed directly.
    if (!(await this.prisma.adBooking.findFirst({ where: { id: dto.bookingId, channel: 'WEB' }, select: { id: true } })) && !(await this.prisma.webAd.findUnique({ where: { id: dto.bookingId }, select: { id: true } }))) return;
    await countDaily(this.prisma, dto.type === 'click' ? 'AD_CLICK' : 'AD_VIEW', dto.bookingId, dto.language);
  }

  /** Reader grievances / complaints (contact form for the Grievance Officer). */
  @Public() @SkipThrottle({ default: false }) @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post('grievances')
  async grievance(@Body() dto: GrievanceDto, @Req() req: Request) {
    const dueBy = new Date(Date.now() + GRIEVANCE_RESPONSE_DAYS * 86_400_000);
    // Honeypot: reply exactly like a real submission (same ticket shape), store nothing.
    if (dto.website?.trim()) return { ticket: `TT/GRV/${financialYear()}/${String(randomInt(1, 99999)).padStart(5, '0')}`, dueBy: dueBy.toISOString() };
    const meta = requestMeta(req);
    const g = await this.prisma.$transaction(async (tx) => {
      const consent = await tx.consentRecord.create({
        data: { purpose: 'GRIEVANCE', noticeVersion: 'grievance-form-2026-12', subjectEmail: dto.email, granted: true, ipHash: this.analytics.hashIp(meta.ip, 'grievance') },
      });
      return tx.grievanceRequest.create({
        data: {
          ticketNumber: await nextDocumentNumber(tx, 'grievance'),
          name: dto.name,
          email: dto.email,
          phone: dto.phone ?? null,
          subject: dto.subject,
          details: dto.details,
          relatedUrl: dto.relatedUrl ?? null,
          category: dto.category ?? 'COMPLAINT',
          dueBy,
          consentRecordId: consent.id,
        },
      });
    });
    await this.audit.log({ action: 'grievance.received', entityType: 'GrievanceRequest', entityId: g.id, metadata: { ticket: g.ticketNumber } });
    await this.notifications.toPermission('grievances.read', { type: 'grievance', title: `New ${(dto.category ?? 'COMPLAINT').toLowerCase()} request ${g.ticketNumber}`, body: dto.subject, link: '/grievances' });
    return { ticket: g.ticketNumber, dueBy: dueBy.toISOString() };
  }
}
