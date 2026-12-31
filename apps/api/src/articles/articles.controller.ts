import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ArticlesService } from './articles.service.js';
import { StorageService } from '../storage/storage.service.js';
import { ArticleQueryDto, SimilarQueryDto, CorrectionDto, PublishedAtDto, CreateArticleDto, RestoreVersionDto, TransitionDto, UpdateArticleDto } from './dto/article.dto.js';

/**
 * Route permissions are the outer gate; ArticlesService applies ownership scoping
 * (read_own / update_own) and the workflow state machine on every call.
 */
@ApiTags('articles')
@ApiBearerAuth()
@Controller('articles')
export class ArticlesController {
  constructor(
    private readonly svc: ArticlesService,
    private readonly storage: StorageService,
  ) {}

  @Get() @RequireAnyPermission('articles.read', 'articles.read_own')
  list(@Query() q: ArticleQueryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.list(q, u);
  }
  /** Possible repeats: stories already written about the same incident, case or announcement. */
  @Post('similar') @HttpCode(200) @RequireAnyPermission('articles.read', 'articles.read_own')
  similar(@Body() dto: SimilarQueryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.similar(dto, u);
  }
  @Post() @RequirePermissions('articles.create')
  create(@Body() dto: CreateArticleDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.create(dto, u);
  }
  @Get(':id') @RequireAnyPermission('articles.read', 'articles.read_own')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.get(id, u);
  }
  @Patch(':id') @RequireAnyPermission('articles.update', 'articles.update_own')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateArticleDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.update(id, dto, u);
  }
  @Post(':id/transitions') @HttpCode(200) @RequireAnyPermission('articles.read', 'articles.read_own')
  transition(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransitionDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.transition(id, dto, u);
  }
  @Post(':id/duplicate') @RequirePermissions('articles.create')
  duplicate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.duplicate(id, u);
  }
  @Get(':id/compare') @RequireAnyPermission('articles.read', 'articles.read_own')
  compare(@Param('id', ParseUUIDPipe) id: string, @Query('from', ParseIntPipe) from: number, @Query('to', ParseIntPipe) to: number, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.compare(id, from, to, u);
  }
  /** A signed, one-hour link to the story rendered exactly as on the website (works before publication). */
  @Post(':id/preview-link') @HttpCode(200) @RequireAnyPermission('articles.read', 'articles.read_own')
  async preview(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    const a = await this.svc.get(id, u);
    const t = this.storage.signToken(`preview:${id}`, 3600);
    return { url: `${process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'}/${a.language}/preview/${id}?exp=${t.exp}&sig=${t.sig}`, expiresAt: new Date(t.exp * 1000).toISOString() };
  }
  @Get(':id/versions') @RequireAnyPermission('articles.read', 'articles.read_own')
  versions(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.versions(id, u);
  }
  @Get(':id/versions/:v') @RequireAnyPermission('articles.read', 'articles.read_own')
  version(@Param('id', ParseUUIDPipe) id: string, @Param('v', ParseIntPipe) v: number, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.version(id, v, u);
  }
  @Post(':id/versions/:v/restore') @HttpCode(200) @RequireAnyPermission('articles.update', 'articles.update_own')
  restore(@Param('id', ParseUUIDPipe) id: string, @Param('v', ParseIntPipe) v: number, @Body() dto: RestoreVersionDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.restoreVersion(id, v, dto.expectedVersion, u);
  }
  @Get(':id/history') @RequireAnyPermission('articles.read', 'articles.read_own')
  history(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.history(id, u);
  }
  @Post(':id/published-at') @HttpCode(200) @RequirePermissions('articles.publish')
  setPublishedAt(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PublishedAtDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setPublishedAt(id, dto.publishedAt, u);
  }
  @Post(':id/corrections') @RequirePermissions('articles.correct')
  correct(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CorrectionDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.addCorrection(id, dto, u);
  }
  @Delete(':id') @HttpCode(204) @RequirePermissions('articles.delete')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.remove(id, u);
  }
}
