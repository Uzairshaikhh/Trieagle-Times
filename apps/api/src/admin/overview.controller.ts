import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';

const DAY = 86_400_000;

/**
 * Dashboard overview computed from live data. Commercial and audit figures are only
 * included for users holding the corresponding permissions.
 */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin/overview')
export class OverviewController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('dashboard.read')
  async overview(@CurrentUser() user: AuthenticatedUser) {
    const now = new Date();
    const since30 = new Date(now.getTime() - 30 * DAY);
    const in7 = new Date(now.getTime() + 7 * DAY);
    const can = (p: Parameters<typeof user.permissions.has>[0]) => user.permissions.has(p);

    const [articlesByStatus, publishedIssues, upcomingDeadlines, editions, activeReporters, analytics] = await Promise.all([
      this.prisma.article.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.newspaper.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.newspaper.findMany({
        where: { deadlineAt: { gte: now, lte: in7 }, status: { notIn: ['PUBLISHED', 'ARCHIVED'] } },
        select: { id: true, issueDate: true, issueNumber: true, status: true, deadlineAt: true, language: true, edition: { select: { name: true } } },
        orderBy: { deadlineAt: 'asc' },
        take: 10,
      }),
      this.prisma.edition.count({ where: { isActive: true } }),
      this.prisma.reporter.count({ where: { isActive: true } }),
      this.prisma.websiteAnalyticsDaily.groupBy({
        by: ['dimension'],
        where: { date: { gte: since30 }, dimension: { in: ['PAGE', 'EPAPER'] }, languageScope: 'all' },
        _sum: { pageViews: true, visitors: true, downloads: true },
      }),
    ]);

    const status = Object.fromEntries(articlesByStatus.map((r) => [r.status, r._count._all]));

    // Daily publishing series (IST calendar days), last 30 days, by language.
    const IST = 330 * 60_000;
    const dayKey = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
    const published = await this.prisma.article.findMany({
      where: { firstPublishedAt: { gte: new Date(now.getTime() - 30 * DAY) } },
      select: { firstPublishedAt: true, language: true },
    });
    const days = Array.from({ length: 30 }, (_, i) => dayKey(new Date(now.getTime() - (29 - i) * DAY)));
    const series = days.map((date) => ({ date, en: 0, hi: 0 }));
    const idx = new Map(days.map((d, i) => [d, i]));
    for (const p of published) {
      const i = idx.get(dayKey(p.firstPublishedAt!));
      if (i !== undefined) series[i]![p.language]++;
    }
    // Newsroom activity (real counts only).
    const [scheduledStories, breakingLive, reporterSubmissions, videoKinds, videoProcessing, videosForReview, libraryFiles, uploads30d, issuesByStatus] = await Promise.all([
      this.prisma.article.count({ where: { status: 'SCHEDULED' } }),
      this.prisma.article.count({ where: { status: 'PUBLISHED', isBreaking: true, publishedAt: { gte: new Date(now.getTime() - DAY) } } }),
      this.prisma.article.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] }, updatedAt: { gte: new Date(now.getTime() - 7 * DAY) } } }),
      this.prisma.video.groupBy({ by: ['kind'], where: { status: { not: 'ARCHIVED' } }, _count: { _all: true } }),
      this.prisma.video.groupBy({ by: ['processing'], _count: { _all: true } }),
      this.prisma.video.count({ where: { status: 'PENDING_REVIEW' } }),
      this.prisma.media.count({ where: { scope: 'LIBRARY' } }),
      this.prisma.media.count({ where: { scope: 'LIBRARY', createdAt: { gte: since30 } } }),
      this.prisma.newspaper.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const vk = Object.fromEntries(videoKinds.map((v) => [v.kind, v._count._all]));
    const vp = Object.fromEntries(videoProcessing.map((v) => [v.processing, v._count._all]));
    const ns = Object.fromEntries(issuesByStatus.map((v) => [v.status, v._count._all]));
    const result: Record<string, unknown> = {
      generatedAt: now.toISOString(),
      editorial: {
        published: status['PUBLISHED'] ?? 0,
        drafts: status['DRAFT'] ?? 0,
        awaitingApproval: (status['SUBMITTED'] ?? 0) + (status['UNDER_REVIEW'] ?? 0),
        byStatus: status,
        scheduled: scheduledStories,
        breakingLast24h: breakingLive,
        reporterSubmissions7d: reporterSubmissions,
        publishedPerDay: series,
      },
      newspapers: { publishedIssues, upcomingDeadlines, activeEditions: editions, awaitingApproval: ns['PENDING_APPROVAL'] ?? 0, inDesign: (ns['IN_DESIGN'] ?? 0) + (ns['DRAFT'] ?? 0) },
      media: { videos: vk['STANDARD'] ?? 0, shorts: vk['SHORT'] ?? 0, processing: (vp['QUEUED'] ?? 0) + (vp['PROCESSING'] ?? 0) + (vp['UPLOADING'] ?? 0), failed: vp['FAILED'] ?? 0, videosForReview, libraryFiles, uploads30d },
      people: { activeReporters },
      audience30d: {
        website: analytics.find((a) => a.dimension === 'PAGE')?._sum ?? { pageViews: 0, visitors: 0, downloads: 0 },
        epaper: analytics.find((a) => a.dimension === 'EPAPER')?._sum ?? { pageViews: 0, visitors: 0, downloads: 0 },
      },
    };

    if (can('ad_bookings.read') || can('ad_invoices.read')) {
      const [activeAdvertisers, bookings30d, outstanding, revenue30d] = await Promise.all([
        this.prisma.advertiser.count({ where: { status: 'ACTIVE' } }),
        this.prisma.adBooking.count({ where: { createdAt: { gte: since30 }, status: { not: 'CANCELLED' } } }),
        this.prisma.adInvoice.aggregate({
          where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } },
          _count: { _all: true },
          _sum: { grandTotal: true, amountPaid: true },
        }),
        this.prisma.adPayment.aggregate({ where: { paidAt: { gte: since30 } }, _sum: { amount: true } }),
      ]);
      const due = Number(outstanding._sum.grandTotal ?? 0) - Number(outstanding._sum.amountPaid ?? 0);
      result['commercial'] = {
        newEnquiries: await this.prisma.adEnquiry.count({ where: { status: 'NEW' } }),
        activeAdvertisers,
        bookings30d,
        outstandingInvoices: outstanding._count._all,
        outstandingAmount: due.toFixed(2),
        revenueReceived30d: Number(revenue30d._sum.amount ?? 0).toFixed(2),
        currency: 'INR',
      };
    }

    if (can('audit.read')) {
      result['recentActivity'] = await this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 12,
        select: { id: true, action: true, entityType: true, createdAt: true, actor: { select: { displayName: true } } },
      });
    }
    return result;
  }
}
