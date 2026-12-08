import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDate, IsIn, IsOptional, IsString, IsUrl, IsUUID, Length, MaxLength } from 'class-validator';
import { WEB_AD_SLOT_KEYS, WEB_AD_SLOTS } from '@trieagle/shared';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { publicCache } from '../public-site/public-cache.js';

const blankToNull = ({ value }: { value: unknown }) => (value === '' ? null : value);

class WebAdDto {
  @IsString() @Length(2, 120) title!: string;
  @IsUUID('4') mediaId!: string;
  @IsOptional() @Transform(blankToNull) @IsUrl({ require_protocol: true, protocols: ['http', 'https'] }) @MaxLength(500) clickUrl?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsIn(WEB_AD_SLOT_KEYS, { each: true }) slots!: string[];
  @IsArray() @ArrayMinSize(1) @IsIn(['en', 'hi'], { each: true }) languages!: string[];
  @IsOptional() @Transform(blankToNull) @Type(() => Date) @IsDate() startAt?: Date | null;
  @IsOptional() @Transform(blankToNull) @Type(() => Date) @IsDate() endAt?: Date | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class WebAdUpdateDto {
  @IsOptional() @IsString() @Length(2, 120) title?: string;
  @IsOptional() @IsUUID('4') mediaId?: string;
  @IsOptional() @Transform(blankToNull) @IsUrl({ require_protocol: true, protocols: ['http', 'https'] }) @MaxLength(500) clickUrl?: string | null;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsIn(WEB_AD_SLOT_KEYS, { each: true }) slots?: string[];
  @IsOptional() @IsArray() @ArrayMinSize(1) @IsIn(['en', 'hi'], { each: true }) languages?: string[];
  @IsOptional() @Transform(blankToNull) @Type(() => Date) @IsDate() startAt?: Date | null;
  @IsOptional() @Transform(blankToNull) @Type(() => Date) @IsDate() endAt?: Date | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

/**
 * Advertisements → Website: the newsroom puts an ad (image + link) in one or more places on the
 * website, in English and/or Hindi, between optional dates — no commercial booking needed. Booked ads
 * (Ad Bookings) keep working alongside. Views and clicks are counted per day, nothing about readers.
 */
@ApiTags('advertising')
@ApiBearerAuth()
@Controller('web-ads')
export class WebAdsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  @Get('slots') @RequirePermissions('ad_bookings.read')
  slots() {
    return WEB_AD_SLOTS;
  }

  @Get() @RequirePermissions('ad_bookings.read')
  async list() {
    const rows = await this.prisma.webAd.findMany({ orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }], include: { media: true } });
    const stats = rows.length ? await this.prisma.websiteAnalyticsDaily.groupBy({ by: ['dimension', 'dimensionKey'], where: { dimension: { in: ['AD_VIEW', 'AD_CLICK'] }, dimensionKey: { in: rows.map((r) => r.id) }, languageScope: 'all' }, _sum: { pageViews: true } }) : [];
    const n = (id: string, d: string) => stats.find((s) => s.dimensionKey === id && s.dimension === d)?._sum.pageViews ?? 0;
    const now = new Date();
    return rows.map((r) => ({
      ...r,
      media: { id: r.media.id, url: this.storage.signFilePath(r.media.id, 'thumb'), widthPx: r.media.widthPx, heightPx: r.media.heightPx, scanStatus: r.media.scanStatus },
      live: r.isActive && (!r.startAt || r.startAt <= now) && (!r.endAt || r.endAt > now),
      views: n(r.id, 'AD_VIEW'),
      clicks: n(r.id, 'AD_CLICK'),
    }));
  }

  private async checkMedia(mediaId: string) {
    const m = await this.prisma.media.findFirst({ where: { id: mediaId, kind: 'IMAGE', scanStatus: { not: 'INFECTED' } } });
    if (!m) throw new BadRequestException({ message: 'Choose an image from the media library', code: 'INVALID_MEDIA' });
  }
  private checkDates(startAt?: Date | null, endAt?: Date | null) {
    if (startAt && endAt && endAt <= startAt) throw new BadRequestException({ message: 'The end must be after the start', code: 'INVALID_DATES' });
  }

  @Post() @RequirePermissions('ad_bookings.create')
  async create(@Body() dto: WebAdDto, @CurrentUser() u: AuthenticatedUser) {
    await this.checkMedia(dto.mediaId);
    this.checkDates(dto.startAt, dto.endAt);
    const ad = await this.prisma.webAd.create({ data: { title: dto.title.trim(), mediaId: dto.mediaId, clickUrl: dto.clickUrl ?? null, slots: [...new Set(dto.slots)], languages: [...new Set(dto.languages)], startAt: dto.startAt ?? null, endAt: dto.endAt ?? null, isActive: dto.isActive ?? true, createdById: u.id } });
    publicCache.bump();
    await this.audit.log({ action: 'web_ad.create', actorId: u.id, entityType: 'WebAd', entityId: ad.id, metadata: { slots: ad.slots, languages: ad.languages } });
    return ad;
  }

  @Patch(':id') @RequirePermissions('ad_bookings.update')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: WebAdUpdateDto, @CurrentUser() u: AuthenticatedUser) {
    const cur = await this.prisma.webAd.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException();
    if (dto.mediaId) await this.checkMedia(dto.mediaId);
    this.checkDates(dto.startAt === undefined ? cur.startAt : dto.startAt, dto.endAt === undefined ? cur.endAt : dto.endAt);
    const data = Object.fromEntries(Object.entries({ ...dto, ...(dto.slots ? { slots: [...new Set(dto.slots)] } : {}), ...(dto.languages ? { languages: [...new Set(dto.languages)] } : {}) }).filter(([, v]) => v !== undefined));
    const ad = await this.prisma.webAd.update({ where: { id }, data });
    publicCache.bump();
    await this.audit.log({ action: 'web_ad.update', actorId: u.id, entityType: 'WebAd', entityId: id, metadata: { changed: Object.keys(data) } });
    return ad;
  }

  @Delete(':id') @RequirePermissions('ad_bookings.update')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    const cur = await this.prisma.webAd.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException();
    await this.prisma.webAd.delete({ where: { id } });
    publicCache.bump();
    await this.audit.log({ action: 'web_ad.delete', actorId: u.id, entityType: 'WebAd', entityId: id, metadata: { title: cur.title } });
    return { ok: true };
  }
}
