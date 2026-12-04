import { Inject, Injectable } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import type { Language, Prisma } from '@trieagle/database';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse|monitor|curl|wget|python-requests/i;
const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu)\./i;
const SOCIAL = /(^|\.)(facebook|fb|t|twitter|x|instagram|linkedin|whatsapp|wa|telegram|reddit|youtube|threads)\./i;

export interface PageView {
  path: string;
  language: string;
  articleId?: string;
  section?: string;
  edition?: string;
  referrer?: string;
}

/** Today's date in India (analytics days run on IST). */
export const istToday = () => new Date(new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10));
/**
 * Add one to a daily counter (video and Shorts views, podcast plays, ad views and clicks).
 * Counts only; nothing about the reader is stored. Never throws.
 */
export async function countDaily(prisma: PrismaService, dimension: string, dimensionKey: string, language: string | null) {
  const date = istToday();
  try {
    await prisma.$transaction(
      [...new Set([language ?? 'all', 'all'])].map((languageScope) =>
        prisma.websiteAnalyticsDaily.upsert({
          where: { date_dimension_dimensionKey_languageScope: { date, dimension, dimensionKey, languageScope } },
          create: { date, dimension, dimensionKey, languageScope, pageViews: 1 },
          update: { pageViews: { increment: 1 } },
        }),
      ),
    );
  } catch {
    /* counting must never break playback or pages */
  }
}

/** Add one e-paper PDF download to today's counts (both the issue's language and "all"). Never throws. */
export async function countEpaperDownload(prisma: PrismaService, archiveId: string, language: string) {
  const date = istToday();
  try {
    await prisma.$transaction(
      [...new Set([language, 'all'])].map((languageScope) =>
        prisma.websiteAnalyticsDaily.upsert({
          where: { date_dimension_dimensionKey_languageScope: { date, dimension: 'EPAPER', dimensionKey: archiveId, languageScope } },
          create: { date, dimension: 'EPAPER', dimensionKey: archiveId, languageScope, downloads: 1 },
          update: { downloads: { increment: 1 } },
        }),
      ),
    );
  } catch {
    /* counting must never break a download */
  }
}

/**
 * Privacy-preserving, cookie-less website analytics. Nothing personal is stored:
 * unique visitors are counted with a keyed hash of (IP, user agent) that rotates daily
 * and is deleted after two days; everything else is aggregated counts per day.
 */
@Injectable()
export class AnalyticsService {
  private readonly key: Buffer;
  /** Readers seen recently (anonymous daily hash → last seen), for "reading now". Memory only. */
  private readonly seen = new Map<string, number>();
  /** Distinct readers seen in the last five minutes. Counts reset when the API restarts. */
  activeNow() {
    const cutoff = Date.now() - 5 * 60_000;
    for (const [k, t] of this.seen) if (t < cutoff) this.seen.delete(k);
    return this.seen.size;
  }
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) env: Env,
  ) {
    this.key = createHmac('sha256', Buffer.from(env.FIELD_ENCRYPTION_KEY, 'base64')).update('tt-analytics-v1').digest();
  }

  /** Keyed, non-reversible hash of an IP for consent records (never the raw IP). */
  hashIp(ip: string | null, purpose: string): string | null {
    return ip ? createHmac('sha256', this.key).update(`${purpose}|${ip}`).digest('hex') : null;
  }

  static device(ua: string): 'mobile' | 'tablet' | 'desktop' {
    if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return 'tablet';
    if (/Mobi|iPhone|Android|IEMobile|Opera Mini/i.test(ua)) return 'mobile';
    return 'desktop';
  }

  static source(referrer: string | undefined, siteHost: string | undefined): string {
    if (!referrer) return 'direct';
    let host: string;
    try {
      host = new URL(referrer).hostname;
    } catch {
      return 'direct';
    }
    if (siteHost && host === siteHost) return 'internal';
    if (SEARCH.test(host)) return 'search';
    if (SOCIAL.test(host)) return 'social';
    return 'referral';
  }

  async record(pv: PageView, ip: string | null, ua: string, siteHost?: string): Promise<boolean> {
    if (!ua || BOT.test(ua) || !/^\/[a-z]{2,3}(\/|$)/.test(pv.path)) return false;
    if (!pv.path.startsWith(`/${pv.language}`)) return false; // the page's language must match its address
    if (/^\/(en|hi)\/preview\//.test(pv.path)) return false; // newsroom previews are not readers
    const today = new Date(new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10));
    const salt = createHmac('sha256', this.key).update(today.toISOString().slice(0, 10)).digest();
    const hash = createHmac('sha256', salt).update(`${ip ?? ''}|${ua}`).digest('hex').slice(0, 32);
    this.seen.set(hash, Date.now());
    // Genuine views: the same reader opening the same page again on the same day (reloads,
    // back/forward) is counted once. Stored as a daily-rotating keyed hash, purged after two days.
    const pageKey = `v${createHmac('sha256', salt).update(`${ip ?? ''}|${ua}|${pv.path.split('?')[0]}`).digest('hex').slice(0, 32)}`;
    const firstView = await this.prisma.$executeRaw`INSERT INTO visitor_days (date, hash) VALUES (${today}::date, ${pageKey}) ON CONFLICT DO NOTHING`;
    if (firstView !== 1) return false;
    const inserted = await this.prisma.$executeRaw`INSERT INTO visitor_days (date, hash) VALUES (${today}::date, ${hash}) ON CONFLICT DO NOTHING`;
    const isNewVisitor = inserted === 1;
    const source = AnalyticsService.source(pv.referrer, siteHost);
    const dims: [string, string][] = [
      ['PAGE', 'all'],
      ['DEVICE', AnalyticsService.device(ua)],
      ['SOURCE', source],
      ...(pv.articleId ? ([['ARTICLE', pv.articleId]] as [string, string][]) : []),
      ...(pv.section ? ([['CATEGORY', pv.section.slice(0, 60)]] as [string, string][]) : []),
      ...(pv.edition ? ([['EDITION', pv.edition.slice(0, 60)]] as [string, string][]) : []),
      // E-paper reads, per issue (the reader page /en/epaper/<archive id>).
      ...((): [string, string][] => { const e = /^\/(?:en|hi)\/epaper\/([0-9a-f-]{36})/.exec(pv.path); return e ? [['EPAPER', e[1]!]] : []; })(),
    ];
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    for (const [dimension, dimensionKey] of dims)
      for (const languageScope of [pv.language, 'all']) {
        const visitors = isNewVisitor && dimension === 'PAGE' ? 1 : 0;
        ops.push(
          this.prisma.websiteAnalyticsDaily.upsert({
            where: { date_dimension_dimensionKey_languageScope: { date: today, dimension, dimensionKey, languageScope } },
            create: { date: today, dimension, dimensionKey, languageScope, pageViews: 1, visitors },
            update: { pageViews: { increment: 1 }, visitors: { increment: visitors } },
          }),
        );
      }
    await this.prisma.$transaction(ops);
    return true;
  }

  /** Dashboard data for a date range. */
  async overview(from: Date, to: Date, language: string) {
    const where = { date: { gte: from, lte: to }, languageScope: language };
    const daily = await this.prisma.websiteAnalyticsDaily.findMany({ where: { ...where, dimension: 'PAGE', dimensionKey: 'all' }, orderBy: { date: 'asc' } });
    const group = (dimension: string, take = 10) =>
      this.prisma.websiteAnalyticsDaily.groupBy({ by: ['dimensionKey'], where: { ...where, dimension }, _sum: { pageViews: true }, orderBy: { _sum: { pageViews: 'desc' } }, take });
    const [articles, categories, sources, devices, editions, languages] = await Promise.all([
      group('ARTICLE', 15),
      group('CATEGORY'),
      group('SOURCE'),
      group('DEVICE'),
      group('EDITION'),
      this.prisma.websiteAnalyticsDaily.groupBy({ by: ['languageScope'], where: { date: { gte: from, lte: to }, dimension: 'PAGE', dimensionKey: 'all', languageScope: { in: ['en', 'hi'] } }, _sum: { pageViews: true, visitors: true } }),
    ]);
    const heads = await this.prisma.article.findMany({ where: { id: { in: articles.map((a) => a.dimensionKey) } }, select: { id: true, headline: true, language: true, slug: true, category: { select: { slug: true } } } });
    const epaper = await this.prisma.websiteAnalyticsDaily.aggregate({ where: { date: { gte: from, lte: to }, dimension: 'EPAPER', languageScope: 'all' }, _sum: { pageViews: true, downloads: true } });
    const media = await this.mediaStats(from, to, language);
    return {
      media,
      totals: { pageViews: daily.reduce((s, d) => s + d.pageViews, 0), visitors: daily.reduce((s, d) => s + d.visitors, 0) },
      daily: daily.map((d) => ({ date: d.date.toISOString().slice(0, 10), pageViews: d.pageViews, visitors: d.visitors })),
      topArticles: articles.map((a) => ({ id: a.dimensionKey, views: a._sum.pageViews ?? 0, article: heads.find((h) => h.id === a.dimensionKey) ?? null })),
      categories: categories.map((c) => ({ key: c.dimensionKey, views: c._sum.pageViews ?? 0 })),
      sources: sources.map((c) => ({ key: c.dimensionKey, views: c._sum.pageViews ?? 0 })),
      devices: devices.map((c) => ({ key: c.dimensionKey, views: c._sum.pageViews ?? 0 })),
      editions: editions.map((c) => ({ key: c.dimensionKey, views: c._sum.pageViews ?? 0 })),
      languages: languages.map((l) => ({ key: l.languageScope, views: l._sum.pageViews ?? 0, visitors: l._sum.visitors ?? 0 })),
      epaper: { views: epaper._sum.pageViews ?? 0, downloads: epaper._sum.downloads ?? 0 },
    };
  }

  /** Video, Shorts and podcast plays and ad views/clicks for the period (daily counters). */
  private async mediaStats(from: Date, to: Date, language: string) {
    const where = { date: { gte: from, lte: to }, languageScope: language };
    const sum = (dimension: string, take = 10) =>
      this.prisma.websiteAnalyticsDaily.groupBy({ by: ['dimensionKey'], where: { ...where, dimension }, _sum: { pageViews: true }, orderBy: { _sum: { pageViews: 'desc' } }, take });
    const [videos, shorts, podcasts, adViews, adClicks] = await Promise.all([sum('VIDEO'), sum('SHORT'), sum('PODCAST'), sum('AD_VIEW', 50), sum('AD_CLICK', 50)]);
    const total = async (dimension: string) => (await this.prisma.websiteAnalyticsDaily.aggregate({ where: { ...where, dimension }, _sum: { pageViews: true } }))._sum.pageViews ?? 0;
    const [videoViews, shortViews, podcastPlays, adViewTotal, adClickTotal] = await Promise.all(['VIDEO', 'SHORT', 'PODCAST', 'AD_VIEW', 'AD_CLICK'].map(total));
    const vids = await this.prisma.video.findMany({ where: { id: { in: [...videos, ...shorts].map((v) => v.dimensionKey) } }, select: { id: true, title: true, language: true, slug: true, kind: true } });
    const eps = await this.prisma.podcastEpisode.findMany({ where: { id: { in: podcasts.map((v) => v.dimensionKey) } }, select: { id: true, title: true, show: true, language: true, slug: true } });
    const bookingIds = [...new Set([...adViews, ...adClicks].map((a) => a.dimensionKey))];
    const bookings = await this.prisma.adBooking.findMany({ where: { id: { in: bookingIds } }, select: { id: true, bookingNumber: true, advertiser: { select: { companyName: true } } } }).catch(() => [] as { id: string; bookingNumber: string; advertiser: { companyName: string } }[]);
    const ads = bookingIds
      .map((id) => {
        const views = adViews.find((a) => a.dimensionKey === id)?._sum.pageViews ?? 0;
        const clicks = adClicks.find((a) => a.dimensionKey === id)?._sum.pageViews ?? 0;
        const b = bookings.find((x) => x.id === id);
        return { bookingId: id, booking: b?.bookingNumber ?? null, advertiser: b?.advertiser.companyName ?? null, views, clicks, ctr: views ? Math.round((clicks / views) * 1000) / 10 : null };
      })
      .sort((a, b) => b.views - a.views);
    const row = (v: { dimensionKey: string; _sum: { pageViews: number | null } }) => ({ id: v.dimensionKey, views: v._sum.pageViews ?? 0, video: vids.find((x) => x.id === v.dimensionKey) ?? null });
    return {
      totals: { videoViews, shortViews, podcastPlays, adViews: adViewTotal, adClicks: adClickTotal },
      videos: videos.map(row),
      shorts: shorts.map(row),
      podcasts: podcasts.map((p) => ({ id: p.dimensionKey, plays: p._sum.pageViews ?? 0, episode: eps.find((x) => x.id === p.dimensionKey) ?? null })),
      ads,
    };
  }

  /** Dashboard summary: today against yesterday, the last 7 days, today's top stories and media/ad counts. */
  async dashboard() {
    const today = istToday();
    const day = 86_400_000;
    const yesterday = new Date(today.getTime() - day);
    const weekAgo = new Date(today.getTime() - 6 * day);
    const rows = await this.prisma.websiteAnalyticsDaily.findMany({ where: { date: { gte: weekAgo, lte: today }, dimension: 'PAGE', dimensionKey: 'all' } });
    const at = (d: Date, scope: string) => rows.find((r) => r.date.getTime() === d.getTime() && r.languageScope === scope);
    const totals = (d: Date) => ({ views: at(d, 'all')?.pageViews ?? 0, visitors: at(d, 'all')?.visitors ?? 0, en: at(d, 'en')?.pageViews ?? 0, hi: at(d, 'hi')?.pageViews ?? 0 });
    const week = Array.from({ length: 7 }, (_, i) => new Date(weekAgo.getTime() + i * day)).map((d) => ({ date: d.toISOString().slice(0, 10), ...totals(d) }));
    const top = await this.prisma.websiteAnalyticsDaily.findMany({ where: { date: today, dimension: 'ARTICLE', languageScope: 'all' }, orderBy: { pageViews: 'desc' }, take: 5 });
    const heads = await this.prisma.article.findMany({ where: { id: { in: top.map((t) => t.dimensionKey) } }, select: { id: true, headline: true, language: true } });
    const sum = async (dimension: string) => (await this.prisma.websiteAnalyticsDaily.aggregate({ where: { date: today, dimension, languageScope: 'all' }, _sum: { pageViews: true } }))._sum.pageViews ?? 0;
    const [videoViews, shortViews, podcastPlays, adViews, adClicks, epaperViews] = await Promise.all(['VIDEO', 'SHORT', 'PODCAST', 'AD_VIEW', 'AD_CLICK', 'EPAPER'].map(sum));
    return {
      activeNow: this.activeNow(),
      today: totals(today),
      yesterday: totals(yesterday),
      week,
      topToday: top.map((t) => ({ id: t.dimensionKey, views: t.pageViews, headline: heads.find((h) => h.id === t.dimensionKey)?.headline ?? '(deleted story)', language: heads.find((h) => h.id === t.dimensionKey)?.language ?? null })),
      media: { videoViews, shortViews, podcastPlays, epaperViews, adViews, adClicks },
      counting: 'One view per reader per page per day; crawlers, headless browsers, newsroom previews and readers who ask not to be tracked are not counted.',
    };
  }
}
