import { Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, DefaultValuePipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import { IsDate, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { Language } from '@trieagle/database';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

export const NOTICE_KINDS = ['LEGAL', 'NAME_CHANGE', 'LOST_FOUND', 'TENDER', 'OTHER'] as const;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class NoticeDto {
  @IsIn(['en', 'hi']) language!: 'en' | 'hi';
  @IsIn(NOTICE_KINDS) kind!: string;
  @Transform(trim) @IsString() @Length(3, 200) title!: string;
  @Transform(trim) @IsString() @Length(10, 20000) body!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) placedBy?: string | null;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) reference?: string | null;
  @IsOptional() @Type(() => Date) @IsDate() expiresAt?: Date | null;
}
class NoticeUpdateDto {
  @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @IsOptional() @IsIn(NOTICE_KINDS) kind?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(3, 200) title?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(10, 20000) body?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) placedBy?: string | null;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) reference?: string | null;
  @IsOptional() @Type(() => Date) @IsDate() expiresAt?: Date | null;
  @IsOptional() @IsIn(['DRAFT', 'PUBLISHED']) status?: 'DRAFT' | 'PUBLISHED';
}

/** Public notices: entered by the advertising desk, shown exactly as given on /{lang}/notices. */
@Injectable()
export class NoticesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list() {
    return this.prisma.publicNotice.findMany({ orderBy: [{ status: 'asc' }, { publishedAt: 'desc' }, { createdAt: 'desc' }], take: 500 });
  }
  async create(dto: NoticeDto, u: AuthenticatedUser) {
    const n = await this.prisma.publicNotice.create({ data: { ...dto, placedBy: dto.placedBy ?? null, reference: dto.reference ?? null, expiresAt: dto.expiresAt ?? null, createdById: u.id } });
    await this.audit.log({ action: 'notice.create', actorId: u.id, entityType: 'PublicNotice', entityId: n.id, metadata: { kind: n.kind, language: n.language } });
    return n;
  }
  async update(id: string, dto: NoticeUpdateDto, u: AuthenticatedUser) {
    const cur = await this.prisma.publicNotice.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException();
    const publishing = dto.status === 'PUBLISHED' && cur.status !== 'PUBLISHED';
    const n = await this.prisma.publicNotice.update({ where: { id }, data: { ...dto, ...(publishing ? { publishedAt: new Date() } : {}) } });
    await this.audit.log({ action: publishing ? 'notice.publish' : dto.status === 'DRAFT' && cur.status === 'PUBLISHED' ? 'notice.unpublish' : 'notice.update', actorId: u.id, entityType: 'PublicNotice', entityId: id });
    return n;
  }
  async remove(id: string, u: AuthenticatedUser) {
    await this.prisma.publicNotice.delete({ where: { id } }).catch(() => {
      throw new NotFoundException();
    });
    await this.audit.log({ action: 'notice.delete', actorId: u.id, entityType: 'PublicNotice', entityId: id });
  }

  private live(language: Language, kind?: string) {
    const now = new Date();
    return { language, status: 'PUBLISHED', publishedAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], ...(kind && (NOTICE_KINDS as readonly string[]).includes(kind) ? { kind } : {}) };
  }
  async publicList(language: Language, kind: string | undefined, page: number) {
    const where = this.live(language, kind);
    const pageSize = 20;
    const [items, total] = await Promise.all([
      this.prisma.publicNotice.findMany({ where, orderBy: { publishedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, select: { id: true, kind: true, title: true, body: true, placedBy: true, reference: true, publishedAt: true } }),
      this.prisma.publicNotice.count({ where }),
    ]);
    return { items, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }
  async publicOne(language: Language, id: string) {
    const n = await this.prisma.publicNotice.findFirst({ where: { ...this.live(language), id }, select: { id: true, kind: true, title: true, body: true, placedBy: true, reference: true, publishedAt: true, expiresAt: true } });
    if (!n) throw new NotFoundException();
    return n;
  }
}

@ApiTags('notices')
@Controller()
export class NoticesController {
  constructor(private readonly svc: NoticesService) {}

  @ApiBearerAuth() @Get('notices') @RequirePermissions('ad_bookings.read')
  list() {
    return this.svc.list();
  }
  @ApiBearerAuth() @Post('notices') @RequirePermissions('ad_bookings.create')
  create(@Body() dto: NoticeDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.create(dto, u);
  }
  @ApiBearerAuth() @Patch('notices/:id') @RequirePermissions('ad_bookings.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: NoticeUpdateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.update(id, dto, u);
  }
  @ApiBearerAuth() @Delete('notices/:id') @HttpCode(204) @RequirePermissions('ad_bookings.update')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.remove(id, u);
  }

  @Public() @SkipThrottle() @Get('public/notices/:lang')
  publicList(@Param('lang') lang: string, @Query('kind') kind: string | undefined, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
    if (lang !== 'en' && lang !== 'hi') throw new NotFoundException();
    return this.svc.publicList(lang, kind, Math.max(1, Math.min(page, 500)));
  }
  @Public() @SkipThrottle() @Get('public/notices/:lang/:id')
  publicOne(@Param('lang') lang: string, @Param('id', ParseUUIDPipe) id: string) {
    if (lang !== 'en' && lang !== 'hi') throw new NotFoundException();
    return this.svc.publicOne(lang, id);
  }
}

@Module({ controllers: [NoticesController], providers: [NoticesService] })
export class NoticesModule {}
