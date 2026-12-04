import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { gstinStateCode, isValidGstin, isValidPan, toPaise } from '@trieagle/shared';
import type { Prisma } from '@trieagle/database';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { paginate } from '../common/dto/pagination.dto.js';
import type { AdvertiserDto, AdvertiserQueryDto, RateCardDto, SupplierSettingsDto, UpdateAdvertiserDto, UpdateRateCardDto } from './dto/advertising.dto.js';

export interface SupplierSettings {
  legalName: string;
  gstin: string;
  pan: string | null;
  address: string;
  sacCode: string;
  defaultGstRatePercent: number;
  paymentTermsDays: number;
  bankDetails: string | null;
  invoiceFooter: string | null;
}

/** Decimal → integer paise (exact). */
export const paiseOf = (d: Prisma.Decimal | string | number | null | undefined) => (d == null ? 0 : toPaise(typeof d === 'object' ? d.toFixed(2) : String(Number(d).toFixed(2))));

@Injectable()
export class AdvertisersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ── Tax identity validation ─────────────────────────────────
  private normaliseTaxIds<T extends { gstin?: string | null; pan?: string | null; stateCode?: string | null }>(dto: T): T {
    if (dto.gstin) {
      if (!isValidGstin(dto.gstin)) throw new BadRequestException({ message: 'GSTIN is not valid (format or check digit)', code: 'INVALID_GSTIN' });
      const fromGstin = gstinStateCode(dto.gstin);
      if (dto.stateCode && dto.stateCode !== fromGstin) throw new BadRequestException({ message: `State code ${dto.stateCode} does not match the GSTIN (${fromGstin})`, code: 'STATE_MISMATCH' });
      dto.stateCode = fromGstin;
      const panInGstin = dto.gstin.slice(2, 12);
      if (dto.pan && dto.pan !== panInGstin) throw new BadRequestException({ message: 'PAN does not match the PAN inside the GSTIN', code: 'PAN_MISMATCH' });
      dto.pan = dto.pan ?? panInGstin;
    }
    if (dto.pan && !isValidPan(dto.pan)) throw new BadRequestException({ message: 'PAN is not valid', code: 'INVALID_PAN' });
    return dto;
  }

  // ── Advertisers ─────────────────────────────────────────────
  async list(q: AdvertiserQueryDto) {
    const where: Prisma.AdvertiserWhereInput = {
      status: q.status,
      ...(q.q ? { OR: [{ companyName: { contains: q.q, mode: 'insensitive' } }, { contactPerson: { contains: q.q, mode: 'insensitive' } }, { gstin: { contains: q.q.toUpperCase() } }, { email: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.advertiser.findMany({ where, orderBy: { companyName: 'asc' }, include: { _count: { select: { bookings: true, invoices: true } } }, ...paginate(q) }),
      this.prisma.advertiser.count({ where }),
    ]);
    const outstanding = await this.prisma.adInvoice.groupBy({
      by: ['advertiserId'],
      where: { advertiserId: { in: items.map((i) => i.id) }, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } },
      _sum: { grandTotal: true, amountPaid: true },
    });
    const due = new Map(outstanding.map((o) => [o.advertiserId, paiseOf(o._sum.grandTotal) - paiseOf(o._sum.amountPaid)]));
    return {
      items: items.map(({ _count, ...a }) => ({ ...a, bookingCount: _count.bookings, invoiceCount: _count.invoices, outstandingPaise: due.get(a.id) ?? 0 })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async get(id: string) {
    const a = await this.prisma.advertiser.findUnique({
      where: { id },
      include: {
        bookings: { orderBy: { createdAt: 'desc' }, take: 50, include: { edition: { select: { name: true } } } },
        invoices: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    if (!a) throw new NotFoundException();
    return a;
  }

  async create(dto: AdvertiserDto, actor: AuthenticatedUser) {
    const data = this.normaliseTaxIds({ ...dto });
    if (data.gstin && (await this.prisma.advertiser.findFirst({ where: { gstin: data.gstin } })))
      throw new ConflictException({ message: 'An advertiser with this GSTIN already exists', code: 'GSTIN_EXISTS' });
    const a = await this.prisma.advertiser.create({ data: data as Prisma.AdvertiserCreateInput });
    await this.audit.log({ action: 'advertiser.create', actorId: actor.id, entityType: 'Advertiser', entityId: a.id, metadata: { companyName: a.companyName } });
    return a;
  }

  async update(id: string, dto: UpdateAdvertiserDto, actor: AuthenticatedUser) {
    const before = await this.prisma.advertiser.findUnique({ where: { id } });
    if (!before) throw new NotFoundException();
    const merged = this.normaliseTaxIds({ gstin: before.gstin, pan: before.pan, stateCode: before.stateCode, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) });
    if (merged.gstin && merged.gstin !== before.gstin && (await this.prisma.advertiser.findFirst({ where: { gstin: merged.gstin, id: { not: id } } })))
      throw new ConflictException({ message: 'An advertiser with this GSTIN already exists', code: 'GSTIN_EXISTS' });
    const a = await this.prisma.advertiser.update({ where: { id }, data: merged as Prisma.AdvertiserUpdateInput });
    await this.audit.log({ action: 'advertiser.update', actorId: actor.id, entityType: 'Advertiser', entityId: id, metadata: { fields: Object.keys(dto) } });
    return a;
  }

  async remove(id: string, actor: AuthenticatedUser) {
    const a = await this.prisma.advertiser.findUnique({ where: { id }, include: { _count: { select: { bookings: true, invoices: true } } } });
    if (!a) throw new NotFoundException();
    if (a._count.bookings || a._count.invoices)
      throw new ConflictException({ message: 'Advertisers with bookings or invoices cannot be deleted. Set them inactive instead.', code: 'ADVERTISER_IN_USE' });
    await this.prisma.advertiser.delete({ where: { id } });
    await this.audit.log({ action: 'advertiser.delete', actorId: actor.id, entityType: 'Advertiser', entityId: id, metadata: { companyName: a.companyName } });
  }

  // ── Rate cards ──────────────────────────────────────────────
  rateCards(all = false) {
    return this.prisma.adRateCard.findMany({
      where: all ? {} : { isActive: true },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: { publication: { select: { name: true, language: true } }, edition: { select: { name: true } } },
    });
  }

  async createRateCard(dto: RateCardDto, actor: AuthenticatedUser) {
    if ((dto.ratePerColumnCm ? 1 : 0) + (dto.flatRate ? 1 : 0) !== 1)
      throw new BadRequestException({ message: 'Give either a rate per column-centimetre or a flat rate', code: 'RATE_REQUIRED' });
    if (dto.editionId && !(await this.prisma.edition.findFirst({ where: { id: dto.editionId, publicationId: dto.publicationId } })))
      throw new BadRequestException({ message: 'The edition does not belong to this publication', code: 'INVALID_EDITION' });
    if (dto.effectiveTo && dto.effectiveTo < dto.effectiveFrom) throw new BadRequestException({ message: 'End date is before start date', code: 'INVALID_DATES' });
    const r = await this.prisma.adRateCard.create({
      data: {
        name: dto.name,
        publicationId: dto.publicationId,
        editionId: dto.editionId ?? null,
        adType: dto.adType,
        colorMode: dto.colorMode,
        pageRole: (dto.pageRole as never) ?? null,
        ratePerColumnCm: dto.ratePerColumnCm ?? null,
        flatRate: dto.flatRate ?? null,
        gstRatePercent: dto.gstRatePercent,
        effectiveFrom: dto.effectiveFrom,
        effectiveTo: dto.effectiveTo ?? null,
      },
    });
    await this.audit.log({ action: 'ratecard.create', actorId: actor.id, entityType: 'AdRateCard', entityId: r.id, metadata: { name: r.name } });
    return r;
  }

  async updateRateCard(id: string, dto: UpdateRateCardDto, actor: AuthenticatedUser) {
    // Prices are never edited in place (bookings reference them); retire and create a new card instead.
    const r = await this.prisma.adRateCard.update({ where: { id }, data: Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) });
    await this.audit.log({ action: 'ratecard.update', actorId: actor.id, entityType: 'AdRateCard', entityId: id, metadata: { fields: Object.keys(dto) } });
    return r;
  }

  // ── Supplier (publisher's own billing identity) ────────────
  async supplier(): Promise<SupplierSettings | null> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: 'billing.supplier' } });
    return (row?.value as unknown as SupplierSettings) ?? null;
  }

  async setSupplier(dto: SupplierSettingsDto, actor: AuthenticatedUser) {
    if (!isValidGstin(dto.gstin)) throw new BadRequestException({ message: 'GSTIN is not valid (format or check digit)', code: 'INVALID_GSTIN' });
    if (dto.pan && dto.pan !== dto.gstin.slice(2, 12)) throw new BadRequestException({ message: 'PAN does not match the GSTIN', code: 'PAN_MISMATCH' });
    const value: SupplierSettings = { ...dto, pan: dto.pan ?? dto.gstin.slice(2, 12), bankDetails: dto.bankDetails ?? null, invoiceFooter: dto.invoiceFooter ?? null };
    await this.prisma.systemSetting.upsert({
      where: { key: 'billing.supplier' },
      update: { value: value as unknown as Prisma.InputJsonValue, updatedById: actor.id },
      create: { key: 'billing.supplier', value: value as unknown as Prisma.InputJsonValue, updatedById: actor.id },
    });
    await this.audit.log({ action: 'settings.billing.supplier', actorId: actor.id, entityType: 'SystemSetting', entityId: 'billing.supplier', metadata: { gstin: value.gstin } });
    return value;
  }
}
