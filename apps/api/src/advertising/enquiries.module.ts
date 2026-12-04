import { Body, Controller, Get, HttpCode, Inject, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, ConflictException } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { createHmac } from 'node:crypto';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { nextDocumentNumber } from '../commercial/sequence.js';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators/auth.decorators.js';
import { ENV, type Env } from '../config/env.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() : value);
const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() || null : value);
const INTERESTS = ['WEBSITE', 'NEWSPAPER', 'BOTH'] as const;
const STATUSES = ['NEW', 'CONTACTED', 'CONVERTED', 'CLOSED'] as const;

export class AdEnquiryDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 120) name!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(160) company?: string | null;
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() @MaxLength(254) email!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @Matches(/^[+0-9 ()-]{7,20}$/, { message: 'Enter a valid phone number' }) phone?: string | null;
  @ApiProperty({ enum: INTERESTS }) @IsIn(INTERESTS as unknown as string[]) interest!: (typeof INTERESTS)[number];
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(200) editions?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(100) budget?: string | null;
  @ApiProperty() @Transform(trim) @IsString() @Length(10, 3000) message!: string;
  @ApiPropertyOptional({ enum: ['en', 'hi'] }) @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @ApiProperty() @IsIn([true, 'true']) consent!: true | 'true';
  /** Honeypot: humans never fill it. */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) website?: string;
}
class UpdateEnquiryDto {
  @ApiPropertyOptional({ enum: STATUSES }) @IsOptional() @IsIn(STATUSES as unknown as string[]) status?: (typeof STATUSES)[number];
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(4000) notes?: string | null;
}

@Injectable()
export class AdEnquiriesService {
  private readonly key: Buffer;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) env: Env,
  ) {
    this.key = createHmac('sha256', Buffer.from(env.FIELD_ENCRYPTION_KEY, 'base64')).update('tt-enquiry-v1').digest();
  }

  async submit(dto: AdEnquiryDto, req: Request) {
    if (dto.website) return { ok: true, reference: null }; // bots get the same answer; nothing is stored
    const e = await this.prisma.$transaction(async (tx) =>
      tx.adEnquiry.create({
        data: {
          reference: await nextDocumentNumber(tx, 'enquiry'),
          name: dto.name,
          company: dto.company ?? null,
          email: dto.email,
          phone: dto.phone ?? null,
          interest: dto.interest,
          editions: dto.editions ?? null,
          budget: dto.budget ?? null,
          message: dto.message,
          language: dto.language ?? 'en',
          ipHash: createHmac('sha256', this.key).update(req.ip ?? '').digest('base64url').slice(0, 32),
        },
      }),
    );
    const what = { WEBSITE: 'website', NEWSPAPER: 'newspaper', BOTH: 'website and newspaper' }[dto.interest];
    await this.notifications.toPermission('advertisers.read', { type: 'ad.enquiry', title: `New ad enquiry (${what}): ${dto.company ?? dto.name}`, body: dto.message.slice(0, 160), link: '/ad-enquiries' });
    return { ok: true, reference: e.reference };
  }

  async list(status?: string) {
    const where = status && (STATUSES as readonly string[]).includes(status) ? { status: status as (typeof STATUSES)[number] } : {};
    const [items, counts] = await Promise.all([
      this.prisma.adEnquiry.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200, include: { advertiser: { select: { id: true, companyName: true } } } }),
      this.prisma.adEnquiry.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return { items: items.map(({ ipHash: _h, ...r }) => r), counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) };
  }

  async update(id: string, dto: UpdateEnquiryDto, u: AuthenticatedUser) {
    const cur = await this.prisma.adEnquiry.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException();
    const e = await this.prisma.adEnquiry.update({
      where: { id },
      data: { ...(dto.status ? { status: dto.status, handledById: u.id, handledAt: new Date() } : {}), ...(dto.notes !== undefined ? { notes: dto.notes } : {}) },
    });
    await this.audit.log({ action: 'ad_enquiry.update', actorId: u.id, entityType: 'AdEnquiry', entityId: id, metadata: { from: cur.status, to: e.status } });
    return e;
  }

  /** Turn an enquiry into an advertiser record (the ad team then books through Ad Bookings). */
  async convert(id: string, u: AuthenticatedUser) {
    const cur = await this.prisma.adEnquiry.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException();
    if (cur.advertiserId) throw new ConflictException({ message: 'This enquiry already has an advertiser', code: 'ALREADY_CONVERTED' });
    const a = await this.prisma.advertiser.create({ data: { companyName: cur.company ?? cur.name, contactPerson: cur.name, email: cur.email, phone: cur.phone } });
    const e = await this.prisma.adEnquiry.update({ where: { id }, data: { advertiserId: a.id, status: 'CONVERTED', handledById: u.id, handledAt: new Date() }, include: { advertiser: { select: { id: true, companyName: true } } } });
    await this.audit.log({ action: 'ad_enquiry.convert', actorId: u.id, entityType: 'AdEnquiry', entityId: id, metadata: { advertiserId: a.id } });
    return e;
  }
}

@ApiTags('advertising')
@ApiBearerAuth()
@Controller()
export class AdEnquiriesController {
  constructor(private readonly svc: AdEnquiriesService) {}

  /** Website "Advertise with us" form. */
  @Public() @SkipThrottle({ default: false }) @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post('public/ad-enquiries') @HttpCode(201)
  submit(@Body() dto: AdEnquiryDto, @Req() req: Request) {
    return this.svc.submit(dto, req);
  }

  @Get('ad-enquiries') @RequirePermissions('advertisers.read')
  list(@Query('status') status?: string) {
    return this.svc.list(status);
  }

  @Patch('ad-enquiries/:id') @RequirePermissions('advertisers.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEnquiryDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.update(id, dto, u);
  }

  @Post('ad-enquiries/:id/convert') @HttpCode(200) @RequirePermissions('advertisers.create')
  convert(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.convert(id, u);
  }
}

@Module({ controllers: [AdEnquiriesController], providers: [AdEnquiriesService] })
export class AdEnquiriesModule {}
