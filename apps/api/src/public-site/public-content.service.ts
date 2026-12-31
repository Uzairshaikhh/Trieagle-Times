import { FOOTER_PAGE_ORDER, fillContact, fillContactText, type SiteContact, displayHeadline } from '@trieagle/shared';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { vimeoEmbedUrl, youTubeEmbedUrl, youTubeThumbnail } from '@trieagle/shared';
import { Prisma, type Language, type Media } from '@trieagle/database';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { publicCache } from './public-cache.js';
import { articleFooterOf } from '@trieagle/shared';

/** Public image URLs are signed for a week and stable within it, so pages can be cached. */
const PUBLIC_URL_TTL = 7 * 86_400;
const CACHE_MS = 30_000;
const DAY = 86_400_000;

const CARD_SELECT = {
  id: true,
  slug: true,
  language: true,
  headline: true,
  summary: true,
  isBreaking: true,
  isSponsored: true,
  sponsorLabel: true,
  publishedAt: true,
  updatedAt: true,
  featuredCaption: true,
  category: { select: { slug: true, translations: { select: { language: true, name: true } } } },
  reporter: { select: { slug: true, displayNameEn: true, displayNameHi: true } },
  featuredMedia: { select: { id: true, altTextEn: true, altTextHi: true, renditions: true, widthPx: true, heightPx: true, scope: true, focalX: true, focalY: true } },
} satisfies Prisma.ArticleSelect;
type CardRow = Prisma.ArticleGetPayload<{ select: typeof CARD_SELECT }>;

export interface PublicImage {
  url: string;
  thumb: string | null;
  alt: string;
  width: number | null;
  height: number | null;
  /** Responsive sizes ("url 640w, …") so phones and small cards download a small file. */
  srcset?: string | null;
  /** Main subject position (0–1) from the automatic pipeline; crops centre on it. */
  focal?: { x: number; y: number } | null;
}
export interface Card {
  id: string;
  slug: string;
  path: string;
  language: Language;
  headline: string;
  summary: string | null;
  section: { slug: string; name: string };
  byline: string | null;
  image: PublicImage | null;
  publishedAt: string | null;
  updatedAt: string;
  isBreaking: boolean;
  sponsored: string | null;
}

const published = (language: Language): Prisma.ArticleWhereInput => ({ language, status: 'PUBLISHED', publishedAt: { lte: new Date() } });
const activeWindow = (now: Date) => ({ AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }] });

const VIDEO_INCLUDE = { reporter: true, category: { include: { translations: true } } } as const;

@Injectable()
export class PublicContentService {
  private cache = new Map<string, { at: number; gen: number; value: unknown }>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** Called by the homepage CMS after any change so editors see their changes immediately. */
  clearCache() {
    publicCache.bump();
  }
  private async cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && hit.gen === publicCache.generation && Date.now() - hit.at < CACHE_MS) return hit.value as T;
    const gen = publicCache.generation;
    const value = await fn();
    if (this.cache.size > 200) this.cache.clear();
    this.cache.set(key, { at: Date.now(), gen, value });
    return value;
  }

  // ── Shaping ─────────────────────────────────────────────────
  image(m: (Pick<Media, 'id' | 'altTextEn' | 'altTextHi' | 'renditions' | 'widthPx' | 'heightPx' | 'scope'> & Partial<Pick<Media, 'focalX' | 'focalY'>>) | null, lang: Language): PublicImage | null {
    if (!m || m.scope !== 'LIBRARY') return null;
    const r = (m.renditions ?? {}) as { web?: { width: number; height: number }; thumb?: { width?: number } };
    if (!r.web) return null;
    return {
      url: this.storage.signFilePath(m.id, 'web', PUBLIC_URL_TTL),
      srcset: this.srcset(m.id, r.web.width, r.thumb?.width),
      thumb: r.thumb ? this.storage.signFilePath(m.id, 'thumb', PUBLIC_URL_TTL) : null,
      alt: (lang === 'hi' ? m.altTextHi : m.altTextEn) ?? '',
      width: r.web.width ?? m.widthPx,
      height: r.web.height ?? m.heightPx,
      focal: m.focalX != null && m.focalY != null ? { x: m.focalX, y: m.focalY } : null,
    };
  }

  /** Width-described candidates: the thumbnail, the on-demand 640/828/1024/1400 px copies and the full web photo. */
  srcset(id: string, webWidth: number | undefined, thumbWidth?: number): string | null {
    if (!webWidth) return null;
    const out: string[] = [];
    if (thumbWidth && thumbWidth < 640 && thumbWidth < webWidth) out.push(`${this.storage.signFilePath(id, 'thumb', PUBLIC_URL_TTL)} ${thumbWidth}w`);
    for (const w of [640, 828, 1024, 1400]) if (w < webWidth) out.push(`${this.storage.signFilePath(id, `w${w}`, PUBLIC_URL_TTL)} ${w}w`);
    out.push(`${this.storage.signFilePath(id, 'web', PUBLIC_URL_TTL)} ${webWidth}w`);
    return out.length > 1 ? out.join(', ') : null;
  }

  card(a: CardRow): Card {
    const name = a.category.translations.find((t) => t.language === a.language)?.name ?? a.category.slug;
    return {
      id: a.id,
      slug: a.slug,
      path: `/${a.language}/${a.category.slug}/${encodeURIComponent(a.slug)}`,
      language: a.language,
      headline: displayHeadline(a.headline, a.summary ?? ''),
      summary: a.summary,
      section: { slug: a.category.slug, name },
      byline: a.reporter ? ((a.language === 'hi' ? a.reporter.displayNameHi : null) ?? a.reporter.displayNameEn) : null,
      image: this.image(a.featuredMedia, a.language),
      publishedAt: a.publishedAt?.toISOString() ?? null,
      updatedAt: a.updatedAt.toISOString(),
      isBreaking: a.isBreaking,
      sponsored: a.isSponsored ? (a.sponsorLabel ?? 'Sponsored') : null,
    };
  }

  private async cards(where: Prisma.ArticleWhereInput, take: number, skip = 0, orderBy: Prisma.ArticleOrderByWithRelationInput = { publishedAt: 'desc' }) {
    return (await this.prisma.article.findMany({ where, select: CARD_SELECT, orderBy, take, skip })).map((a) => this.card(a));
  }

  private video(v: Prisma.VideoGetPayload<{ include: { reporter: true; category: { include: { translations: true } } } }> | Prisma.VideoGetPayload<object>) {
    const r = (v.renditions ?? {}) as Record<string, { width: number; height: number }> & { poster?: string };
    const poster = v.thumbnailMediaId ?? r.poster ?? null;
    const sources = Object.keys(r)
      .filter((k) => k !== 'poster')
      .sort((a, b) => parseInt(b) - parseInt(a))
      .map((name) => ({ name, width: r[name]!.width, height: r[name]!.height, url: `/api/v1/public/video-file/${v.id}/${name}` }));
    const withRel = v as Partial<Prisma.VideoGetPayload<{ include: { reporter: true; category: { include: { translations: true } } } }>>;
    return {
      id: v.id,
      slug: v.slug,
      path: `/${v.language}/videos/${encodeURIComponent(v.slug)}`,
      title: v.title,
      description: v.description,
      kind: v.kind,
      isShort: v.kind === 'SHORT' || v.alsoShort,
      provider: v.provider,
      embedUrl: v.provider === 'VIMEO' && v.externalId ? vimeoEmbedUrl(v.externalId) : v.provider === 'YOUTUBE' && v.externalId ? youTubeEmbedUrl(v.externalId) : null,
      sources,
      width: v.widthPx,
      height: v.heightPx,
      // Smaller copies for tiles: a 168 px short or a 400 px card no longer downloads the 1024 px picture.
      thumbnailSrcset: poster ? [640, 828, 1024].map((w) => `${this.storage.signFilePath(poster, `w${w}`, PUBLIC_URL_TTL)} ${w}w`).join(', ') : null,
      thumbnail: poster ? this.storage.signFilePath(poster, 'w1024', PUBLIC_URL_TTL) : (v.thumbnailUrl ?? (v.provider === 'YOUTUBE' && v.externalId ? youTubeThumbnail(v.externalId) : null)),
      durationSec: v.durationSec,
      publishedAt: v.publishedAt?.toISOString() ?? null,
      views: v.viewCount,
      isBreaking: v.isBreaking,
      location: v.location,
      tags: v.tags,
      copyright: v.copyright,
      seoTitle: v.seoTitle,
      seoDescription: v.seoDescription,
      reporter: withRel.reporter ? { name: v.language === 'hi' ? (withRel.reporter.displayNameHi ?? withRel.reporter.displayNameEn) : withRel.reporter.displayNameEn, slug: withRel.reporter.slug } : null,
      category: withRel.category ? { slug: withRel.category.slug, name: withRel.category.translations?.find((t) => t.language === v.language)?.name ?? withRel.category.slug } : null,
    };
  }

  /** Published, listed and playable (an uploaded file must have finished processing). */
  private videoWhere(language: Language, extra: Prisma.VideoWhereInput = {}): Prisma.VideoWhereInput {
    return { language, status: 'PUBLISHED', publishedAt: { lte: new Date() }, isListed: true, OR: [{ provider: { not: 'UPLOAD' } }, { renditions: { not: Prisma.DbNull } }], AND: [extra] };
  }

  private async videos(language: Language, kind: 'STANDARD' | 'SHORT', take: number, featuredFirst = false) {
    const rows = await this.prisma.video.findMany({
      where: this.videoWhere(language, kind === 'SHORT' ? { OR: [{ kind: 'SHORT' }, { alsoShort: true }] } : { kind: 'STANDARD' }),
      orderBy: featuredFirst ? [{ isFeatured: 'desc' }, { publishedAt: 'desc' }] : { publishedAt: 'desc' },
      take,
    });
    return rows.map((v) => this.video(v));
  }

  private async galleries(language: Language, take: number) {
    const rows = await this.prisma.photoGallery.findMany({
      where: { language, status: 'PUBLISHED', publishedAt: { lte: new Date() } },
      orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
      take,
      include: { _count: { select: { items: true } } },
    });
    const covers = await this.prisma.media.findMany({ where: { id: { in: rows.map((g) => g.coverMediaId).filter((x): x is string => Boolean(x)) } } });
    return rows.map((g) => ({
      slug: g.slug,
      path: `/${g.language}/photos/${encodeURIComponent(g.slug)}`,
      title: g.title,
      summary: g.summary,
      kind: g.kind,
      count: g._count.items,
      cover: this.image(covers.find((c) => c.id === g.coverMediaId) ?? null, language),
      publishedAt: g.publishedAt?.toISOString() ?? null,
    }));
  }

  /** Website ads currently allowed to run: confirmed+, approved creative, within their window. */
  async ads(language: Language) {
    const now = new Date();
    const rows = await this.prisma.adBooking.findMany({
      where: { channel: 'WEB', status: { in: ['CONFIRMED', 'PLACED', 'PUBLISHED'] }, webStartAt: { lte: now }, webEndAt: { gt: now }, OR: [{ language: null }, { language }] },
      include: { creatives: { where: { status: 'APPROVED' }, orderBy: { version: 'desc' }, take: 1, include: { media: true } }, advertiser: { select: { companyName: true } } },
    });
    return rows
      .filter((b) => b.creatives[0]?.media && b.webSlot)
      .map((b) => {
        const m = b.creatives[0]!.media;
        const r = (m.renditions ?? {}) as { web?: { width: number; height: number }; thumb?: { width?: number } };
        return {
          slot: b.webSlot!,
          bookingId: b.id,
          image: r.web ? this.storage.signFilePath(m.id, 'web', PUBLIC_URL_TTL) : null,
          // Same resized copies as story photos: the browser downloads only the size the ad is shown at.
          srcset: r.web ? this.srcset(m.id, r.web.width, r.thumb?.width) : null,
          width: r.web?.width ?? null,
          height: r.web?.height ?? null,
          clickUrl: b.clickUrl,
          advertiser: b.advertiser.companyName,
        };
      })
      .filter((a) => a.image)
      .concat(await this.webAds(language));
  }

  /** Advertisements placed by the newsroom directly (Advertisements → Website), one entry per place. */
  private async webAds(language: Language) {
    const now = new Date();
    const rows = await this.prisma.webAd.findMany({ where: { isActive: true, languages: { has: language }, AND: [{ OR: [{ startAt: null }, { startAt: { lte: now } }] }, { OR: [{ endAt: null }, { endAt: { gt: now } }] }], media: { scanStatus: { not: 'INFECTED' } } }, include: { media: true }, orderBy: { createdAt: 'desc' } });
    return rows.flatMap((w) => {
      const r = (w.media.renditions ?? {}) as { web?: { width: number; height: number }; thumb?: { width?: number } };
      if (!r.web) return [];
      const srcset = this.srcset(w.mediaId, r.web.width, r.thumb?.width);
      return w.slots.map((slot) => ({ slot, bookingId: w.id, image: this.storage.signFilePath(w.mediaId, 'web', PUBLIC_URL_TTL) as string | null, srcset, width: r.web?.width ?? null, height: r.web?.height ?? null, clickUrl: w.clickUrl, advertiser: w.title }));
    });
  }

  // ── Homepage ────────────────────────────────────────────────
  home(language: Language, editionSlug?: string) {
    return this.cached(`home:${language}:${editionSlug ?? ''}`, () => this.buildHome(language, editionSlug));
  }

  private async buildHome(language: Language, editionSlug?: string) {
    const now = new Date();
    const base = published(language);
    const editions = await this.prisma.edition.findMany({ where: { isActive: true, publication: { language, frequency: 'DAILY' } }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, slug: true, name: true, type: true } });
    const edition = editions.find((e) => e.slug === editionSlug) ?? null;
    const slots = await this.prisma.homepageSlot.findMany({
      where: { language, ...activeWindow(now), OR: [{ editionId: null }, ...(edition ? [{ editionId: edition.id }] : [])] },
      orderBy: [{ editionId: { sort: 'desc', nulls: 'last' } }, { position: 'asc' }, { createdAt: 'desc' }],
    });
    const slotIds = (zone: string) => slots.filter((s) => s.zone === zone).map((s) => s.articleId);
    const byIds = async (ids: string[]) => {
      if (!ids.length) return [];
      const rows = await this.prisma.article.findMany({ where: { ...base, id: { in: ids } }, select: CARD_SELECT });
      return ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is CardRow => Boolean(r)).map((r) => this.card(r));
    };

    const used = new Set<string>();
    const take = (cs: Card[]) => cs.filter((c) => !used.has(c.id) && used.add(c.id));

    // Lead + supporting: editor-curated first, then automatic (featured, then latest with a photo).
    // Automatic picks are editorial only: sponsored content appears in prominent slots only if an editor places it.
    const editorial = { ...base, isSponsored: false };
    const curatedLead = await byIds(slotIds('LEAD'));
    const autoLead = curatedLead.length ? [] : await this.cards({ ...editorial, isFeatured: true, featuredMediaId: { not: null } }, 1);
    const fallbackLead = curatedLead.length || autoLead.length ? [] : await this.cards({ ...editorial, featuredMediaId: { not: null } }, 1);
    const lead = take([...curatedLead, ...autoLead, ...fallbackLead]).slice(0, 1)[0] ?? null;
    const supporting = take([...(await byIds(slotIds('SUPPORTING'))), ...(await this.cards({ ...editorial, id: { notIn: [...used] } }, 8, 0, { publishedAt: 'desc' }))]).slice(0, 4);
    for (const s of supporting) used.add(s.id);

    const breaking = [...new Map([...(await byIds(slotIds('BREAKING'))), ...(await this.cards({ ...editorial, isBreaking: true, publishedAt: { gte: new Date(now.getTime() - DAY), lte: now } }, 10))].map((c) => [c.id, c])).values()].slice(0, 10);
    const special = await byIds(slotIds('SPECIAL_COVERAGE'));
    const topics = await this.prisma.trendingTopic.findMany({ where: { language, isActive: true, ...activeWindow(now) }, orderBy: { sortOrder: 'asc' }, take: 20 });
    const tagSlugs = new Map((await this.prisma.tag.findMany({ where: { id: { in: topics.map((t) => t.tagId).filter((x): x is string => Boolean(x)) } } })).map((t) => [t.id, t.slug]));
    const latest = await this.cards(base, 12);
    const popular = await this.popular(language, 6);

    const sectionCfg = await this.prisma.homepageSection.findMany({ where: { language, isVisible: true }, orderBy: { sortOrder: 'asc' } });
    const cats = new Map((await this.prisma.category.findMany({ include: { translations: true } })).map((c) => [c.id, c]));
    const tags = new Map((await this.prisma.tag.findMany({ where: { id: { in: sectionCfg.map((s) => s.tagId).filter((x): x is string => Boolean(x)) } } })).map((t) => [t.id, t]));
    const sections: unknown[] = [];
    for (const s of sectionCfg) {
      const t = (en: string, hi: string) => s.title ?? (language === 'hi' ? hi : en);
      switch (s.type) {
        case 'CATEGORY':
        case 'STATE': {
          const c = s.categoryId ? cats.get(s.categoryId) : [...cats.values()].find((x) => x.slug === 'state');
          if (!c?.isActive) break;
          // "desk": a big section (the IPR desk) — about 16 stories and topic buttons.
          const items = await this.cards({ ...base, ...this.inSection(c.id, c.slug) }, s.layout === 'desk' ? 16 : 7);
          if (!items.length) break;
          sections.push({ id: s.id, type: s.type, layout: s.layout, title: s.title ?? c.translations.find((x) => x.language === language)?.name ?? c.slug, viewAll: `/${language}/${c.slug}`, slug: c.slug, items });
          break;
        }
        case 'TAG': {
          const tg = s.tagId ? tags.get(s.tagId) : null;
          if (!tg) break;
          const items = await this.cards({ ...base, tags: { some: { tagId: tg.id } } }, 7);
          if (items.length) sections.push({ id: s.id, type: 'TAG', layout: s.layout, title: s.title ?? tg.name, viewAll: `/${language}/topic/${encodeURIComponent(tg.slug)}`, items });
          break;
        }
        case 'LATEST':
          sections.push({ id: s.id, type: 'LATEST', layout: s.layout, title: t('Latest News', 'ताज़ा ख़बरें'), viewAll: `/${language}/latest`, items: latest });
          break;
        case 'BIG_NEWS': {
          const items = await this.cards({ ...editorial, OR: [{ isFeatured: true }, { isBreaking: true }], publishedAt: { gte: new Date(now.getTime() - 3 * DAY), lte: now } }, 8);
          if (items.length) sections.push({ id: s.id, type: 'BIG_NEWS', layout: s.layout, title: t('Big News', 'बड़ी ख़बरें'), viewAll: `/${language}/latest`, items });
          break;
        }
        case 'VIDEOS': {
          const items = await this.videos(language, 'STANDARD', 5, true);
          if (items.length) sections.push({ id: s.id, type: 'VIDEOS', layout: s.layout, title: t('Videos', 'वीडियो'), viewAll: `/${language}/videos`, items });
          break;
        }
        case 'SHORT_VIDEOS': {
          const items = await this.videos(language, 'SHORT', 12);
          if (items.length) sections.push({ id: s.id, type: 'SHORT_VIDEOS', layout: 'strip', title: t('TRIEAGLE SHORTS', 'TRIEAGLE SHORTS'), viewAll: `/${language}/shorts`, items });
          break;
        }
        case 'PHOTOS': {
          const items = await this.galleries(language, 6);
          if (items.length) sections.push({ id: s.id, type: 'PHOTOS', layout: s.layout, title: t('Photo Stories', 'फ़ोटो स्टोरी'), viewAll: `/${language}/photos`, items });
          break;
        }
        case 'OPINION': {
          const c = s.categoryId ? cats.get(s.categoryId) : [...cats.values()].find((x) => x.slug === 'opinion');
          if (!c?.isActive) break;
          const items = await this.cards({ ...base, categoryId: c.id }, 4);
          if (items.length) sections.push({ id: s.id, type: 'OPINION', layout: s.layout, title: s.title ?? c.translations.find((x) => x.language === language)?.name ?? t('Opinion', 'विचार'), viewAll: `/${language}/${c.slug}`, items });
          break;
        }
        case 'REGIONAL': {
          if (!editions.length) break;
          const ed = edition ?? editions[0]!;
          const items = await this.cards({ ...base, editions: { some: { editionId: ed.id } } }, 7);
          sections.push({ id: s.id, type: 'REGIONAL', layout: s.layout, title: s.title ?? (language === 'hi' ? `${ed.name} की ख़बरें` : `${ed.name} News`), viewAll: `/${language}/edition/${ed.slug}`, edition: ed, editions, items });
          break;
        }
      }
    }

    const liveRows = await this.prisma.liveBlog.findMany({ where: { language, status: 'LIVE' }, orderBy: { updatedAt: 'desc' }, take: 3 });
    const live = liveRows.map((b) => ({ slug: b.slug, path: `/${language}/live/${encodeURIComponent(b.slug)}`, title: b.title, isBreaking: b.isBreaking, updatedAt: b.updatedAt.toISOString() }));
    return {
      language,
      generatedAt: now.toISOString(),
      live,
      edition,
      editions,
      breaking,
      trending: topics.map((tp) => ({ label: tp.label, href: tp.tagId && tagSlugs.get(tp.tagId) ? `/${language}/topic/${encodeURIComponent(tagSlugs.get(tp.tagId)!)}` : `/${language}/search?q=${encodeURIComponent(tp.query ?? tp.label)}` })),
      lead,
      supporting,
      latest,
      popular,
      specialCoverage: special,
      sections,
      ads: await this.ads(language),
    };
  }

  /** Most-read articles over the last two days (from aggregated analytics). */
  async popular(language: Language, take: number) {
    const since = new Date(Date.now() - 2 * DAY);
    const top = await this.prisma.websiteAnalyticsDaily.groupBy({
      by: ['dimensionKey'],
      where: { dimension: 'ARTICLE', languageScope: language, date: { gte: new Date(since.toISOString().slice(0, 10)) } },
      _sum: { pageViews: true },
      orderBy: { _sum: { pageViews: 'desc' } },
      take: take * 2,
    });
    if (!top.length) return [];
    const rows = await this.prisma.article.findMany({ where: { ...published(language), id: { in: top.map((t) => t.dimensionKey) } }, select: CARD_SELECT });
    return top.map((t) => rows.find((r) => r.id === t.dimensionKey)).filter((r): r is CardRow => Boolean(r)).slice(0, take).map((r) => this.card(r));
  }

  // ── Listings ────────────────────────────────────────────────
  private async page(where: Prisma.ArticleWhereInput, page: number, pageSize = 20) {
    const [items, total] = await Promise.all([this.cards(where, pageSize, (page - 1) * pageSize), this.prisma.article.count({ where })]);
    return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /**
   * News by date: every story published on one day (India time), newest first, with the nearest
   * earlier and later days that have stories (for previous / next).
   */
  async byDate(language: Language, date?: string) {
    const ist = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const now = new Date();
    const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : ist(now);
    const start = new Date(`${day}T00:00:00+05:30`);
    if (isNaN(start.getTime())) throw new BadRequestException({ message: 'Invalid date', code: 'INVALID_DATE' });
    const end = new Date(Math.min(start.getTime() + 86_400_000, now.getTime() + 1));
    const base = { language, status: 'PUBLISHED' as const };
    const [items, prev, next] = await Promise.all([
      start > now ? Promise.resolve([]) : this.cards({ ...base, publishedAt: { gte: start, lt: end } }, 300, 0),
      this.prisma.article.findFirst({ where: { ...base, publishedAt: { lt: start } }, orderBy: { publishedAt: 'desc' }, select: { publishedAt: true } }),
      this.prisma.article.findFirst({ where: { ...base, publishedAt: { gte: new Date(start.getTime() + 86_400_000), lte: now } }, orderBy: { publishedAt: 'asc' }, select: { publishedAt: true } }),
    ]);
    return { date: day, today: ist(now), items, previous: prev?.publishedAt ? ist(prev.publishedAt) : null, next: next?.publishedAt ? ist(next.publishedAt) : null };
  }

  async latestList(language: Language, page: number) {
    return this.page(published(language), page);
  }

  /** State and City list their own stories plus everything filed there automatically from the text. */
  private inSection(categoryId: string, slug: string, subcategoryId?: string): Prisma.ArticleWhereInput {
    const places = slug === 'state' || slug === 'city';
    if (subcategoryId) return places ? { OR: [{ subcategoryId }, { places: { some: { subcategoryId } } }] } : { categoryId, subcategoryId };
    return places ? { OR: [{ categoryId }, { places: { some: { subcategory: { categoryId } } } }] } : { categoryId };
  }

  async category(language: Language, slug: string, page: number, sub?: string) {
    const c = await this.prisma.category.findUnique({ where: { slug }, include: { translations: true, subcategories: { where: { isActive: true }, include: { translations: true }, orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }] } } });
    if (!c?.isActive) throw new NotFoundException();
    const places = slug === 'state' || slug === 'city';
    let subs = c.subcategories;
    if (places) {
      // Only states / cities that have something to read, busiest first (three grouped queries).
      const ids = subs.map((s) => s.id);
      const live = published(language);
      const [own, filed, vids] = await Promise.all([
        this.prisma.article.groupBy({ by: ['subcategoryId'], where: { ...live, subcategoryId: { in: ids } }, _count: { _all: true } }),
        this.prisma.articlePlace.groupBy({ by: ['subcategoryId'], where: { subcategoryId: { in: ids }, article: live }, _count: { _all: true } }),
        this.prisma.videoPlace.groupBy({ by: ['subcategoryId'], where: { subcategoryId: { in: ids }, video: this.videoWhere(language) }, _count: { _all: true } }),
      ]);
      const n = new Map<string, number>();
      for (const r of [...own, ...filed, ...vids]) if (r.subcategoryId) n.set(r.subcategoryId, (n.get(r.subcategoryId) ?? 0) + r._count._all);
      subs = subs.filter((s) => (n.get(s.id) ?? 0) > 0).sort((a, b) => (n.get(b.id) ?? 0) - (n.get(a.id) ?? 0));
    }
    const subcat = sub ? subs.find((s) => s.slug === sub) ?? c.subcategories.find((s) => s.slug === sub) : null;
    const tr = c.translations.find((t) => t.language === language);
    const videos = places
      ? (
          await this.prisma.video.findMany({
            where: this.videoWhere(language, subcat ? { places: { some: { subcategoryId: subcat.id } } } : { places: { some: { subcategory: { categoryId: c.id } } } }),
            include: VIDEO_INCLUDE,
            orderBy: { publishedAt: 'desc' },
            take: 8,
          })
        ).map((v) => this.video(v))
      : [];
    return {
      category: {
        slug: c.slug,
        name: tr?.name ?? c.slug,
        description: tr?.description ?? null,
        subcategories: subs.map((s) => ({ slug: s.slug, name: s.translations.find((t) => t.language === language)?.name ?? s.slug })),
        active: subcat?.slug ?? null,
        activeName: subcat ? subcat.translations.find((t) => t.language === language)?.name ?? subcat.slug : null,
      },
      videos,
      ...(await this.page({ ...published(language), ...this.inSection(c.id, c.slug, subcat?.id) }, page)),
    };
  }

  async topic(language: Language, slug: string, page: number) {
    const tag = await this.prisma.tag.findUnique({ where: { language_slug: { language, slug } } });
    if (!tag) throw new NotFoundException();
    return { tag: { slug: tag.slug, name: tag.name }, ...(await this.page({ ...published(language), tags: { some: { tagId: tag.id } } }, page)) };
  }

  async edition(language: Language, slug: string, page: number) {
    const ed = await this.prisma.edition.findFirst({ where: { slug, isActive: true, publication: { language } }, select: { id: true, slug: true, name: true, type: true, city: true, state: true } });
    if (!ed) throw new NotFoundException();
    return { edition: ed, ...(await this.page({ ...published(language), editions: { some: { editionId: ed.id } } }, page)) };
  }

  /**
   * Site search. Stories are always returned (paged, with optional section and date filters);
   * page 1 of "all" also returns matching videos, shorts, photo galleries, live blogs and e-paper
   * pages. `type` narrows to one kind, paged.
   */
  async search(language: Language, q: string, page: number, opts: { type?: string; section?: string; from?: string; to?: string } = {}) {
    const term = q.trim().normalize('NFC').slice(0, 100);
    const empty = { q: term, items: [] as unknown[], total: 0, page: 1, pageSize: 20, pages: 1, type: opts.type ?? 'all' };
    if (term.length < 2) return empty;
    const ci = { contains: term, mode: 'insensitive' as const };
    const toDate = opts.to && !Number.isNaN(Date.parse(opts.to)) ? new Date(`${opts.to.slice(0, 10)}T23:59:59.999Z`) : null;
    const dates = opts.from || toDate ? { publishedAt: { ...(opts.from && !Number.isNaN(Date.parse(opts.from)) ? { gte: new Date(opts.from) } : {}), lte: toDate && toDate < new Date() ? toDate : new Date() } } : {};
    const articleWhere: Prisma.ArticleWhereInput = {
      ...published(language),
      ...(opts.section ? { category: { slug: opts.section } } : {}),
      ...dates,
      OR: [{ headline: ci }, { summary: ci }, { bodyText: ci }, { tags: { some: { tag: { name: ci } } } }],
    };
    const videoWhere = (short: boolean) => this.videoWhere(language, { ...(short ? { OR: [{ kind: 'SHORT' }, { alsoShort: true }] } : { kind: 'STANDARD' }), AND: [{ OR: [{ title: ci }, { description: ci }, { tags: { has: term } }] }] });
    const galleryWhere: Prisma.PhotoGalleryWhereInput = { language, status: 'PUBLISHED', OR: [{ title: ci }, { summary: ci }] };
    const liveWhere: Prisma.LiveBlogWhereInput = { language, status: { in: ['LIVE', 'ENDED'] }, OR: [{ title: ci }, { summary: ci }, { updates: { some: { body: ci, deletedAt: null } } }] };
    const epaperWhere: Prisma.EpaperPageWhereInput = { textContent: ci, archive: { status: 'PUBLISHED', language } };

    const per = 20;
    const skip = (page - 1) * per;
    const videoCards = async (short: boolean, take: number, sk = 0) => (await this.prisma.video.findMany({ where: videoWhere(short), include: VIDEO_INCLUDE, orderBy: { publishedAt: 'desc' }, take, skip: sk })).map((v) => this.video(v));
    const galleryCards = async (take: number, sk = 0) =>
      (await this.prisma.photoGallery.findMany({ where: galleryWhere, orderBy: { publishedAt: 'desc' }, take, skip: sk, include: { _count: { select: { items: true } } } })).map((g) => ({ slug: g.slug, path: `/${language}/photos/${encodeURIComponent(g.slug)}`, title: g.title, summary: g.summary, count: g._count.items, cover: g.coverMediaId ? this.storage.signFilePath(g.coverMediaId, 'thumb', PUBLIC_URL_TTL) : null }));
    const liveCards = async (take: number, sk = 0) => (await this.prisma.liveBlog.findMany({ where: liveWhere, orderBy: { updatedAt: 'desc' }, take, skip: sk })).map((b) => ({ slug: b.slug, path: `/${language}/live/${encodeURIComponent(b.slug)}`, title: b.title, summary: b.summary, isLive: b.status === 'LIVE', updatedAt: b.updatedAt.toISOString() }));
    const epaperHits = async (take: number, sk = 0) =>
      (await this.prisma.epaperPage.findMany({ where: epaperWhere, orderBy: [{ archive: { issueDate: 'desc' } }, { pageNumber: 'asc' }], take, skip: sk, include: { archive: { include: { edition: { select: { name: true } } } } } })).map((p) => {
        const text = p.textContent ?? '';
        const i = text.toLowerCase().indexOf(term.toLowerCase());
        const snippet = i >= 0 ? `${i > 60 ? '…' : ''}${text.slice(Math.max(0, i - 60), i + term.length + 90).replace(/^## /gm, '').replace(/\s+/g, ' ').trim()}…` : '';
        return { path: `/${language}/epaper/${p.archiveId}#page=${p.pageNumber}`, edition: p.archive.edition.name, issueDate: p.archive.issueDate.toISOString().slice(0, 10), periodEnd: p.archive.periodEnd?.toISOString().slice(0, 10) ?? null, pageNumber: p.pageNumber, snippet, thumb: `/api/v1/public/epaper-page/${p.archiveId}/${p.pageNumber}/thumb` };
      });

    switch (opts.type) {
      case 'videos':
      case 'shorts': {
        const total = await this.prisma.video.count({ where: videoWhere(opts.type === 'shorts') });
        return { ...empty, type: opts.type, items: await videoCards(opts.type === 'shorts', per, skip), total, page, pages: Math.max(1, Math.ceil(total / per)) };
      }
      case 'photos': {
        const total = await this.prisma.photoGallery.count({ where: galleryWhere });
        return { ...empty, type: 'photos', items: await galleryCards(per, skip), total, page, pages: Math.max(1, Math.ceil(total / per)) };
      }
      case 'live': {
        const total = await this.prisma.liveBlog.count({ where: liveWhere });
        return { ...empty, type: 'live', items: await liveCards(per, skip), total, page, pages: Math.max(1, Math.ceil(total / per)) };
      }
      case 'epaper': {
        const total = await this.prisma.epaperPage.count({ where: epaperWhere });
        return { ...empty, type: 'epaper', items: await epaperHits(per, skip), total, page, pages: Math.max(1, Math.ceil(total / per)) };
      }
    }
    const stories = await this.page(articleWhere, page);
    if (page > 1 || opts.type === 'articles') return { q: term, type: 'articles', ...stories };
    const [videos, shorts, photos, live, epaper, counts] = await Promise.all([
      videoCards(false, 4),
      videoCards(true, 6),
      galleryCards(4),
      liveCards(3),
      epaperHits(4),
      Promise.all([this.prisma.video.count({ where: videoWhere(false) }), this.prisma.video.count({ where: videoWhere(true) }), this.prisma.photoGallery.count({ where: galleryWhere }), this.prisma.liveBlog.count({ where: liveWhere }), this.prisma.epaperPage.count({ where: epaperWhere })]),
    ]);
    return { q: term, type: 'all', ...stories, others: { videos, shorts, photos, live, epaper, counts: { articles: stories.total, videos: counts[0], shorts: counts[1], photos: counts[2], live: counts[3], epaper: counts[4] } } };
  }

  async author(slug: string, language: Language, page: number) {
    const r = await this.prisma.reporter.findUnique({ where: { slug } });
    if (!r?.isActive) throw new NotFoundException();
    return {
      reporter: { slug: r.slug, name: (language === 'hi' ? r.displayNameHi : null) ?? r.displayNameEn, nameEn: r.displayNameEn, designation: r.designation, beat: r.beat, bio: (language === 'hi' ? r.bioHi : r.bioEn) ?? r.bioEn, photo: r.photoMediaId ? this.storage.signFilePath(r.photoMediaId, 'thumb', PUBLIC_URL_TTL) : null },
      ...(await this.page({ ...published(language), reporterId: r.id }, page)),
    };
  }

  async team(language: Language) {
    const rs = await this.prisma.reporter.findMany({ where: { isActive: true }, orderBy: { displayNameEn: 'asc' } });
    return rs.map((r) => ({ slug: r.slug, name: (language === 'hi' ? r.displayNameHi : null) ?? r.displayNameEn, designation: r.designation, beat: r.beat, photo: r.photoMediaId ? this.storage.signFilePath(r.photoMediaId, 'thumb', PUBLIC_URL_TTL) : null }));
  }

  // ── Article ─────────────────────────────────────────────────
  async article(language: Language, slug: string, previewId?: string) {
    const a = await this.prisma.article.findUnique({
      where: previewId ? { id: previewId } : { language_slug: { language, slug } },
      include: {
        category: { include: { translations: true } },
        subcategory: { include: { translations: true } },
        reporter: true,
        featuredMedia: true,
        tags: { include: { tag: true } },
        corrections: { where: { isPublic: true }, orderBy: { createdAt: 'desc' } },
        // Editor-linked stories are shown only while they are live (a withdrawn or draft story must never leak).
        related: { where: { related: published(language) }, include: { related: { select: CARD_SELECT } }, orderBy: { sortOrder: 'asc' } },
        storyGroup: { include: { articles: { where: { status: 'PUBLISHED' }, select: { language: true, slug: true, headline: true, category: { select: { slug: true } } } } } },
        editions: { include: { edition: { select: { name: true, slug: true } } } },
        photos: { include: { media: true }, orderBy: { sortOrder: 'asc' } },
      },
    });
    if (!a || (!previewId && (a.status !== 'PUBLISHED' || !a.publishedAt || a.publishedAt > new Date()))) throw new NotFoundException();
    language = a.language;
    const body = await this.resolveEmbeds(a.body, language);
    const relatedVideos = (await this.prisma.video.findMany({ where: this.videoWhere(language, { categoryId: a.categoryId }), include: VIDEO_INCLUDE, orderBy: { publishedAt: 'desc' }, take: 4 })).map((v) => this.video(v));
    const related = a.related.map((r) => r.related);
    // Fill up to four: same section first, then the latest stories (never sponsored content).
    const more: Awaited<ReturnType<PublicContentService["cards"]>> = [];
    const seen = () => [a.id, ...related.map((r) => r.id), ...more.map((c) => c.id)];
    if (related.length < 4) more.push(...(await this.cards({ ...published(language), isSponsored: false, categoryId: a.categoryId, id: { notIn: seen() } }, 4 - related.length)));
    if (related.length + more.length < 4) more.push(...(await this.cards({ ...published(language), isSponsored: false, id: { notIn: seen() } }, 4 - related.length - more.length)));
    const counterpart = a.storyGroup?.articles.find((x) => x.language !== language);
    const [footerRow, contactRow] = await Promise.all([this.prisma.systemSetting.findUnique({ where: { key: 'site.articleFooter' } }), this.prisma.systemSetting.findUnique({ where: { key: 'site.contact' } })]);
    const f = articleFooterOf(footerRow?.value)[language];
    const contact = (contactRow?.value ?? {}) as Record<string, string>;
    return {
      id: a.id,
      /** The day the incident happened (shown instead of the publishing date when set). */
      incidentDate: a.incidentDate ? a.incidentDate.toISOString().slice(0, 10) : null,
      /** More photos after the story (scrolling strip). */
      photos: a.photos.map((p) => ({ image: this.image(p.media, language), caption: p.caption })).filter((p) => p.image),
      /** Disclaimer and "stay connected" block after the story (edited in Pages & policies). */
      footer: f.enabled ? { disclaimer: f.disclaimer, section: f.sections[a.category.slug] ?? (f.advisory.text.trim() ? f.advisory : null), closing: f.closing, email: contact['org.email'] ?? null } : null,
      language,
      slug: a.slug,
      path: `/${language}/${a.category.slug}/${encodeURIComponent(a.slug)}`,
      // CAPITALS headlines shown in the house title case on the website (print keeps the capitals).
      headline: displayHeadline(a.headline, `${a.summary ?? ''}\n${(a.bodyText ?? '').slice(0, 3000)}`),
      subheadline: a.subheadline,
      summary: a.summary,
      seoTitle: a.seoTitle,
      seoDescription: a.seoDescription,
      body,
      wordCount: a.wordCount,
      readingMinutes: Math.max(1, Math.round(a.wordCount / (language === 'hi' ? 180 : 220))),
      editions: a.editions.map((e) => e.edition.name),
      relatedVideos,
      section: { slug: a.category.slug, name: a.category.translations.find((t) => t.language === language)?.name ?? a.category.slug },
      subsection: a.subcategory ? { slug: a.subcategory.slug, name: a.subcategory.translations.find((t) => t.language === language)?.name ?? a.subcategory.slug } : null,
      byline: a.reporter ? { slug: a.reporter.slug, name: (language === 'hi' ? a.reporter.displayNameHi : null) ?? a.reporter.displayNameEn, designation: a.reporter.designation } : null,
      image: this.image(a.featuredMedia, language),
      caption: a.featuredCaption,
      credit: a.featuredCredit ?? a.featuredMedia?.credit ?? null,
      publishedAt: (a.publishedAt ?? a.updatedAt).toISOString(),
      firstPublishedAt: (a.firstPublishedAt ?? a.publishedAt ?? a.updatedAt).toISOString(),
      preview: previewId ? { status: a.status } : undefined,
      updatedAt: a.updatedAt.toISOString(),
      isBreaking: a.isBreaking,
      sponsored: a.isSponsored ? (a.sponsorLabel ?? 'Sponsored') : null,
      tags: a.tags.map((t) => ({ slug: t.tag.slug, name: t.tag.name })),
      corrections: a.corrections.map((c) => ({ kind: c.kind, note: c.note, at: c.createdAt.toISOString() })),
      related: [...related.map((r) => this.card(r)), ...more],
      counterpart: counterpart ? { language: counterpart.language, headline: counterpart.headline, path: `/${counterpart.language}/${counterpart.category.slug}/${encodeURIComponent(counterpart.slug)}` } : null,
      /** Automatic Hindi version not yet edited by a person: the page says it is machine-translated. */
      machineTranslated: Boolean(a.autoTranslatedFromId && a.autoWrittenVersion === a.version),
    };
  }

  /**
   * Turns embed references in an article body into renderable data, showing only what is itself
   * published (a withdrawn video or gallery simply disappears from the story).
   */
  private async resolveEmbeds(body: unknown, language: Language) {
    const doc = body as { type: string; content?: { type: string; attrs?: Record<string, string> }[] };
    const nodes = doc?.content ?? [];
    const ids = (t: string, k: string) => [...new Set(nodes.filter((n) => n.type === t && n.attrs?.[k]).map((n) => n.attrs![k]!))];
    const [videos, images, galleries] = await Promise.all([
      this.prisma.video.findMany({ where: { id: { in: ids('video', 'videoId') }, status: 'PUBLISHED', publishedAt: { lte: new Date() } } }),
      this.prisma.media.findMany({ where: { id: { in: ids('image', 'mediaId') }, kind: 'IMAGE', scope: 'LIBRARY' } }),
      this.prisma.photoGallery.findMany({ where: { id: { in: ids('gallery', 'galleryId') }, status: 'PUBLISHED' }, include: { _count: { select: { items: true } } } }),
    ]);
    const content = nodes
      .map((n) => {
        if (n.type === 'video') {
          const caption = n.attrs?.['caption'] ?? null;
          const credit = n.attrs?.['credit'] ?? null;
          if (n.attrs?.['videoId']) {
            const v = videos.find((x) => x.id === n.attrs!['videoId']);
            if (!v) return null;
            const view = this.video(v);
            if (v.provider === 'UPLOAD' && !view.sources.length) return null;
            return { type: 'video', attrs: { title: view.title, sources: view.sources, poster: view.thumbnail, embedUrl: view.embedUrl, width: view.width, height: view.height, videoId: v.id, path: view.path, caption, credit } };
          }
          const id = n.attrs?.['externalId'];
          const embedUrl = n.attrs?.['provider'] === 'VIMEO' && id ? vimeoEmbedUrl(id) : n.attrs?.['provider'] === 'YOUTUBE' && id ? youTubeEmbedUrl(id) : null;
          return embedUrl ? { type: 'video', attrs: { embedUrl, caption, credit } } : null;
        }
        if (n.type === 'image') {
          const m = images.find((x) => x.id === n.attrs?.['mediaId']);
          const img = m ? this.image(m, language) : null;
          return img ? { type: 'image', attrs: { ...img, caption: n.attrs?.['caption'] ?? null, credit: n.attrs?.['credit'] ?? m?.credit ?? null } } : null;
        }
        if (n.type === 'gallery') {
          const g = galleries.find((x) => x.id === n.attrs?.['galleryId']);
          return g ? { type: 'gallery', attrs: { title: g.title, path: `/${g.language}/photos/${encodeURIComponent(g.slug)}`, count: g._count.items, cover: g.coverMediaId ? this.storage.signFilePath(g.coverMediaId, 'w1024', PUBLIC_URL_TTL) : null, caption: n.attrs?.['caption'] ?? null } } : null;
        }
        return n;
      })
      .filter(Boolean);
    return { ...doc, content };
  }

  // ── Videos & photos ─────────────────────────────────────────
  async videoList(language: Language, kind: 'STANDARD' | 'SHORT' | undefined, page: number, category?: string) {
    const where = this.videoWhere(language, {
      ...(kind === 'SHORT' ? { OR: [{ kind: 'SHORT' }, { alsoShort: true }] } : kind ? { kind } : {}),
      ...(category ? { category: { slug: category } } : {}),
    });
    const [rows, total] = await Promise.all([this.prisma.video.findMany({ where, include: VIDEO_INCLUDE, orderBy: [{ isBreaking: 'desc' }, { publishedAt: 'desc' }], take: 24, skip: (page - 1) * 24 }), this.prisma.video.count({ where })]);
    return { items: rows.map((v) => this.video(v)), total, page, pages: Math.max(1, Math.ceil(total / 24)) };
  }

  async videoOne(language: Language, slug: string) {
    const v = await this.prisma.video.findUnique({ where: { language_slug: { language, slug } }, include: VIDEO_INCLUDE });
    if (!v || v.status !== 'PUBLISHED' || (v.publishedAt && v.publishedAt > new Date())) throw new NotFoundException();
    if (v.provider === 'UPLOAD' && !v.renditions) throw new NotFoundException();
    const related = v.categoryId ? await this.prisma.video.findMany({ where: this.videoWhere(language, { categoryId: v.categoryId, id: { not: v.id } }), include: VIDEO_INCLUDE, orderBy: { publishedAt: 'desc' }, take: 8 }) : [];
    const more = related.length >= 4 ? related.map((x) => this.video(x)) : (await this.videos(language, v.kind, 9)).filter((x) => x.slug !== v.slug).slice(0, 8);
    // Only a transcript an editor has approved is shown to readers.
    const tr = await this.prisma.transcript.findFirst({ where: { subjectType: 'VIDEO', subjectId: v.id, status: 'APPROVED' }, select: { text: true } });
    // Approved subtitle tracks (uploaded videos only; YouTube/Vimeo players carry their own).
    const subtitles = v.provider === 'UPLOAD' ? (await this.prisma.subtitleTrack.findMany({ where: { videoId: v.id, status: 'APPROVED' }, orderBy: { language: 'asc' }, select: { id: true, language: true, label: true } })).map((t) => ({ ...t, src: `/api/v1/public/subtitles/${t.id}.vtt` })) : [];
    return { ...this.video(v), more, transcript: tr?.text ?? null, subtitles };
  }

  /** TRIEAGLE SHORTS feed: vertical shorts first; optionally starting at one short. */
  async shorts(language: Language, page: number, start?: string) {
    const where = this.videoWhere(language, { OR: [{ kind: 'SHORT' }, { alsoShort: true }] });
    const [rows, total] = await Promise.all([this.prisma.video.findMany({ where, include: VIDEO_INCLUDE, orderBy: [{ isBreaking: 'desc' }, { isFeatured: 'desc' }, { publishedAt: 'desc' }], take: 30, skip: (page - 1) * 30 }), this.prisma.video.count({ where })]);
    let items = rows.map((v) => this.video(v));
    if (start) {
      const i = items.findIndex((x) => x.slug === start);
      if (i > 0) items = [...items.slice(i), ...items.slice(0, i)];
      else if (i < 0) {
        const one = await this.prisma.video.findFirst({ where: { ...where, slug: start }, include: VIDEO_INCLUDE });
        if (one) items = [this.video(one), ...items];
      }
    }
    return { items, total, page, pages: Math.max(1, Math.ceil(total / 30)) };
  }

  async galleryList(language: Language, page: number) {
    const total = await this.prisma.photoGallery.count({ where: { language, status: 'PUBLISHED' } });
    const items = await this.galleries(language, page * 24);
    return { items: items.slice((page - 1) * 24), total, page, pages: Math.max(1, Math.ceil(total / 24)) };
  }

  async galleryOne(language: Language, slug: string) {
    const g = await this.prisma.photoGallery.findUnique({ where: { language_slug: { language, slug } }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
    if (!g || g.status !== 'PUBLISHED') throw new NotFoundException();
    const media = await this.prisma.media.findMany({ where: { id: { in: g.items.map((i) => i.mediaId) } } });
    return {
      slug: g.slug,
      title: g.title,
      summary: g.summary,
      kind: g.kind,
      publishedAt: g.publishedAt?.toISOString() ?? null,
      items: g.items.map((i) => {
        const m = media.find((x) => x.id === i.mediaId) ?? null;
        return { image: this.image(m, language), caption: i.caption ?? (language === 'hi' ? m?.captionHi : m?.captionEn) ?? null, credit: i.credit ?? m?.credit ?? null };
      }).filter((i) => i.image),
    };
  }

  // ── Static pages & sitemap ──────────────────────────────────
  /** The publisher's published contact details (only fields that have been filled in). */
  async siteContact(): Promise<SiteContact> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: 'site.contact' } });
    return (row?.value ?? {}) as SiteContact;
  }

  async staticPage(language: Language, key: string) {
    const p = await this.prisma.staticPage.findUnique({ where: { language_key: { language, key } } });
    if (!p || p.status !== 'PUBLISHED') throw new NotFoundException();
    // Contact placeholders are filled at read time, so updating a detail updates every page.
    const contact = await this.siteContact();
    return { key: p.key, title: fillContactText(p.title, contact, language), body: fillContact(p.body, contact, language), updatedAt: p.updatedAt.toISOString() };
  }

  async pageList(language: Language) {
    const rows = await this.prisma.staticPage.findMany({ where: { language, status: 'PUBLISHED' }, select: { key: true, title: true } });
    const order = (k: string) => { const i = (FOOTER_PAGE_ORDER as readonly string[]).indexOf(k); return i < 0 ? 99 : i; };
    return rows.sort((a, b) => order(a.key) - order(b.key));
  }

  async sitemap(language: Language) {
    const [articles, categories, videos, galleries, pages] = await Promise.all([
      this.prisma.article.findMany({ where: published(language), select: { slug: true, headline: true, publishedAt: true, updatedAt: true, category: { select: { slug: true } } }, orderBy: { publishedAt: 'desc' }, take: 45000 }),
      this.prisma.category.findMany({ where: { isActive: true }, select: { slug: true } }),
      this.prisma.video.findMany({ where: { language, status: 'PUBLISHED' }, select: { slug: true, updatedAt: true } }),
      this.prisma.photoGallery.findMany({ where: { language, status: 'PUBLISHED' }, select: { slug: true, updatedAt: true } }),
      this.prisma.staticPage.findMany({ where: { language, status: 'PUBLISHED' }, select: { key: true, updatedAt: true } }),
    ]);
    return {
      articles: articles.map((a) => ({ path: `/${language}/${a.category.slug}/${encodeURIComponent(a.slug)}`, headline: a.headline, publishedAt: a.publishedAt!.toISOString(), updatedAt: a.updatedAt.toISOString() })),
      categories: categories.map((c) => `/${language}/${c.slug}`),
      videos: videos.map((v) => ({ path: `/${language}/videos/${encodeURIComponent(v.slug)}`, updatedAt: v.updatedAt.toISOString() })),
      galleries: galleries.map((g) => ({ path: `/${language}/photos/${encodeURIComponent(g.slug)}`, updatedAt: g.updatedAt.toISOString() })),
      pages: pages.map((p) => ({ path: `/${language}/page/${p.key}`, updatedAt: p.updatedAt.toISOString() })),
    };
  }
}
