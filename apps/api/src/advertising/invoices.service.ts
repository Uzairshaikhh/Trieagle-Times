import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { amountInWordsINR, fromPaise, splitGst, toPaise } from '@trieagle/shared';
import type { Prisma } from '@trieagle/database';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { paginate } from '../common/dto/pagination.dto.js';
import { nextDocumentNumber } from '../commercial/sequence.js';
import { AdvertisersService, paiseOf } from './advertisers.service.js';
import type { CreateInvoiceDto, InvoiceQueryDto, PaymentDto } from './dto/advertising.dto.js';

const AD_LABEL: Record<string, string> = {
  FRONT_PAGE: 'Front-page advertisement',
  BACK_PAGE: 'Back-page advertisement',
  INSIDE_DISPLAY: 'Display advertisement',
  CLASSIFIED: 'Classified advertisement',
  BUSINESS: 'Business advertisement',
  SPONSORED_CONTENT: 'Sponsored content',
  WEBSITE_BANNER: 'Website banner',
  SPECIAL_EDITION: 'Special-edition advertisement',
};
const fmtDate = (d: Date) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(d);
const DAY = 86_400_000;

const INVOICE_INCLUDE = {
  advertiser: true,
  lines: { orderBy: { sortOrder: 'asc' } },
  payments: { orderBy: { paidAt: 'asc' } },
} satisfies Prisma.AdInvoiceInclude;

/**
 * GST invoices for advertising. Drafts carry a placeholder number; ISSUING assigns the
 * next consecutive number of the financial year inside the same transaction, freezes
 * the supplier and buyer details, and makes the invoice immutable. Corrections are made
 * by voiding (only while unpaid) and issuing a new invoice.
 */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly advertisers: AdvertisersService,
  ) {}

  private present(i: Prisma.AdInvoiceGetPayload<{ include: typeof INVOICE_INCLUDE }>) {
    const balance = paiseOf(i.grandTotal) - paiseOf(i.amountPaid);
    const overdue = ['ISSUED', 'PARTIALLY_PAID'].includes(i.status) && i.dueDate != null && i.dueDate.getTime() + DAY < Date.now();
    return { ...i, balance: fromPaise(balance), overdue, amountInWords: amountInWordsINR(paiseOf(i.grandTotal)), isDraft: i.status === 'DRAFT' };
  }

  async get(id: string) {
    const i = await this.prisma.adInvoice.findUnique({ where: { id }, include: INVOICE_INCLUDE });
    if (!i) throw new NotFoundException();
    return this.present(i);
  }

  async list(q: InvoiceQueryDto) {
    const where: Prisma.AdInvoiceWhereInput = {
      advertiserId: q.advertiserId,
      status: q.status,
      ...(q.overdue ? { status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, dueDate: { lt: new Date(Date.now() - DAY) } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.adInvoice.findMany({ where, orderBy: { createdAt: 'desc' }, include: INVOICE_INCLUDE, ...paginate(q) }),
      this.prisma.adInvoice.count({ where }),
    ]);
    return { items: items.map((i) => this.present(i)), total, page: q.page, pageSize: q.pageSize };
  }

  /** Builds invoice lines and totals from bookings for a given place of supply. */
  private buildLines(bookings: Prisma.AdBookingGetPayload<{ include: { edition: true; publication: true } }>[], sacCode: string, supplierState: string, buyerState: string) {
    let subtotal = 0, discount = 0, taxable = 0, cgst = 0, sgst = 0, igst = 0;
    const lines = bookings.map((b, sortOrder) => {
      const gross = paiseOf(b.grossAmount);
      const disc = paiseOf(b.discountAmount);
      const tx = paiseOf(b.taxableAmount);
      const rate = Number(b.gstRatePercent);
      const g = splitGst(tx, rate, supplierState, buyerState);
      subtotal += gross;
      discount += disc;
      taxable += tx;
      cgst += g.cgstPaise;
      sgst += g.sgstPaise;
      igst += g.igstPaise;
      const where =
        b.channel === 'PRINT'
          ? `${b.publication?.name ?? ''} — ${b.edition?.name ?? ''}, ${b.publishDate ? fmtDate(b.publishDate) : ''}${b.pageNumber ? `, page ${b.pageNumber}` : ''}${b.sizeLabel ? `, ${b.sizeLabel}` : ''}${b.colorMode ? `, ${b.colorMode === 'COLOUR' ? 'colour' : 'B/W'}` : ''}`
          : `Website slot “${b.webSlot}”, ${b.webStartAt ? fmtDate(b.webStartAt) : ''} – ${b.webEndAt ? fmtDate(b.webEndAt) : ''}`;
      return {
        bookingId: b.id,
        description: `${AD_LABEL[b.adType] ?? 'Advertisement'} (${b.bookingNumber}): ${where}`,
        hsnSac: sacCode,
        quantity: b.columnCm != null ? b.columnCm.toFixed(2) : '1.00',
        unitPrice: b.rate.toFixed(2),
        discountAmount: fromPaise(disc),
        taxableAmount: fromPaise(tx),
        gstRatePercent: rate,
        cgstAmount: fromPaise(g.cgstPaise),
        sgstAmount: fromPaise(g.sgstPaise),
        igstAmount: fromPaise(g.igstPaise),
        sortOrder,
      };
    });
    return { lines, totals: { subtotal, discount, taxable, cgst, sgst, igst, grand: taxable + cgst + sgst + igst } };
  }

  async create(dto: CreateInvoiceDto, actor: AuthenticatedUser) {
    const supplier = await this.advertisers.supplier();
    if (!supplier) throw new ConflictException({ message: 'Set up the publisher’s billing details (GSTIN, address, SAC code) in Settings before invoicing', code: 'SUPPLIER_NOT_CONFIGURED' });
    const advertiser = await this.prisma.advertiser.findUnique({ where: { id: dto.advertiserId } });
    if (!advertiser) throw new NotFoundException();
    if (!advertiser.stateCode)
      throw new BadRequestException({ message: 'The advertiser needs a GSTIN or a GST state code (place of supply) before it can be invoiced', code: 'PLACE_OF_SUPPLY_REQUIRED' });
    const bookings = await this.prisma.adBooking.findMany({ where: { id: { in: dto.bookingIds } }, include: { edition: true, publication: true }, orderBy: [{ publishDate: 'asc' }, { createdAt: 'asc' }] });
    if (bookings.length !== dto.bookingIds.length) throw new NotFoundException({ message: 'One or more bookings were not found' });
    const bad = bookings.filter((b) => b.advertiserId !== advertiser.id);
    if (bad.length) throw new BadRequestException({ message: 'All bookings must belong to this advertiser', code: 'WRONG_ADVERTISER' });
    const notReady = bookings.filter((b) => !['CONFIRMED', 'PLACED', 'PUBLISHED'].includes(b.status));
    if (notReady.length) throw new ConflictException({ message: `Only confirmed bookings can be invoiced (${notReady.map((b) => b.bookingNumber).join(', ')})`, code: 'BOOKING_NOT_CONFIRMED' });
    const already = await this.prisma.adInvoiceLine.findMany({ where: { bookingId: { in: dto.bookingIds }, invoice: { status: { not: 'VOID' } } }, include: { invoice: true, booking: true } });
    if (already.length) throw new ConflictException({ message: `Already invoiced: ${already.map((l) => `${l.booking?.bookingNumber} on ${l.invoice.invoiceNumber}`).join('; ')}`, code: 'ALREADY_INVOICED' });

    const supplierState = supplier.gstin.slice(0, 2);
    const { lines, totals } = this.buildLines(bookings, supplier.sacCode, supplierState, advertiser.stateCode);
    const terms = dto.paymentTermsDays ?? supplier.paymentTermsDays;
    const inv = await this.prisma.adInvoice.create({
      data: {
        invoiceNumber: `DRAFT-${randomUUID().slice(0, 8).toUpperCase()}`,
        advertiserId: advertiser.id,
        issueDate: new Date(new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)), // India's date
        dueDate: new Date(Date.now() + terms * DAY),
        supplierGstin: supplier.gstin,
        placeOfSupply: advertiser.stateCode,
        subtotal: fromPaise(totals.subtotal),
        discountTotal: fromPaise(totals.discount),
        taxableTotal: fromPaise(totals.taxable),
        cgstAmount: fromPaise(totals.cgst),
        sgstAmount: fromPaise(totals.sgst),
        igstAmount: fromPaise(totals.igst),
        grandTotal: fromPaise(totals.grand),
        notes: dto.notes ?? null,
        createdById: actor.id,
        lines: { create: lines },
      },
    });
    await this.audit.log({ action: 'invoice.draft', actorId: actor.id, entityType: 'AdInvoice', entityId: inv.id, metadata: { advertiser: advertiser.companyName, total: fromPaise(totals.grand), bookings: bookings.length } });
    return this.get(inv.id);
  }

  async issue(id: string, actor: AuthenticatedUser) {
    const supplier = await this.advertisers.supplier();
    if (!supplier) throw new ConflictException({ message: 'Billing details are not configured', code: 'SUPPLIER_NOT_CONFIGURED' });
    const now = new Date();
    const issued = await this.prisma.$transaction(async (tx) => {
      const inv = await tx.adInvoice.findUnique({ where: { id }, include: { advertiser: true } });
      if (!inv) throw new NotFoundException();
      if (inv.status !== 'DRAFT') throw new ConflictException({ message: 'Only draft invoices can be issued', code: 'NOT_DRAFT' });
      const a = inv.advertiser;
      const number = await nextDocumentNumber(tx, 'invoice', now);
      const days = inv.dueDate ? Math.max(0, Math.round((inv.dueDate.getTime() - inv.createdAt.getTime()) / DAY)) : supplier.paymentTermsDays;
      return tx.adInvoice.update({
        where: { id },
        data: {
          invoiceNumber: number,
          status: 'ISSUED',
          issueDate: new Date(new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10)),
          dueDate: new Date(now.getTime() + days * DAY),
          issuedAt: now,
          issuedById: actor.id,
          supplierSnapshot: supplier as unknown as Prisma.InputJsonValue,
          buyerSnapshot: {
            name: a.billingName ?? a.companyName,
            gstin: a.gstin,
            address: [a.addressLine1, a.addressLine2, a.city, a.state, a.postalCode].filter(Boolean).join(', '),
            stateCode: a.stateCode,
            email: a.billingEmail ?? a.email,
          },
        },
      });
    });
    await this.audit.log({ action: 'invoice.issue', actorId: actor.id, entityType: 'AdInvoice', entityId: id, metadata: { invoiceNumber: issued.invoiceNumber, total: issued.grandTotal.toFixed(2) } });
    return this.get(id);
  }

  async removeDraft(id: string, actor: AuthenticatedUser) {
    const inv = await this.prisma.adInvoice.findUnique({ where: { id } });
    if (!inv) throw new NotFoundException();
    if (inv.status !== 'DRAFT') throw new ConflictException({ message: 'Issued invoices cannot be deleted. Void them instead.', code: 'NOT_DRAFT' });
    await this.prisma.adInvoice.delete({ where: { id } });
    await this.audit.log({ action: 'invoice.draft.delete', actorId: actor.id, entityType: 'AdInvoice', entityId: id });
  }

  async recordPayment(id: string, dto: PaymentDto, actor: AuthenticatedUser) {
    const amount = toPaise(dto.amount);
    if (amount <= 0) throw new BadRequestException({ message: 'Amount must be positive', code: 'INVALID_AMOUNT' });
    if (dto.paidAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException({ message: 'Payment date cannot be in the future', code: 'FUTURE_PAYMENT' });
    const receipt = await this.prisma.$transaction(async (tx) => {
      // Lock the invoice row so concurrent payments cannot over-collect.
      await tx.$executeRaw`SELECT id FROM ad_invoices WHERE id = ${id}::uuid FOR UPDATE`;
      const inv = await tx.adInvoice.findUnique({ where: { id } });
      if (!inv) throw new NotFoundException();
      if (!['ISSUED', 'PARTIALLY_PAID'].includes(inv.status)) throw new ConflictException({ message: 'Payments can only be recorded against issued, unpaid invoices', code: 'NOT_PAYABLE' });
      const balance = paiseOf(inv.grandTotal) - paiseOf(inv.amountPaid);
      if (amount > balance) throw new BadRequestException({ message: `Amount exceeds the balance due (₹${fromPaise(balance)})`, code: 'OVERPAYMENT' });
      const receiptNumber = await nextDocumentNumber(tx, 'receipt', dto.paidAt);
      await tx.adPayment.create({ data: { invoiceId: id, receiptNumber, amount: dto.amount, method: dto.method, reference: dto.reference ?? null, paidAt: dto.paidAt, recordedById: actor.id } });
      const paid = paiseOf(inv.amountPaid) + amount;
      await tx.adInvoice.update({ where: { id }, data: { amountPaid: fromPaise(paid), status: paid >= paiseOf(inv.grandTotal) ? 'PAID' : 'PARTIALLY_PAID' } });
      return receiptNumber;
    });
    await this.audit.log({ action: 'invoice.payment', actorId: actor.id, entityType: 'AdInvoice', entityId: id, metadata: { receipt, amount: dto.amount, method: dto.method } });
    return { receiptNumber: receipt, invoice: await this.get(id) };
  }

  async void(id: string, reason: string, actor: AuthenticatedUser) {
    const inv = await this.prisma.adInvoice.findUnique({ where: { id }, include: { payments: true } });
    if (!inv) throw new NotFoundException();
    if (inv.status === 'DRAFT') throw new ConflictException({ message: 'Delete a draft instead of voiding it', code: 'IS_DRAFT' });
    if (inv.status === 'VOID') throw new ConflictException({ message: 'Already void', code: 'ALREADY_VOID' });
    if (inv.payments.length) throw new ConflictException({ message: 'Invoices with recorded payments cannot be voided; issue a credit note through accounts', code: 'HAS_PAYMENTS' });
    await this.prisma.adInvoice.update({ where: { id }, data: { status: 'VOID', voidReason: reason, voidedAt: new Date() } });
    await this.audit.log({ action: 'invoice.void', actorId: actor.id, entityType: 'AdInvoice', entityId: id, metadata: { invoiceNumber: inv.invoiceNumber, reason } });
    return this.get(id);
  }

  async receipt(paymentId: string) {
    const p = await this.prisma.adPayment.findUnique({ where: { id: paymentId }, include: { invoice: { include: { advertiser: true } } } });
    if (!p) throw new NotFoundException();
    return { ...p, amountInWords: amountInWordsINR(paiseOf(p.amount)) };
  }
}
