import { BadRequestException, Injectable } from '@nestjs/common';
import { fromPaise } from '@trieagle/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { paiseOf } from './advertisers.service.js';

export type Basis = 'booked' | 'invoiced' | 'received';
export type GroupBy = 'advertiser' | 'edition' | 'publication' | 'month';
const DAY = 86_400_000;
const month = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 7);

interface Row {
  key: string;
  label: string;
  count: number;
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
}

/**
 * Advertising revenue on three bases:
 *  • booked   — confirmed/placed/published bookings by publication date (pipeline)
 *  • invoiced — issued/paid invoices by issue date (excludes drafts and void)
 *  • received — payments by payment date (cash)
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async revenue(from: Date, to: Date, basis: Basis, groupBy: GroupBy) {
    if (to < from) throw new BadRequestException({ message: '“To” is before “from”', code: 'INVALID_RANGE' });
    if (to.getTime() - from.getTime() > 731 * DAY) throw new BadRequestException({ message: 'Reports are limited to two years', code: 'RANGE_TOO_LONG' });
    const rows = new Map<string, Row>();
    const add = (key: string, label: string, taxable: number, tax: number, total: number) => {
      const r = rows.get(key) ?? { key, label, count: 0, taxablePaise: 0, taxPaise: 0, totalPaise: 0 };
      r.count++;
      r.taxablePaise += taxable;
      r.taxPaise += tax;
      r.totalPaise += total;
      rows.set(key, r);
    };

    if (basis === 'booked') {
      const bs = await this.prisma.adBooking.findMany({
        where: { status: { in: ['CONFIRMED', 'PLACED', 'PUBLISHED'] }, OR: [{ publishDate: { gte: from, lte: to } }, { publishDate: null, webStartAt: { gte: from, lte: to } }] },
        include: { advertiser: { select: { companyName: true } }, edition: { select: { name: true } }, publication: { select: { name: true } } },
      });
      for (const b of bs) {
        const when = b.publishDate ?? b.webStartAt!;
        const [key, label] =
          groupBy === 'advertiser' ? [b.advertiserId, b.advertiser.companyName]
          : groupBy === 'edition' ? [b.editionId ?? 'web', b.edition?.name ?? 'Website']
          : groupBy === 'publication' ? [b.publicationId ?? 'web', b.publication?.name ?? 'Website']
          : [month(when), month(when)];
        add(key, label, paiseOf(b.taxableAmount), paiseOf(b.taxAmount), paiseOf(b.totalAmount));
      }
    } else if (basis === 'invoiced') {
      const inv = await this.prisma.adInvoice.findMany({
        where: { status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] }, issueDate: { gte: from, lte: to } },
        include: { advertiser: { select: { companyName: true } }, lines: { include: { booking: { include: { edition: true, publication: true } } } } },
      });
      for (const i of inv) {
        if (groupBy === 'advertiser' || groupBy === 'month') {
          const [key, label] = groupBy === 'advertiser' ? [i.advertiserId, i.advertiser.companyName] : [month(i.issueDate), month(i.issueDate)];
          add(key, label, paiseOf(i.taxableTotal), paiseOf(i.cgstAmount) + paiseOf(i.sgstAmount) + paiseOf(i.igstAmount), paiseOf(i.grandTotal));
        } else {
          for (const l of i.lines) {
            const b = l.booking;
            const [key, label] = groupBy === 'edition' ? [b?.editionId ?? 'web', b?.edition?.name ?? 'Website'] : [b?.publicationId ?? 'web', b?.publication?.name ?? 'Website'];
            const tax = paiseOf(l.cgstAmount) + paiseOf(l.sgstAmount) + paiseOf(l.igstAmount);
            add(key, label, paiseOf(l.taxableAmount), tax, paiseOf(l.taxableAmount) + tax);
          }
        }
      }
    } else {
      if (groupBy === 'edition' || groupBy === 'publication') throw new BadRequestException({ message: 'Received payments can be grouped by advertiser or month', code: 'INVALID_GROUPING' });
      const ps = await this.prisma.adPayment.findMany({ where: { paidAt: { gte: from, lte: new Date(to.getTime() + DAY - 1) } }, include: { invoice: { include: { advertiser: { select: { companyName: true } } } } } });
      for (const p of ps) {
        const [key, label] = groupBy === 'advertiser' ? [p.invoice.advertiserId, p.invoice.advertiser.companyName] : [month(p.paidAt), month(p.paidAt)];
        add(key, label, 0, 0, paiseOf(p.amount));
      }
    }
    const list = [...rows.values()].sort((a, b) => (groupBy === 'month' ? a.key.localeCompare(b.key) : b.totalPaise - a.totalPaise));
    const sum = (k: keyof Pick<Row, 'taxablePaise' | 'taxPaise' | 'totalPaise'>) => list.reduce((s, r) => s + r[k], 0);
    const money = (r: Row) => ({ key: r.key, label: r.label, count: r.count, taxable: fromPaise(r.taxablePaise), tax: fromPaise(r.taxPaise), total: fromPaise(r.totalPaise) });
    return { basis, groupBy, from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), rows: list.map(money), totals: { taxable: fromPaise(sum('taxablePaise')), tax: fromPaise(sum('taxPaise')), total: fromPaise(sum('totalPaise')) } };
  }

  /** Receivables ageing by days past due. */
  async outstanding() {
    const inv = await this.prisma.adInvoice.findMany({ where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }, include: { advertiser: { select: { companyName: true } } } });
    const buckets = ['current', '1-30', '31-60', '61-90', '90+'] as const;
    const byAdv = new Map<string, { advertiserId: string; advertiser: string; invoices: number } & Record<(typeof buckets)[number], number>>();
    const totals = Object.fromEntries(buckets.map((b) => [b, 0])) as Record<(typeof buckets)[number], number>;
    for (const i of inv) {
      const due = paiseOf(i.grandTotal) - paiseOf(i.amountPaid);
      const days = i.dueDate ? Math.floor((Date.now() - i.dueDate.getTime()) / DAY) : 0;
      const b = days <= 0 ? 'current' : days <= 30 ? '1-30' : days <= 60 ? '31-60' : days <= 90 ? '61-90' : '90+';
      const r = byAdv.get(i.advertiserId) ?? { advertiserId: i.advertiserId, advertiser: i.advertiser.companyName, invoices: 0, current: 0, '1-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
      r.invoices++;
      r[b] += due;
      totals[b] += due;
      byAdv.set(i.advertiserId, r);
    }
    const fmt = <T extends Record<string, unknown>>(r: T) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, (buckets as readonly string[]).includes(k) ? fromPaise(v as number) : v]));
    const rows = [...byAdv.values()].sort((a, b) => buckets.reduce((s, k) => s + b[k], 0) - buckets.reduce((s, k) => s + a[k], 0));
    return { asOf: new Date().toISOString(), rows: rows.map((r) => ({ ...fmt(r), total: fromPaise(buckets.reduce((s, k) => s + r[k], 0)) })), totals: { ...fmt(totals), total: fromPaise(buckets.reduce((s, k) => s + totals[k], 0)) } };
  }

  /** RFC 4180 CSV with a guard against spreadsheet formula injection. */
  toCsv(header: string[], rows: (string | number)[][]) {
    const cell = (v: string | number) => {
      let s = String(v);
      if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }
}
