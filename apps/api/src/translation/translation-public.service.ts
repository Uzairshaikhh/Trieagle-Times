import { createHash } from 'node:crypto';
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
  /** Normalised form used for matching: one space between words, trimmed. */
  static normalise(t: string) {
    return t.normalize('NFC').replace(/\s+/g, ' ').trim();
  }
  private pairCache = new Map<string, { at: number; ok: boolean }>();
  private async pairOk(code: string) {
    const c = this.pairCache.get(code);
    if (c && Date.now() - c.at < 60_000) return c.ok;
    const l = await this.prisma.siteLanguage.findUnique({ where: { code } });
    const p = await this.prisma.translationPair.findUnique({ where: { source_target: { source: 'en', target: code } } });
    const ok = Boolean(l?.websiteEnabled && !NATIVE.includes(code) && p?.enabled && p.verified);
    this.pairCache.set(code, { at: Date.now(), ok });
    return ok;
  }
  /**
   * Translations of page texts into a switched-on language. Texts not translated yet are queued
   * (the media worker translates them with the self-hosted engine) and returned as null.
   * Only texts containing Latin letters are accepted (that is what the English page shows); the
   * queue is capped so the public endpoint cannot be used to flood the engine.
   */
  async strings(code: string, texts: string[]) {
    if (!(await this.pairOk(code))) throw new NotFoundException();
    const items = texts.map((t) => TranslationPublicService.normalise(String(t ?? '')));
    const keyOf = (t: string) => createHash('sha1').update(t).digest('hex');
    const wanted = [...new Set(items.filter((t) => t.length >= 2 && /[A-Za-z]{2}/.test(t)))];
    const rows = wanted.length ? await this.prisma.stringTranslation.findMany({ where: { lang: code, hash: { in: wanted.map(keyOf) } }, select: { hash: true, text: true, status: true } }) : [];
    const byHash = new Map(rows.map((r) => [r.hash, r]));
    const missing = wanted.filter((t) => !byHash.has(keyOf(t)));
    let pending = rows.filter((r) => r.status === 'QUEUED').length;
    if (missing.length) {
      const queued = await this.prisma.stringTranslation.count({ where: { status: 'QUEUED' } });
      const room = Math.max(0, 20_000 - queued);
      const add = missing.slice(0, Math.min(room, 200));
      if (add.length) await this.prisma.stringTranslation.createMany({ data: add.map((t) => ({ lang: code, hash: keyOf(t), source: t })), skipDuplicates: true });
      pending += add.length;
    }
    return {
      items: items.map((t) => {
        const r = byHash.get(keyOf(t));
        if (r?.status !== 'DONE' || !r.text) return null;
        // The engine sometimes ends a menu word with a full stop ("घर." for "Home"): drop it when the original has none.
        return /[.!?।]$/.test(t) ? r.text : r.text.replace(/\s*[.।۔]+$/, '');
      }),
      pending,
    };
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
  /**
   * Stories for a translated language, newest first: each published story with its published
   * translation into this language, or — while it is still being translated — the original
   * (marked pending), so a switched-on language never shows empty pages.
   */
  private async articleRows(code: string, where: { sectionSlug?: string; q?: string }, take: number, skip = 0) {
    const arts = await this.prisma.article.findMany({
      where: { status: 'PUBLISHED', ...(where.sectionSlug ? { category: { slug: where.sectionSlug } } : {}) },
      include: { featuredMedia: true, category: true },
      orderBy: { publishedAt: 'desc' },
      take: where.q ? 400 : take,
      skip: where.q ? 0 : skip,
    });
    const tr = await this.prisma.contentTranslation.findMany({ where: { subjectType: 'ARTICLE', targetLang: code, subjectId: { in: arts.map((a) => a.id) }, publishedAt: { not: null } } });
    const byId = new Map(tr.filter((r) => r.publishedFields).map((r) => [r.subjectId, r]));
    let out = arts.map((a) => ({ a, r: byId.get(a.id) ?? null }));
    if (where.q) {
      const q = where.q.toLowerCase();
      out = out.filter(({ a, r }) => (r ? JSON.stringify(r.publishedFields) : `${a.headline} ${a.summary ?? ''}`).toLowerCase().includes(q));
    }
    return out.slice(0, take);
  }
  private card(code: string, sections: Map<string, { slug: string; name: string }>, x: { r: { publishedFields: unknown; publishedAt: Date | null } | null; a: { id: string; slug: string; language: 'en' | 'hi'; headline: string; summary: string | null; publishedAt: Date | null; featuredMedia: Parameters<PublicContentService['image']>[0]; category: { slug: string }; isBreaking: boolean; updatedAt: Date } }) {
    const f = (x.r?.publishedFields ?? null) as TFields | null;
    return {
      id: x.a.id,
      slug: x.a.slug,
      path: `/${code}/${x.a.category.slug}/${encodeURIComponent(x.a.slug)}`,
      language: f ? code : x.a.language,
      pending: !f,
      headline: f ? String(f['headline'] ?? '') : x.a.headline,
      summary: f ? (typeof f['summary'] === 'string' ? f['summary'] : null) : x.a.summary,
      section: sections.get(x.a.category.slug) ?? { slug: x.a.category.slug, name: x.a.category.slug },
      byline: null,
      image: this.content.image(x.a.featuredMedia, x.a.language),
      publishedAt: (x.r?.publishedAt ?? x.a.publishedAt)?.toISOString() ?? null,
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
        reviewed: Boolean(r.approvedById),
        pending: false,
        model: r.model,
        path: `/${code}/${a.category.slug}/${encodeURIComponent(a.slug)}`,
      };
    }
    // Not translated yet: show the original (marked pending) instead of a missing page.
    const a = await this.prisma.article.findFirst({ where: { slug, status: 'PUBLISHED' }, include: { featuredMedia: true, category: true }, orderBy: { publishedAt: 'desc' } });
    if (!a) throw new NotFoundException();
    const src = await translationSource(this.prisma, 'ARTICLE' as SubjectType, a.id);
    const f = (src?.fields ?? {}) as TFields;
    const sections = await this.sectionNames(code);
    const original = await this.content.article(a.language, a.slug).catch(() => null);
    return {
      language: { code: a.language, dir: 'ltr', name: a.language },
      id: a.id,
      headline: a.headline,
      subheadline: a.subheadline,
      summary: a.summary,
      seoTitle: a.seoTitle,
      seoDescription: a.seoDescription,
      caption: a.featuredCaption,
      paragraphs: ((f['body'] as Para[] | undefined) ?? []).filter((p) => p.kind !== 'embed').map((p) => ({ kind: p.kind, text: p.text ?? '' })),
      section: sections.get(a.category.slug) ?? { slug: a.category.slug, name: a.category.slug },
      image: this.content.image(a.featuredMedia, a.language),
      credit: a.featuredCredit,
      publishedAt: a.publishedAt?.toISOString() ?? null,
      originalPath: `/${a.language}/${a.category.slug}/${encodeURIComponent(a.slug)}`,
      originalLanguage: a.language,
      byline: original?.byline?.name ?? null,
      outdated: false,
      machineAssisted: false,
      reviewed: false,
      pending: true,
      model: null,
      path: `/${code}/${a.category.slug}/${encodeURIComponent(a.slug)}`,
    };
  }
  async video(code: string, slug: string) {
    const l = await this.lang(code);
    const r = (await this.prisma.contentTranslation.findMany({ where: { subjectType: 'VIDEO', targetLang: code, slug, publishedAt: { not: null } }, orderBy: { publishedAt: 'desc' } })).find((x) => x.publishedFields);
    const v = r ? await this.prisma.video.findUnique({ where: { id: r.subjectId } }) : await this.prisma.video.findFirst({ where: { slug, status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' } });
    if (!v || v.status !== 'PUBLISHED') throw new NotFoundException();
    const base = await this.content.videoOne(v.language, v.slug);
    const f = (r?.publishedFields ?? {}) as TFields;
    return { ...base, title: String(f['title'] ?? base.title), description: typeof f['description'] === 'string' ? f['description'] : base.description, language: { code, dir: l.direction, name: l.nativeName }, originalPath: base.path, path: `/${code}/videos/${encodeURIComponent(v.slug)}`, machineAssisted: Boolean(r), reviewed: Boolean(r?.approvedById), pending: !r, defaultSubtitle: code };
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
