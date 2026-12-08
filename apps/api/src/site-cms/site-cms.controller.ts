import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, NotFoundException, BadRequestException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { Language } from '@trieagle/database';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AnalyticsService, istToday } from '../public-site/analytics.service.js';
import { ReportsService } from '../advertising/reports.service.js';
import { SiteCmsService } from './site-cms.service.js';
import { ArticleFooterDto, GalleryDto, GalleryItemsDto, GalleryUpdateDto, SectionsDto, SlotDto, SlotUpdateDto, StaticPageDto, TopicDto, SiteContactDto } from './site-cms.dto.js';

const lang = (l?: string): Language | undefined => (l === 'en' || l === 'hi' ? l : undefined);
const reqLang = (l: string): Language => {
  const v = lang(l);
  if (!v) throw new NotFoundException();
  return v;
};

@ApiTags('site-cms')
@ApiBearerAuth()
@Controller()
export class SiteCmsController {
  constructor(
    private readonly svc: SiteCmsService,
    private readonly analytics: AnalyticsService,
    private readonly reports: ReportsService,
  ) {}

  // Homepage curation
  @Get('homepage/:lang') @RequirePermissions('homepage.manage')
  homepage(@Param('lang') l: string) {
    return this.svc.homepage(reqLang(l));
  }
  @Post('homepage/slots') @RequirePermissions('homepage.manage')
  addSlot(@Body() dto: SlotDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.addSlot(dto, u);
  }
  @Patch('homepage/slots/:id') @RequirePermissions('homepage.manage')
  updateSlot(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SlotUpdateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateSlot(id, dto, u);
  }
  @Delete('homepage/slots/:id') @HttpCode(204) @RequirePermissions('homepage.manage')
  removeSlot(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.removeSlot(id, u);
  }
  @Put('homepage/sections') @RequirePermissions('homepage.manage')
  sections(@Body() dto: SectionsDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setSections(dto, u);
  }
  @Post('homepage/topics') @RequirePermissions('homepage.manage')
  addTopic(@Body() dto: TopicDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.addTopic(dto, u);
  }
  @Patch('homepage/topics/:id') @RequirePermissions('homepage.manage')
  updateTopic(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TopicDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateTopic(id, dto, u);
  }
  @Delete('homepage/topics/:id') @HttpCode(204) @RequirePermissions('homepage.manage')
  removeTopic(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.removeTopic(id, u);
  }

  // Galleries
  @Get('galleries') @RequirePermissions('galleries.read')
  galleries(@Query('language') l?: string) {
    return this.svc.listGalleries(lang(l));
  }
  @Get('galleries/:id') @RequirePermissions('galleries.read')
  gallery(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getGallery(id);
  }
  @Post('galleries') @RequirePermissions('galleries.create')
  createGallery(@Body() dto: GalleryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createGallery(dto, u);
  }
  @Patch('galleries/:id') @RequirePermissions('galleries.update')
  updateGallery(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GalleryUpdateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateGallery(id, dto, u);
  }
  @Put('galleries/:id/items') @RequirePermissions('galleries.update')
  items(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GalleryItemsDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setGalleryItems(id, dto.items, u);
  }
  @Post('galleries/:id/publish') @HttpCode(200) @RequirePermissions('galleries.update')
  publishGallery(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.publishGallery(id, true, u);
  }
  @Post('galleries/:id/unpublish') @HttpCode(200) @RequirePermissions('galleries.update')
  unpublishGallery(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.publishGallery(id, false, u);
  }
  @Delete('galleries/:id') @HttpCode(204) @RequirePermissions('galleries.delete')
  deleteGallery(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.deleteGallery(id, u);
  }

  // Static pages
  @Get('pages') @RequirePermissions('pages.read')
  pages() {
    return this.svc.pages();
  }
  @Get('pages/:lang/:key/draft') @RequirePermissions('pages.update')
  pageDraft(@Param('lang') l: string, @Param('key') key: string) {
    return this.svc.draft(reqLang(l), key);
  }
  @Get('settings/article-footer') @RequirePermissions('pages.read')
  articleFooter() {
    return this.svc.articleFooter();
  }
  @Put('settings/article-footer') @RequirePermissions('pages.publish')
  setArticleFooter(@Body() dto: ArticleFooterDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setArticleFooter(dto as never, u);
  }
  @Get('settings/site-contact') @RequirePermissions('pages.read')
  siteContact() {
    return this.svc.siteContact();
  }
  @Put('settings/site-contact') @RequirePermissions('pages.publish')
  setSiteContact(@Body() dto: SiteContactDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setSiteContact(dto, u);
  }
  @Put('pages/:lang/:key') @RequirePermissions('pages.update')
  savePage(@Param('lang') l: string, @Param('key') key: string, @Body() dto: StaticPageDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.savePage(reqLang(l), key, dto, u);
  }

  // Website analytics
  /** Live reader summary for the dashboard (genuine views only; see `counting`). */
  @Get('analytics/dashboard') @RequirePermissions('analytics.read')
  dashboard() {
    return this.analytics.dashboard();
  }

  @Get('analytics/overview') @RequirePermissions('analytics.read')
  async overview(@Query('from') from?: string, @Query('to') to?: string, @Query('language') l = 'all', @Query('format') format?: string, @Res({ passthrough: true }) res?: Response, @CurrentUser() u?: AuthenticatedUser) {
    const t = to ? new Date(to) : istToday(); // analytics days run on India time
    const f = from ? new Date(from) : new Date(t.getTime() - 29 * 86_400_000);
    if (isNaN(+f) || isNaN(+t) || f > t || t.getTime() - f.getTime() > 731 * 86_400_000) throw new BadRequestException({ message: 'Invalid date range', code: 'INVALID_RANGE' });
    const data = await this.analytics.overview(f, t, ['en', 'hi'].includes(l) ? l : 'all');
    if (format !== 'csv') return data;
    if (!u?.permissions.has('analytics.export')) throw new BadRequestException({ message: 'Export requires the analytics export permission', code: 'PERMISSION_DENIED' });
    res!.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res!.setHeader('Content-Disposition', `attachment; filename="website-analytics-${f.toISOString().slice(0, 10)}-to-${t.toISOString().slice(0, 10)}.csv"`);
    return '﻿' + this.reports.toCsv(['Date', 'Page views', 'Visitors'], data.daily.map((d) => [d.date, d.pageViews, d.visitors]));
  }
}
