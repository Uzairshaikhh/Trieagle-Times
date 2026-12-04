import { Injectable, NotFoundException } from '@nestjs/common';
import { translationSource, type Para, type SubjectType, type TFields } from '@trieagle/database';
import { EPAPER_LANGUAGES, UI_STRINGS_EN, toWebVtt, type Cue } from '@trieagle/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { PublicContentService } from '../public-site/public-content.service.js';
import { publicCache } from '../public-site/public-cache.js';

const NATIVE = EPAPER_LANGUAGES as readonly string[];

/**
 * What readers see in a translated website language: ONLY published translations of content
 * whose original is still live. English and Hindi pages are the newsroom's own (not served here).
 */
@Injectable()
export class TranslationPublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: PublicContentService,
  ) {}

  /** Languages offered on the website: English, Hindi, and translated languages switched on. */
  private langCache: { gen: number; at: number; value: { code: string; name: string; nativeName: string; dir: string; native: boolean }[] } | null = null;
  /** Asked on every page view, so kept in memory until any staff change (or 5 minutes). */
  async siteLanguages() {
    const c = this.langCache;
    if (c && c.gen === publicCache.generation && Date.now() - c.at < 300_000) return c.value;
    const rows = await this.prisma.siteLanguage.findMany({ where: { websiteEnabled: true }, orderBy: [{ sortOrder: 'asc' }] });
    const value = rows.map((l) => ({ code: l.code, name: l.name, nativeName: l.nativeName, dir: l.direction, native: NATIVE.includes(l.code) }));
    this.langCache = { gen: publicCache.generation, at: Date.now(), value };
    return value;
  }
  private async lang(code: string) {
    const l = await this.prisma.siteLanguage.findUnique({ where: { code } });
    if (!l || !l.websiteEnabled || NATIVE.includes(code)) throw new NotFoundException();
    return l;
  }
  async ui(code: string) {
    const l = await this.lang(code);
    const t = await this.prisma.contentTranslation.findUnique({ where: { subjectType_subjectId_targetLang: { subjectType: 'UI', subjectId: 'ui', targetLang: code } } });
    return { language: { code: l.code, name: l.name, nativeName: l.nativeName, dir: l.direction }, strings: { ...UI_STRINGS_EN, ...((t?.publishedFields ?? {}) as Record<string, string>) }, translated: Boolean(t?.publishedFields) };
  }
  private async sectionNames(code: string) {
    const cats = await this.prisma.category.findMany({ where: { isActive: true }, include: { translations: true }, orderBy: { sortOrder: 'asc' } });
    const tr = await this.prisma.contentTranslation.findMany({ where: { subjectType: 'CATEGORY', targetLang: code, publishedFields: { not: undefined } }, select: { subjectId: true, publishedFields: true } });
    const m = new Map(tr.filter((t) => t.publishedFields).map((t) => [t.subjectId, (t.publishedFields as { name?: string }).name]));
    return new Map(cats.map((c) => [c.slug, { slug: c.slug, name: m.get(c.id) ?? c.translations.find((x) => x.language === 'en')?.name ?? c.slug, translated: m.has(c.id) }]));
  }
  /** Published article translations whose original is still published, newest first. */
  private async articleRows(code: string, where: { sectionSlug?: string; q?: string }, take: number, skip = 0) {
    const rows = await this.prisma.contentTranslation.findMany({ where: { subjectType: 'ARTICLE', targetLang: code, publishedAt: { not: null }, ...(where.sectionSlug ? { sectionSlug: where.sectionSlug } : {}) }, orderBy: { publishedAt: 'desc' }, take: where.q ? 500 : take + 40, skip: where.q ? 0 : skip });
    const live = rows.filter((r) => r.publishedFields);
    const arts = await this.prisma.article.findMany({ where: { id: { in: live.map((r) => r.subjectId) }, status: 'PUBLISHED' }, include: { featuredMedia: true, category: true } });
    const byId = new Map(arts.map((a) => [a.id, a]));
    let out = live.filter((r) => byId.has(r.subjectId)).map((r) => ({ r, a: byId.get(r.subjectId)! }));
    if (where.q) {
      const q = where.q.toLowerCase();
      out = out.filter(({ r }) => JSON.stringify(r.publishedFields).toLowerCase().includes(q));
    }
    return out.slice(0, take);
  }
  private card(code: string, sections: Map<string, { slug: string; name: string }>, x: { r: { publishedFields: unknown; publishedAt: Date | null }; a: { id: string; slug: string; language: 'en' | 'hi'; featuredMedia: Parameters<PublicContentService['image']>[0]; category: { slug: string }; isBreaking: boolean; updatedAt: Date } }) {
    const f = x.r.publishedFields as TFields;
    return {
      id: x.a.id,
      slug: x.a.slug,
      path: `/${code}/${x.a.category.slug}/${encodeURIComponent(x.a.slug)}`,
      language: code,
      headline: String(f['headline'] ?? ''),
      summary: typeof f['summary'] === 'string' ? f['summary'] : null,
      section: sections.get(x.a.category.slug) ?? { slug: x.a.category.slug, name: x.a.category.slug },
      byline: null,
      image: this.content.image(x.a.featuredMedia, x.a.language),
      publishedAt: x.r.publishedAt?.toISOString() ?? null,
      updatedAt: x.a.updatedAt.toISOString(),
      isBreaking: x.a.isBreaking,
      sponsored: null,
    };
  }
  async home(code: string) {
    await this.lang(code);
    const sections = await this.sectionNames(code);
    const rows = await this.articleRows(code, {}, 60);
    const cards = rows.map((x) => this.card(code, sections, x));
    const bySection = new Map<string, typeof cards>();
    for (const c of cards) bySection.set(c.section.slug, [...(bySection.get(c.section.slug) ?? []), c]);
    return { lead: cards[0] ?? null, latest: cards.slice(1, 13), sections: [...bySection.entries()].map(([slug, items]) => ({ section: sections.get(slug) ?? { slug, name: slug }, items: items.slice(0, 6) })) };
  }
  async section(code: string, slug: string, page: number) {
    await this.lang(code);
    const sections = await this.sectionNames(code);
    if (!sections.has(slug)) throw new NotFoundException();
    const rows = await this.articleRows(code, { sectionSlug: slug }, 20, (page - 1) * 20);
    return { section: sections.get(slug), items: rows.map((x) => this.card(code, sections, x)), page };
  }
  async search(code: string, q: string) {
    await this.lang(code);
    if (q.trim().length < 2) return { q, items: [] };
    const sections = await this.sectionNames(code);
    return { q, items: (await this.articleRows(code, { q: q.trim() }, 30)).map((x) => this.card(code, sections, x)) };
  }
  async article(code: string, slug: string) {
    const l = await this.lang(code);
    const rows = await this.prisma.contentTranslation.findMany({ where: { subjectType: 'ARTICLE', targetLang: code, slug, publishedAt: { not: null } }, orderBy: { publishedAt: 'desc' } });
    for (const r of rows.filter((x) => x.publishedFields)) {
      const a = await this.prisma.article.findUnique({ where: { id: r.subjectId }, include: { featuredMedia: true, category: true } });
      if (!a || a.status !== 'PUBLISHED') continue;
      const src = await translationSource(this.prisma, 'ARTICLE' as SubjectType, a.id);
      const f = r.publishedFields as TFields;
      const sections = await this.sectionNames(code);
      // Embeds (video/photo/gallery) are resolved by the regular article view of the original.
      const original = await this.content.article(a.language, a.slug).catch(() => null);
      return {
        language: { code, dir: l.direction, name: l.nativeName },
        id: a.id,
        headline: String(f['headline'] ?? ''),
        subheadline: typeof f['subheadline'] === 'string' ? f['subheadline'] : null,
        summary: typeof f['summary'] === 'string' ? f['summary'] : null,
        seoTitle: typeof f['seoTitle'] === 'string' ? f['seoTitle'] : null,
        seoDescription: typeof f['seoDescription'] === 'string' ? f['seoDescription'] : null,
        caption: typeof f['caption'] === 'string' ? f['caption'] : null,
        paragraphs: ((f['body'] as Para[] | undefined) ?? []).filter((p) => p.kind !== 'embed').map((p) => ({ kind: p.kind, text: p.text ?? '' })),
        section: sections.get(a.category.slug) ?? { slug: a.category.slug, name: a.category.slug },
        image: this.content.image(a.featuredMedia, a.language),
        credit: a.featuredCredit,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        originalPath: `/${a.language}/${a.category.slug}/${encodeURIComponent(a.slug)}`,
        originalLanguage: a.language,
        byline: original?.byline?.name ?? null,
        outdated: Boolean(src && r.publishedSourceHash && r.publishedSourceHash !== src.hash),
        machineAssisted: true,
        model: r.model,
        path: `/${code}/${a.category.slug}/${encodeURIComponent(a.slug)}`,
      };
    }
    throw new NotFoundException();
  }
  async video(code: string, slug: string) {
    const l = await this.lang(code);
    const r = (await this.prisma.contentTranslation.findMany({ where: { subjectType: 'VIDEO', targetLang: code, slug, publishedAt: { not: null } }, orderBy: { publishedAt: 'desc' } })).find((x) => x.publishedFields);
    if (!r) throw new NotFoundException();
    const v = await this.prisma.video.findUnique({ where: { id: r.subjectId } });
    if (!v) throw new NotFoundException();
    const base = await this.content.videoOne(v.language, v.slug);
    const f = r.publishedFields as TFields;
    return { ...base, title: String(f['title'] ?? base.title), description: typeof f['description'] === 'string' ? f['description'] : base.description, language: { code, dir: l.direction, name: l.nativeName }, originalPath: base.path, path: `/${code}/videos/${encodeURIComponent(v.slug)}`, machineAssisted: true, defaultSubtitle: code };
  }
  async page(code: string, key: string) {
    const l = await this.lang(code);
    const pages = await this.prisma.staticPage.findMany({ where: { key, status: 'PUBLISHED' } });
    for (const p of pages) {
      const r = await this.prisma.contentTranslation.findUnique({ where: { subjectType_subjectId_targetLang: { subjectType: 'PAGE', subjectId: p.id, targetLang: code } } });
      if (!r?.publishedFields) continue;
      const f = r.publishedFields as TFields;
      return { language: { code, dir: l.direction }, title: String(f['title'] ?? p.title), paragraphs: ((f['body'] as Para[] | undefined) ?? []).filter((x) => x.kind !== 'embed').map((x) => ({ kind: x.kind, text: x.text ?? '' })), originalPath: `/${p.language}/page/${p.key}` };
    }
    throw new NotFoundException();
  }

  // ── Subtitles (approved tracks of published videos) ──
  async subtitleTracks(videoId: string) {
    const rows = await this.prisma.subtitleTrack.findMany({ where: { videoId, status: 'APPROVED' }, orderBy: { language: 'asc' }, select: { id: true, language: true, label: true } });
    return rows.map((t) => ({ ...t, src: `/api/v1/public/subtitles/${t.id}.vtt` }));
  }
  async vtt(trackId: string) {
    const t = await this.prisma.subtitleTrack.findUnique({ where: { id: trackId }, include: { video: { select: { status: true } } } });
    if (!t || t.status !== 'APPROVED' || t.video.status !== 'PUBLISHED') throw new NotFoundException();
    return toWebVtt(t.cues as unknown as Cue[]);
  }
}
