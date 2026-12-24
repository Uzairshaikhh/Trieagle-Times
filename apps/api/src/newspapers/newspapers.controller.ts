import { HttpCode, Put, BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { NewspapersService } from './newspapers.service.js';
import { AutoBackupDto, AutoModeDto, ContinueStoryDto, AssignIssueDto, CreateIssueDto, GenerateDto, IssuePeriodDto, IssueTransitionDto, OwnAdDto, PageCountDto, PageMetaDto, MoveBlockDto, PrintSettingsDto, PageEditDto, PlaceAdDto, PlaceStoryDto, ScheduleDto, UnplaceAdDto, UnplaceStoryDto, WriteStoryDto } from './newspapers.dto.js';
import { IssuesService } from './issues.service.js';
import { PageDesignService } from './page-design.service.js';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';

class PageDesignDto {
  @IsUUID() templateId!: string;
  @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @IsInt() @Min(0) @Max(63) pageIndex!: number;
  /** Put the page's stories, continuations, typed texts and own advertisements back on the new design. */
  @IsOptional() @IsBoolean() keepStories?: boolean;
}
class ApplyDesignDto {
  @IsUUID() templateId!: string;
  @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @IsOptional() @IsBoolean() keepStories?: boolean;
}
class PagePairDto {
  @IsInt() @Min(1) @Max(64) from!: number;
  @IsInt() @Min(1) @Max(64) to!: number;
}
class SaveDesignDto {
  @IsString() @Length(3, 120) name!: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
import { PrismaService } from '../prisma/prisma.service.js';
import { periodProblem } from '@trieagle/shared';
import { AuditService } from '../audit/audit.service.js';

/** Newspaper issues and the page designer (Phase 6). Workflow and versions: Phase 8. */
@ApiTags('newspapers')
@ApiBearerAuth()
@Controller()
export class NewspapersController {
  constructor(
    private readonly svc: NewspapersService,
    private readonly issues: IssuesService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly design: PageDesignService,
  ) {}

  // ── Page-by-page design control ──
  @Post('newspapers/:id/masthead-banner') @HttpCode(200) @RequirePermissions('designer.use', 'issues.update')
  mastheadBanner(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.design.applyBanner(id, u);
  }
  @Post('newspapers/:id/pages/:n/blank') @HttpCode(200) @RequirePermissions('designer.use', 'issues.update')
  pageBlank(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @CurrentUser() u: AuthenticatedUser) {
    return this.design.blankOut(id, n, u);
  }
  @Post('newspapers/:id/pages/:n/design') @RequirePermissions('designer.use', 'issues.update')
  pageDesign(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: PageDesignDto, @CurrentUser() u: AuthenticatedUser) {
    return this.design.replacePage(id, n, dto, u);
  }
  @Post('newspapers/:id/design') @RequirePermissions('designer.use', 'issues.update')
  applyDesign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApplyDesignDto, @CurrentUser() u: AuthenticatedUser) {
    return this.design.applyDesign(id, dto, u);
  }
  @Post('newspapers/:id/pages-copy') @RequirePermissions('designer.use', 'issues.update')
  copyPage(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PagePairDto, @CurrentUser() u: AuthenticatedUser) {
    return this.design.copyPage(id, dto.from, dto.to, u);
  }
  @Post('newspapers/:id/pages-move') @RequirePermissions('designer.use', 'issues.update')
  movePage(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PagePairDto, @CurrentUser() u: AuthenticatedUser) {
    return this.design.movePage(id, dto.from, dto.to, u);
  }
  @Post('newspapers/:id/save-as-design') @RequirePermissions('templates.create', 'issues.read')
  saveAsDesign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveDesignDto, @CurrentUser() u: AuthenticatedUser) {
    return this.design.saveAsDesign(id, dto, u);
  }

  @Get('templates') @RequireAnyPermission('templates.read', 'issues.create')
  templates(@Query('language') language?: string, @Query('category') category?: string, @Query('editionId') editionId?: string) {
    return this.svc.templates(language === 'en' || language === 'hi' ? language : undefined, category, editionId);
  }
  @Get('templates/:id') @RequireAnyPermission('templates.read', 'issues.create')
  template(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.template(id);
  }

  @Get('newspapers') @RequirePermissions('issues.read')
  list(@Query('editionId') editionId?: string, @Query('status') status?: string, @Query('language') language?: string) {
    return this.svc.list({ editionId, status, language });
  }
  @Post('newspapers') @RequirePermissions('issues.create')
  create(@Body() dto: CreateIssueDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.create(dto, u);
  }
  @Get('newspapers/:id') @RequirePermissions('issues.read')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.get(id, u);
  }
  @Get('newspapers/:id/stories') @RequirePermissions('issues.read', 'articles.read')
  stories(@Param('id', ParseUUIDPipe) id: string, @Query('q') q?: string, @Query('language') language?: string) {
    return this.svc.stories(id, q, language);
  }
  @Get('newspapers/:id/pages/:n') @RequirePermissions('issues.read')
  page(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.page(id, n, 'web', u);
  }
  @Patch('newspapers/:id/pages/:n') @RequirePermissions('designer.use', 'issues.update')
  edit(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: PageEditDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.edit(id, n, dto.expectedRevision, dto.ops, u);
  }
  @Post('newspapers/:id/pages/:n/place') @RequirePermissions('designer.use', 'issues.update')
  place(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: PlaceStoryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.place(id, n, dto.group, dto.articleId, dto.expectedRevision, u);
  }
  @Post('newspapers/:id/pages/:n/write') @RequirePermissions('designer.use', 'issues.update')
  writeStory(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: WriteStoryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.writeStory(id, n, dto, u);
  }
  @Put('newspapers/:id/pages/:n/auto-mode') @RequirePermissions('designer.use', 'issues.update')
  autoMode(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: AutoModeDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setAutoMode(id, n, dto.on, u);
  }
  @Post('newspapers/:id/pages/:n/auto-backup') @HttpCode(200) @RequirePermissions('designer.use', 'issues.update')
  autoBackup(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: AutoBackupDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.saveAutoBackup(id, n, dto, u);
  }
  @Post('newspapers/:id/pages/:n/continue') @HttpCode(200) @RequirePermissions('designer.use', 'issues.update')
  continueStory(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: ContinueStoryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.continueStory(id, n, dto, u);
  }
  @Post('newspapers/:id/pages/:n/stop-continuation') @HttpCode(200) @RequirePermissions('designer.use', 'issues.update')
  stopContinuation(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: UnplaceStoryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.stopContinuation(id, n, dto.group, dto.expectedRevision, u);
  }
  @Post('newspapers/:id/pages/:n/unplace') @RequirePermissions('designer.use', 'issues.update')
  unplace(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: UnplaceStoryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.unplace(id, n, dto.group, dto.expectedRevision, u);
  }

  // ── Workflow (Phase 8) ──
  @Get('newspapers-approvals') @RequirePermissions('issues.approve')
  approvals(@Query('status') status?: string, @Query('language') language?: string, @Query('editionId') editionId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.issues.approvals({ status, language, editionId, from, to });
  }
  @Get('newspapers-approvals/count') @RequirePermissions('issues.approve')
  approvalCount() {
    return this.issues.pendingCount();
  }
  @Get('newspapers-mine') @RequirePermissions('issues.read')
  mine(@CurrentUser() u: AuthenticatedUser) {
    return this.issues.mine(u);
  }
  @Get('newspapers/:id/workflow') @RequirePermissions('issues.read')
  workflow(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.summary(id, u);
  }
  @Get('newspapers/:id/checks') @RequirePermissions('issues.read')
  checks(@Param('id', ParseUUIDPipe) id: string) {
    return this.issues.checks(id);
  }
  @Patch('newspapers/:id') @RequirePermissions('issues.update')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignIssueDto, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.assign(id, dto, u);
  }
  /** Change the dates an issue covers (e.g. 16–31 December). Not once it is published. */
  @Put('newspapers/:id/period') @RequirePermissions('issues.update')
  async setPeriod(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IssuePeriodDto, @CurrentUser() u: AuthenticatedUser) {
    const bad = periodProblem(dto.issueDate, dto.periodEnd);
    if (bad) throw new BadRequestException({ message: bad, code: 'INVALID_PERIOD' });
    const n = await this.prisma.newspaper.findUnique({ where: { id }, select: { status: true } });
    if (!n) throw new NotFoundException();
    if (n.status === 'PUBLISHED' || n.status === 'ARCHIVED') throw new BadRequestException({ message: 'A published issue keeps its dates', code: 'PUBLISHED' });
    const data = { issueDate: new Date(`${dto.issueDate}T00:00:00Z`), periodEnd: new Date(`${dto.periodEnd}T00:00:00Z`) };
    await this.prisma.newspaper.update({ where: { id }, data });
    await this.prisma.epaperArchive.updateMany({ where: { newspaperId: id }, data });
    await this.audit.log({ action: 'issue.period', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: dto as unknown as Record<string, string> });
    return { ok: true, issueDate: dto.issueDate, periodEnd: dto.periodEnd };
  }
  @Get('newspapers/:id/versions/:v') @RequirePermissions('issues.read')
  version(@Param('id', ParseUUIDPipe) id: string, @Param('v', ParseIntPipe) v: number) {
    return this.issues.version(id, v);
  }
  @Post('newspapers/:id/pages') @RequirePermissions('designer.use', 'issues.update')
  addPages(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PageCountDto, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.addPages(id, dto, u);
  }
  @Delete('newspapers/:id/pages/:n') @RequirePermissions('designer.use', 'issues.update')
  deletePage(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Query('force') force: string | undefined, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.deletePage(id, n, force === 'true', u);
  }
  @Post('newspapers/:id/pages/:n/duplicate') @RequirePermissions('designer.use', 'issues.update')
  duplicatePage(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @CurrentUser() u: AuthenticatedUser) {
    return this.design.duplicatePage(id, n, u);
  }
  @Patch('newspapers/:id/pages/:n/meta') @RequirePermissions('designer.use', 'issues.update')
  pageMeta(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() dto: PageMetaDto, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.setPageMeta(id, n, dto, u);
  }
  @Post('newspapers/:id/blocks/:blockId/move-to-page') @HttpCode(200) @RequirePermissions('designer.use', 'issues.update')
  moveBlock(@Param('id', ParseUUIDPipe) id: string, @Param('blockId', ParseUUIDPipe) blockId: string, @Body() dto: MoveBlockDto, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.moveBlock(id, blockId, dto.toPage, u);
  }
  @Delete('newspapers/:id/pages') @RequirePermissions('designer.use', 'issues.update')
  removePages(@Param('id', ParseUUIDPipe) id: string, @Query('count', ParseIntPipe) count: number, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.removePages(id, count, u);
  }
  @Get('settings/print') @RequirePermissions('issues.read')
  printSettings() {
    return this.issues.printSettings();
  }
  @Put('settings/print') @RequirePermissions('settings.update_system')
  setPrintSettings(@Body() dto: PrintSettingsDto, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.setPrintSettings(dto, u);
  }
  /** Candidate stories (full text, photo sizes) for composing a page in the designer. */
  @Get('newspapers/:id/pages/:n/compose-pool') @RequirePermissions('designer.use')
  composePool(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number) {
    return this.issues.composePool(id, n);
  }
  @Post('newspapers/:id/autofill') @RequirePermissions('designer.use', 'issues.update')
  autofill(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.autofill(id, u);
  }
  @Get('newspapers/:id/print-ads') @RequirePermissions('issues.read')
  printAds(@Param('id', ParseUUIDPipe) id: string) {
    return this.issues.printAds(id);
  }
  @Post('newspapers/:id/print-ads/place') @RequirePermissions('designer.use', 'issues.update')
  placeAd(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PlaceAdDto, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.placeAd(id, dto.blockId, dto.bookingId, u);
  }
  @Post('newspapers/:id/own-ads/place') @RequirePermissions('designer.use', 'issues.update')
  placeOwnAd(@Param('id', ParseUUIDPipe) id: string, @Body() dto: OwnAdDto, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.placeOwnAd(id, dto.blockId, dto.mediaId, dto.advertiser, u);
  }
  @Post('newspapers/:id/print-ads/unplace') @RequirePermissions('designer.use', 'issues.update')
  unplaceAd(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UnplaceAdDto, @CurrentUser() u: AuthenticatedUser) {
    return this.issues.unplaceAd(id, dto.blockId, u);
  }

  // ── Publication schedules ──
  @Get('schedules') @RequirePermissions('schedules.read')
  schedules() {
    return this.prisma.publicationSchedule.findMany({ orderBy: { createdAt: 'asc' }, include: { publication: { select: { name: true, language: true } }, edition: { select: { name: true } }, template: { select: { familyKey: true, name: true } } } });
  }
  private async scheduleData(dto: ScheduleDto) {
    const pub = await this.prisma.publication.findUnique({ where: { id: dto.publicationId } });
    if (!pub) throw new NotFoundException();
    if (!(await this.prisma.edition.findFirst({ where: { id: dto.editionId, publicationId: pub.id } }))) throw new BadRequestException({ message: 'Edition must belong to the publication', code: 'INVALID_EDITION' });
    if (!(await this.prisma.templateVersion.findFirst({ where: { templateId: dto.templateId, language: pub.language, isCurrent: true } }))) throw new BadRequestException({ message: 'Template has no version in this language', code: 'INVALID_TEMPLATE' });
    const from = new Date(`${dto.effectiveFrom}T00:00:00Z`);
    const to = dto.effectiveTo ? new Date(`${dto.effectiveTo}T00:00:00Z`) : null;
    if (to && to < from) throw new BadRequestException({ message: 'End date is before start date', code: 'INVALID_WINDOW' });
    return { publicationId: pub.id, editionId: dto.editionId, templateId: dto.templateId, frequency: pub.frequency, daysOfWeek: [...new Set(dto.daysOfWeek)].sort(), halfMonthly: dto.halfMonthly ?? false, deadlineTime: dto.deadlineTime, effectiveFrom: from, effectiveTo: to, isActive: dto.isActive ?? true };
  }
  @Post('schedules') @RequirePermissions('schedules.manage')
  async createSchedule(@Body() dto: ScheduleDto, @CurrentUser() u: AuthenticatedUser) {
    const s = await this.prisma.publicationSchedule.create({ data: await this.scheduleData(dto) });
    await this.audit.log({ action: 'schedule.create', actorId: u.id, entityType: 'PublicationSchedule', entityId: s.id });
    return s;
  }
  @Patch('schedules/:sid') @RequirePermissions('schedules.manage')
  async updateSchedule(@Param('sid', ParseUUIDPipe) sid: string, @Body() dto: ScheduleDto, @CurrentUser() u: AuthenticatedUser) {
    const s = await this.prisma.publicationSchedule.update({ where: { id: sid }, data: await this.scheduleData(dto) });
    await this.audit.log({ action: 'schedule.update', actorId: u.id, entityType: 'PublicationSchedule', entityId: s.id });
    return s;
  }
  @Post('schedules/generate') @RequirePermissions('schedules.manage', 'issues.create')
  async generate(@Body() dto: GenerateDto, @CurrentUser() u: AuthenticatedUser) {
    return { created: await this.issues.generateScheduled(dto.days, u.id) };
  }
}
