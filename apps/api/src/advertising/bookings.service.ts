import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BOOKING_TRANSITIONS, fromPaise, priceAd, toPaise } from '@trieagle/shared';
import type { AdBooking, Prisma } from '@trieagle/database';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { MediaService } from '../media/media.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { paginate } from '../common/dto/pagination.dto.js';
import { nextDocumentNumber } from '../commercial/sequence.js';
import { AdvertisersService, paiseOf } from './advertisers.service.js';
import type { BookingQueryDto, BookingStatusDto, CreateBookingDto, CreativeReviewDto, UpdateBookingDto } from './dto/advertising.dto.js';

const ACTIVE: Prisma.EnumAdBookingStatusFilter = { notIn: ['CANCELLED'] };
const EDITABLE = ['ENQUIRY', 'RESERVED', 'CONFIRMED'];
const DAY = 86_400_000;

const BOOKING_INCLUDE = {
  advertiser: { select: { id: true, companyName: true, stateCode: true, gstin: true } },
  publication: { select: { id: true, name: true, language: true } },
  edition: { select: { id: true, name: true } },
  rateCard: { select: { id: true, name: true } },
  creatives: { orderBy: { version: 'desc' }, include: { media: true } },
  invoiceLines: { include: { invoice: { select: { id: true, invoiceNumber: true, status: true } } } },
} satisfies Prisma.AdBookingInclude;

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly media: MediaService,
    private readonly advertisers: AdvertisersService,
  ) {}

  private present(b: Prisma.AdBookingGetPayload<{ include: typeof BOOKING_INCLUDE }>) {
    const activeInvoice = b.invoiceLines.find((l) => l.invoice.status !== 'VOID')?.invoice ?? null;
    return {
      ...b,
      creatives: b.creatives.map((c) => ({ ...c, media: this.media.view(c.media) })),
      invoice: activeInvoice,
      hasApprovedCreative: b.creatives.some((c) => c.status === 'APPROVED'),
    };
  }

  async get(id: string) {
    const b = await this.prisma.adBooking.findUnique({ where: { id }, include: BOOKING_INCLUDE });
    if (!b) throw new NotFoundException();
    return this.present(b);
  }

  async list(q: BookingQueryDto) {
    const where: Prisma.AdBookingWhereInput = {
      advertiserId: q.advertiserId,
      editionId: q.editionId,
      status: q.status as never,
      channel: q.channel,
      ...(q.from || q.to ? { publishDate: { gte: q.from ? new Date(q.from) : undefined, lte: q.to ? new Date(q.to) : undefined } } : {}),
      ...(q.uninvoiced ? { invoiceLines: { none: { invoice: { status: { not: 'VOID' } } } }, status: { in: ['CONFIRMED', 'PLACED', 'PUBLISHED'] } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.adBooking.findMany({
        where,
        orderBy: [{ publishDate: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        include: { advertiser: { select: { companyName: true } }, edition: { select: { name: true } }, publication: { select: { language: true } }, creatives: { select: { status: true } } },
        ...paginate(q),
      }),
      this.prisma.adBooking.count({ where }),
    ]);
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  /** Resolves the price inputs from a rate card or manual rates. */
  private async pricing(dto: Pick<CreateBookingDto, 'rateCardId' | 'ratePerColumnCm' | 'flatRate' | 'gstRatePercent' | 'adType' | 'colorMode'>, publicationId: string | null) {
    if (dto.rateCardId) {
      const card = await this.prisma.adRateCard.findUnique({ where: { id: dto.rateCardId } });
      if (!card?.isActive) throw new BadRequestException({ message: 'Rate card not found or inactive', code: 'INVALID_RATE_CARD' });
      if (card.adType !== dto.adType || (publicationId && card.publicationId !== publicationId) || (dto.colorMode && card.colorMode !== dto.colorMode))
        throw new BadRequestException({ message: 'The rate card does not match this booking (publication, ad type or colour)', code: 'RATE_CARD_MISMATCH' });
      return {
        ratePerColumnCmPaise: card.ratePerColumnCm ? paiseOf(card.ratePerColumnCm) : null,
        flatRatePaise: card.flatRate ? paiseOf(card.flatRate) : null,
        gstRatePercent: dto.gstRatePercent ?? Number(card.gstRatePercent),
        card,
      };
    }
    if ((dto.ratePerColumnCm ? 1 : 0) + (dto.flatRate ? 1 : 0) !== 1)
      throw new BadRequestException({ message: 'Choose a rate card, or give either a rate per column-cm or a flat rate', code: 'RATE_REQUIRED' });
    const supplier = await this.advertisers.supplier();
    const gst = dto.gstRatePercent ?? supplier?.defaultGstRatePercent;
    if (gst === undefined) throw new BadRequestException({ message: 'Set the GST rate, or configure a default in billing settings', code: 'GST_RATE_REQUIRED' });
    return { ratePerColumnCmPaise: dto.ratePerColumnCm ? toPaise(dto.ratePerColumnCm) : null, flatRatePaise: dto.flatRate ? toPaise(dto.flatRate) : null, gstRatePercent: gst, card: null };
  }

  private computeAmounts(p: Awaited<ReturnType<BookingsService['pricing']>>, size: { widthColumns?: number | null; heightCm?: number | null }, discount: { discountPercent?: number | null; discountAmount?: string | null }) {
    try {
      const r = priceAd({
        widthColumns: size.widthColumns,
        heightCm: size.heightCm,
        ratePerColumnCmPaise: p.ratePerColumnCmPaise,
        flatRatePaise: p.ratePerColumnCmPaise == null ? p.flatRatePaise : null,
        discountPercent: discount.discountPercent ?? null,
        discountPaise: discount.discountAmount ? toPaise(discount.discountAmount) : null,
        gstRatePercent: p.gstRatePercent,
      });
      return {
        rate: fromPaise(p.ratePerColumnCmPaise ?? p.flatRatePaise ?? 0),
        columnCm: r.columnCm,
        grossAmount: fromPaise(r.grossPaise),
        discountAmount: fromPaise(r.discountPaise),
        discountPercent: discount.discountPercent ?? null,
        taxableAmount: fromPaise(r.taxablePaise),
        gstRatePercent: p.gstRatePercent,
        taxAmount: fromPaise(r.taxPaise),
        totalAmount: fromPaise(r.totalPaise),
      };
    } catch (e) {
      throw new BadRequestException({ message: (e as Error).message, code: 'PRICING_ERROR' });
    }
  }

  /** Space reservation: the same page position on the same edition and date can be sold once. */
  /**
   * Runs inside the booking transaction. A transaction-scoped advisory lock on the exact
   * position (or web slot) serialises concurrent bookings, so two sales staff can never
   * both sell the same space even if they click at the same moment.
   */
  private async assertSpaceFree(db: Prisma.TransactionClient, b: { editionId: string | null; publishDate: Date | null; pageNumber: number | null; placement: string | null; channel: string; webSlot?: string | null; webStartAt?: Date | null; webEndAt?: Date | null }, excludeId?: string) {
    const lockKey = b.channel === 'PRINT' ? `ad:print:${b.editionId}:${b.publishDate?.toISOString().slice(0, 10)}:${b.pageNumber}:${b.placement}` : `ad:web:${b.webSlot}`;
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    if (b.channel === 'PRINT' && b.editionId && b.publishDate && b.placement) {
      const clash = await db.adBooking.findFirst({
        where: { id: excludeId ? { not: excludeId } : undefined, editionId: b.editionId, publishDate: b.publishDate, pageNumber: b.pageNumber, placement: b.placement, status: ACTIVE },
        include: { advertiser: { select: { companyName: true } } },
      });
      if (clash)
        throw new ConflictException({ message: `Page ${b.pageNumber ?? '?'} “${b.placement}” on ${b.publishDate.toISOString().slice(0, 10)} is already booked (${clash.bookingNumber}, ${clash.advertiser.companyName})`, code: 'SPACE_TAKEN', details: { bookingId: clash.id } });
    }
    if (b.channel === 'WEB' && b.webSlot && b.webStartAt && b.webEndAt) {
      const clash = await db.adBooking.findFirst({
        where: { id: excludeId ? { not: excludeId } : undefined, channel: 'WEB', webSlot: b.webSlot, status: ACTIVE, webStartAt: { lt: b.webEndAt }, webEndAt: { gt: b.webStartAt } },
      });
      if (clash) throw new ConflictException({ message: `Web slot “${b.webSlot}” is already booked for part of that period (${clash.bookingNumber})`, code: 'SPACE_TAKEN', details: { bookingId: clash.id } });
    }
  }

  async create(dto: CreateBookingDto, actor: AuthenticatedUser) {
    const advertiser = await this.prisma.advertiser.findUnique({ where: { id: dto.advertiserId } });
    if (!advertiser) throw new NotFoundException({ message: 'Advertiser not found' });
    if (advertiser.status !== 'ACTIVE') throw new ConflictException({ message: `This advertiser is ${advertiser.status.toLowerCase().replace('_', ' ')}`, code: 'ADVERTISER_NOT_ACTIVE' });

    let edition: { id: string; publicationId: string; isActive: boolean; publication: { language: 'en' | 'hi' } } | null = null;
    if (dto.channel === 'PRINT') {
      if (!dto.editionId || !dto.publishDates?.length) throw new BadRequestException({ message: 'Print bookings need an edition and at least one date', code: 'PRINT_FIELDS' });
      edition = await this.prisma.edition.findUnique({ where: { id: dto.editionId }, select: { id: true, publicationId: true, isActive: true, publication: { select: { language: true } } } });
      if (!edition?.isActive) throw new BadRequestException({ message: 'Choose an active edition', code: 'INVALID_EDITION' });
      const today = new Date(new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)); // India's date
      if (dto.publishDates.some((d) => new Date(d) < today)) throw new BadRequestException({ message: 'Dates cannot be in the past', code: 'PAST_DATE' });
    } else {
      if (!dto.webSlot || !dto.webStartAt || !dto.webEndAt || dto.webEndAt <= dto.webStartAt)
        throw new BadRequestException({ message: 'Web bookings need a slot and a valid start/end time', code: 'WEB_FIELDS' });
      if (dto.webEndAt.getTime() - dto.webStartAt.getTime() > 366 * DAY) throw new BadRequestException({ message: 'Web campaigns are limited to one year per booking', code: 'WEB_TOO_LONG' });
    }
    const p = await this.pricing(dto, edition?.publicationId ?? null);
    const amounts = this.computeAmounts(p, dto, dto);
    const dates = dto.channel === 'PRINT' ? [...dto.publishDates!].sort() : [null];

    const created = await this.prisma.$transaction(async (tx) => {
      const rows: AdBooking[] = [];
      for (const d of dates) {
        const publishDate = d ? new Date(d) : null;
        if (!dto.allowOverlap)
          await this.assertSpaceFree(tx, { editionId: edition?.id ?? null, publishDate, pageNumber: dto.pageNumber ?? null, placement: dto.placement ?? null, channel: dto.channel, webSlot: dto.webSlot, webStartAt: dto.webStartAt, webEndAt: dto.webEndAt });
        rows.push(
          await tx.adBooking.create({
            data: {
              bookingNumber: await nextDocumentNumber(tx, 'booking'),
              advertiserId: advertiser.id,
              channel: dto.channel,
              adType: dto.adType,
              publicationId: edition?.publicationId ?? null,
              editionId: edition?.id ?? null,
              language: edition?.publication.language ?? null,
              publishDate,
              webStartAt: dto.webStartAt ?? null,
              webEndAt: dto.webEndAt ?? null,
              webSlot: dto.webSlot ?? null,
              clickUrl: dto.channel === 'WEB' ? (dto.clickUrl ?? null) : null,
              pageNumber: dto.pageNumber ?? null,
              placement: dto.placement ?? null,
              widthColumns: dto.widthColumns ?? null,
              heightCm: dto.heightCm ?? null,
              columnCm: amounts.columnCm,
              sizeLabel: dto.widthColumns && dto.heightCm ? `${dto.widthColumns} col × ${dto.heightCm} cm` : null,
              colorMode: dto.colorMode ?? p.card?.colorMode ?? null,
              rate: amounts.rate,
              grossAmount: amounts.grossAmount,
              discountAmount: amounts.discountAmount,
              discountPercent: amounts.discountPercent,
              taxableAmount: amounts.taxableAmount,
              gstRatePercent: amounts.gstRatePercent,
              taxAmount: amounts.taxAmount,
              totalAmount: amounts.totalAmount,
              status: dto.status ?? 'ENQUIRY',
              rateCardId: p.card?.id ?? null,
              repeatOfId: rows[0]?.id ?? null,
              notes: dto.notes ?? null,
              createdById: actor.id,
            },
          }),
        );
      }
      return rows;
    });
    await this.audit.log({
      action: 'adbooking.create',
      actorId: actor.id,
      entityType: 'AdBooking',
      entityId: created[0]!.id,
      metadata: { bookings: created.map((b) => b.bookingNumber), advertiser: advertiser.companyName, totalEach: amounts.totalAmount },
    });
    return { bookings: await Promise.all(created.map((b) => this.get(b.id))) };
  }

  private async lockedByInvoice(id: string) {
    return Boolean(await this.prisma.adInvoiceLine.findFirst({ where: { bookingId: id, invoice: { status: { not: 'VOID' } } } }));
  }

  async update(id: string, dto: UpdateBookingDto, actor: AuthenticatedUser) {
    const b = await this.prisma.adBooking.findUnique({ where: { id }, include: { rateCard: true } });
    if (!b) throw new NotFoundException();
    if (!EDITABLE.includes(b.status)) throw new ConflictException({ message: `A ${b.status.toLowerCase()} booking cannot be changed`, code: 'NOT_EDITABLE' });
    if (await this.lockedByInvoice(id)) throw new ConflictException({ message: 'This booking is on an invoice. Void the invoice to change it.', code: 'INVOICED' });
    const size = { widthColumns: dto.widthColumns !== undefined ? dto.widthColumns : b.widthColumns, heightCm: dto.heightCm !== undefined ? dto.heightCm : b.heightCm ? Number(b.heightCm) : null };
    const p = b.rateCard
      ? { ratePerColumnCmPaise: b.rateCard.ratePerColumnCm ? paiseOf(b.rateCard.ratePerColumnCm) : null, flatRatePaise: b.rateCard.flatRate ? paiseOf(b.rateCard.flatRate) : null, gstRatePercent: Number(b.gstRatePercent), card: b.rateCard }
      : { ratePerColumnCmPaise: b.columnCm != null ? paiseOf(b.rate) : null, flatRatePaise: b.columnCm == null ? paiseOf(b.rate) : null, gstRatePercent: Number(b.gstRatePercent), card: null };
    const discount =
      dto.discountPercent !== undefined || dto.discountAmount !== undefined
        ? { discountPercent: dto.discountPercent ?? null, discountAmount: dto.discountAmount ?? null }
        : b.discountPercent != null
          ? { discountPercent: Number(b.discountPercent) }
          : { discountAmount: b.discountAmount.toFixed(2) };
    const amounts = this.computeAmounts(p, size, discount);
    const next = { pageNumber: dto.pageNumber !== undefined ? dto.pageNumber : b.pageNumber, placement: dto.placement !== undefined ? dto.placement : b.placement };
    const updated = await this.prisma.$transaction(async (tx) => {
      // Only a change of position needs the availability check (resizing or repricing does not).
      const moved = next.pageNumber !== b.pageNumber || next.placement !== b.placement;
      if (moved && !dto.allowOverlap) await this.assertSpaceFree(tx, { ...b, ...next }, id);
      return tx.adBooking.update({
      where: { id },
      data: {
        ...next,
        notes: dto.notes !== undefined ? dto.notes : undefined,
        widthColumns: size.widthColumns ?? null,
        heightCm: size.heightCm,
        sizeLabel: size.widthColumns && size.heightCm ? `${size.widthColumns} col × ${size.heightCm} cm` : b.sizeLabel,
        columnCm: amounts.columnCm,
        grossAmount: amounts.grossAmount,
        discountAmount: amounts.discountAmount,
        discountPercent: amounts.discountPercent,
        taxableAmount: amounts.taxableAmount,
        taxAmount: amounts.taxAmount,
        totalAmount: amounts.totalAmount,
      },
      });
    });
    await this.audit.log({ action: 'adbooking.update', actorId: actor.id, entityType: 'AdBooking', entityId: id, metadata: { fields: Object.keys(dto), total: [b.totalAmount.toFixed(2), updated.totalAmount.toFixed(2)] } });
    return this.get(id);
  }

  async setStatus(id: string, dto: BookingStatusDto, actor: AuthenticatedUser) {
    const b = await this.prisma.adBooking.findUnique({ where: { id }, include: { creatives: true } });
    if (!b) throw new NotFoundException();
    if (!BOOKING_TRANSITIONS[b.status]?.includes(dto.status))
      throw new ConflictException({ message: `Cannot move a ${b.status.toLowerCase()} booking to ${dto.status.toLowerCase()}`, code: 'INVALID_TRANSITION' });
    if (dto.status === 'CANCELLED') {
      if (!actor.permissions.has('ad_bookings.cancel')) throw new ForbiddenException({ message: 'You cannot cancel bookings', code: 'PERMISSION_DENIED' });
      if (!dto.reason) throw new BadRequestException({ message: 'Give a reason for the cancellation', code: 'REASON_REQUIRED' });
      if (await this.lockedByInvoice(id)) throw new ConflictException({ message: 'This booking is on an invoice. Void the invoice first.', code: 'INVOICED' });
    }
    if (dto.status === 'PLACED' && !b.creatives.some((c) => c.status === 'APPROVED'))
      throw new ConflictException({ message: 'An approved creative is required before the ad can be placed', code: 'CREATIVE_REQUIRED' });
    await this.prisma.adBooking.update({ where: { id }, data: { status: dto.status, cancelReason: dto.status === 'CANCELLED' ? dto.reason : undefined } });
    await this.audit.log({ action: `adbooking.status.${dto.status.toLowerCase()}`, actorId: actor.id, entityType: 'AdBooking', entityId: id, metadata: { from: b.status, to: dto.status, reason: dto.reason ?? null } });
    return this.get(id);
  }

  async uploadCreative(id: string, file: Express.Multer.File | undefined, actor: AuthenticatedUser) {
    const b = await this.prisma.adBooking.findUnique({ where: { id }, include: { creatives: true } });
    if (!b) throw new NotFoundException();
    if (['PUBLISHED', 'CANCELLED'].includes(b.status)) throw new ConflictException({ message: 'Creatives cannot be changed on this booking', code: 'NOT_EDITABLE' });
    const { media } = await this.media.upload(file, {}, actor, 'AD_CREATIVE');
    const version = Math.max(0, ...b.creatives.map((c) => c.version)) + 1;
    await this.prisma.$transaction([
      this.prisma.adCreative.updateMany({ where: { bookingId: id, status: { in: ['SUBMITTED', 'APPROVED'] } }, data: { status: 'SUPERSEDED' } }),
      this.prisma.adCreative.create({ data: { bookingId: id, mediaId: media.id, version } }),
      // A new creative needs fresh approval, so a placed ad drops back to confirmed.
      ...(b.status === 'PLACED' ? [this.prisma.adBooking.update({ where: { id }, data: { status: 'CONFIRMED' } })] : []),
    ]);
    await this.audit.log({ action: 'adbooking.creative.upload', actorId: actor.id, entityType: 'AdBooking', entityId: id, metadata: { version } });
    await this.notifications.toPermission('ad_bookings.approve_creative', { type: 'ad.creative', title: `Creative v${version} awaiting review`, body: b.bookingNumber, link: `/ad-bookings?id=${id}` }, actor.id);
    return this.get(id);
  }

  async reviewCreative(creativeId: string, dto: CreativeReviewDto, actor: AuthenticatedUser) {
    const c = await this.prisma.adCreative.findUnique({ where: { id: creativeId }, include: { booking: true } });
    if (!c) throw new NotFoundException();
    if (c.status !== 'SUBMITTED') throw new ConflictException({ message: 'Only creatives awaiting review can be approved or rejected', code: 'NOT_PENDING' });
    if (dto.decision === 'REJECT' && !dto.reason) throw new BadRequestException({ message: 'Give a reason for rejecting the creative', code: 'REASON_REQUIRED' });
    await this.prisma.adCreative.update({
      where: { id: creativeId },
      data: { status: dto.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', reviewedById: actor.id, reviewedAt: new Date(), rejectionReason: dto.reason ?? null },
    });
    await this.audit.log({ action: `adbooking.creative.${dto.decision.toLowerCase()}`, actorId: actor.id, entityType: 'AdBooking', entityId: c.bookingId, metadata: { version: c.version, reason: dto.reason ?? null } });
    if (c.booking.createdById !== actor.id)
      await this.notifications.toUsers([c.booking.createdById], {
        type: 'ad.creative.review',
        title: `Creative ${dto.decision === 'APPROVE' ? 'approved' : 'rejected'}: ${c.booking.bookingNumber}`,
        body: dto.reason ?? undefined,
        link: `/ad-bookings?id=${c.bookingId}`,
      });
    return this.get(c.bookingId);
  }

  async creativeOriginal(creativeId: string, actor: AuthenticatedUser) {
    const c = await this.prisma.adCreative.findUnique({ where: { id: creativeId } });
    if (!c) throw new NotFoundException();
    return this.media.original(c.mediaId, actor, 'AD_CREATIVE');
  }
}
