import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { slugify } from '@trieagle/validation';
import type { Prisma } from '@trieagle/database';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { paginate } from '../common/dto/pagination.dto.js';
import { suggestTopics } from './topic-suggest.js';
import type { CreateTopicDto, CreateCategoryDto, CreateSubcategoryDto, CreateTagDto, TagQueryDto, UpdateCategoryDto, UpdateSubcategoryDto, UpdateTagDto } from './dto/taxonomy.dto.js';

const LANGS = ['en', 'hi'] as const;

@Injectable()
export class TaxonomyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ── Categories ──────────────────────────────────────────────
  async categories() {
    const rows = await this.prisma.category.findMany({
      orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
      include: {
        translations: true,
        subcategories: { orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }], include: { translations: true, _count: { select: { articles: true } } } },
        _count: { select: { articles: true } },
      },
    });
    const names = (t: { language: string; name: string; description?: string | null }[]) => ({
      name: Object.fromEntries(t.map((x) => [x.language, x.name])) as { en?: string; hi?: string },
      description: Object.fromEntries(t.map((x) => [x.language, x.description ?? null])) as { en?: string | null; hi?: string | null },
    });
    return rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      sortOrder: c.sortOrder,
      isActive: c.isActive,
      articleCount: c._count.articles,
      ...names(c.translations),
      subcategories: c.subcategories.map((s) => ({ id: s.id, slug: s.slug, sortOrder: s.sortOrder, isActive: s.isActive, articleCount: s._count.articles, name: names(s.translations).name })),
    }));
  }

  async createCategory(dto: CreateCategoryDto, actor: AuthenticatedUser) {
    const c = await this.prisma.category.create({
      data: {
        slug: dto.slug,
        sortOrder: dto.sortOrder ?? 0,
        translations: { create: LANGS.map((l) => ({ language: l, name: dto.name[l], description: dto.description?.[l] || null })) },
      },
    });
    await this.audit.log({ action: 'category.create', actorId: actor.id, entityType: 'Category', entityId: c.id, metadata: { slug: c.slug } });
    return c;
  }

  async updateCategory(id: string, dto: UpdateCategoryDto, actor: AuthenticatedUser) {
    await this.prisma.category.findUniqueOrThrow({ where: { id } });
    await this.prisma.$transaction(async (tx) => {
      await tx.category.update({ where: { id }, data: { sortOrder: dto.sortOrder, isActive: dto.isActive } });
      for (const l of LANGS) {
        if (!dto.name && !dto.description) break;
        const existing = await tx.categoryTranslation.findUnique({ where: { categoryId_language: { categoryId: id, language: l } } });
        const name = dto.name?.[l] ?? existing?.name;
        if (!name) throw new BadRequestException({ message: `Missing ${l} name`, code: 'NAME_REQUIRED' });
        const description = dto.description ? dto.description[l] || null : existing?.description;
        await tx.categoryTranslation.upsert({
          where: { categoryId_language: { categoryId: id, language: l } },
          update: { name, description },
          create: { categoryId: id, language: l, name, description },
        });
      }
    });
    await this.audit.log({ action: 'category.update', actorId: actor.id, entityType: 'Category', entityId: id, metadata: dto as unknown as Prisma.InputJsonValue });
    return (await this.categories()).find((c) => c.id === id);
  }

  async deleteCategory(id: string, actor: AuthenticatedUser) {
    const used = await this.prisma.article.count({ where: { categoryId: id } });
    if (used) throw new ConflictException({ message: `${used} articles use this category. Deactivate it instead.`, code: 'CATEGORY_IN_USE' });
    await this.prisma.category.delete({ where: { id } });
    await this.audit.log({ action: 'category.delete', actorId: actor.id, entityType: 'Category', entityId: id });
  }

  async createSubcategory(categoryId: string, dto: CreateSubcategoryDto, actor: AuthenticatedUser) {
    await this.prisma.category.findUniqueOrThrow({ where: { id: categoryId } });
    const s = await this.prisma.subcategory.create({
      data: { categoryId, slug: dto.slug, sortOrder: dto.sortOrder ?? 0, translations: { create: LANGS.map((l) => ({ language: l, name: dto.name[l] })) } },
    });
    await this.audit.log({ action: 'subcategory.create', actorId: actor.id, entityType: 'Subcategory', entityId: s.id, metadata: { categoryId, slug: s.slug } });
    return s;
  }

  async updateSubcategory(id: string, dto: UpdateSubcategoryDto, actor: AuthenticatedUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.subcategory.update({ where: { id }, data: { sortOrder: dto.sortOrder, isActive: dto.isActive } });
      if (dto.name)
        for (const l of LANGS)
          await tx.subcategoryTranslation.upsert({
            where: { subcategoryId_language: { subcategoryId: id, language: l } },
            update: { name: dto.name[l] },
            create: { subcategoryId: id, language: l, name: dto.name[l] },
          });
    });
    await this.audit.log({ action: 'subcategory.update', actorId: actor.id, entityType: 'Subcategory', entityId: id });
  }

  async deleteSubcategory(id: string, actor: AuthenticatedUser) {
    const used = await this.prisma.article.count({ where: { subcategoryId: id } });
    if (used) throw new ConflictException({ message: `${used} articles use this subcategory. Deactivate it instead.`, code: 'SUBCATEGORY_IN_USE' });
    await this.prisma.subcategory.delete({ where: { id } });
    await this.audit.log({ action: 'subcategory.delete', actorId: actor.id, entityType: 'Subcategory', entityId: id });
  }

  // ── Tags (language-specific) ───────────────────────────────
  async tags(q: TagQueryDto) {
    const where: Prisma.TagWhereInput = { language: q.language, ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.tag.findMany({ where, orderBy: { name: 'asc' }, include: { _count: { select: { articles: true } } }, ...paginate(q) }),
      this.prisma.tag.count({ where }),
    ]);
    return { items: items.map(({ _count, ...t }) => ({ ...t, articleCount: _count.articles })), total, page: q.page, pageSize: q.pageSize };
  }

  async createTag(dto: CreateTagDto, actor: AuthenticatedUser) {
    const slug = slugify(dto.name, 60);
    if (!slug) throw new BadRequestException({ message: 'Tag name must contain letters or numbers', code: 'INVALID_TAG' });
    const existing = await this.prisma.tag.findUnique({ where: { language_slug: { language: dto.language, slug } } });
    if (existing) return existing;
    const tag = await this.prisma.tag.create({ data: { language: dto.language, slug, name: dto.name } });
    await this.audit.log({ action: 'tag.create', actorId: actor.id, entityType: 'Tag', entityId: tag.id, metadata: { name: tag.name, language: tag.language } });
    return tag;
  }

  async updateTag(id: string, dto: UpdateTagDto, actor: AuthenticatedUser) {
    const tag = await this.prisma.tag.findUnique({ where: { id } });
    if (!tag) throw new NotFoundException();
    const updated = await this.prisma.tag.update({ where: { id }, data: { name: dto.name, slug: slugify(dto.name, 60) } });
    await this.audit.log({ action: 'tag.update', actorId: actor.id, entityType: 'Tag', entityId: id, metadata: { from: tag.name, to: updated.name } });
    return updated;
  }

  // ── Topic pages (case / brand / bill timelines) ───────────────
  /** Names running through 2+ published English stories that have no topic page yet. */
  async topicSuggestions() {
    const [rows, tags] = await Promise.all([
      this.prisma.article.findMany({ where: { language: 'en', status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' }, take: 3000, select: { id: true, headline: true, summary: true, bodyText: true, publishedAt: true } }),
      this.prisma.tag.findMany({ where: { language: 'en' }, select: { name: true, slug: true } }),
    ]);
    const exclude = new Set(tags.flatMap((t) => [t.name.toLowerCase(), t.slug.replace(/-/g, ' ')]));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return suggestTopics(rows.map((r) => ({ id: r.id, headline: r.headline, text: [r.summary, (r.bodyText ?? '').slice(0, 2500)].filter(Boolean).join('\n') })), { exclude }).map((t) => ({
      name: t.name,
      stories: t.ids.map((id) => byId.get(id)!).sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0)).map((a) => ({ id: a.id, headline: a.headline, publishedAt: a.publishedAt })),
    }));
  }

  /**
   * Creates (or reuses) the topic tag and puts it on the chosen English stories and their Hindi
   * versions, so /en/topic/… and /hi/topic/… list the whole case. Remove it any time by deleting
   * the tag (Tags page): the stories themselves are untouched.
   */
  async createTopic(dto: CreateTopicDto, actor: AuthenticatedUser) {
    const slug = slugify(dto.name, 60);
    if (!slug) throw new BadRequestException({ message: 'Topic name must contain letters or numbers', code: 'INVALID_TAG' });
    const en = await this.prisma.article.findMany({ where: { id: { in: dto.articleIds }, language: 'en' }, select: { id: true, storyGroupId: true } });
    if (!en.length) throw new BadRequestException({ message: 'Choose at least one English story', code: 'NO_STORIES' });
    const groups = en.map((a) => a.storyGroupId).filter((g): g is string => Boolean(g));
    const hi = groups.length ? await this.prisma.article.findMany({ where: { language: 'hi', storyGroupId: { in: groups } }, select: { id: true } }) : [];
    const tagFor = async (language: 'en' | 'hi') =>
      (await this.prisma.tag.findUnique({ where: { language_slug: { language, slug } } })) ?? (await this.prisma.tag.create({ data: { language, slug, name: dto.name } }));
    const tEn = await tagFor('en');
    await this.prisma.articleTag.createMany({ data: en.map((a) => ({ articleId: a.id, tagId: tEn.id })), skipDuplicates: true });
    let tHi: { id: string } | null = null;
    if (hi.length) {
      tHi = await tagFor('hi');
      await this.prisma.articleTag.createMany({ data: hi.map((a) => ({ articleId: a.id, tagId: tHi!.id })), skipDuplicates: true });
    }
    await this.audit.log({ action: 'topic.create', actorId: actor.id, entityType: 'Tag', entityId: tEn.id, metadata: { name: dto.name, english: en.length, hindi: hi.length, hindiTagId: tHi?.id ?? null } });
    return { slug, english: en.length, hindi: hi.length, paths: { en: `/en/topic/${slug}`, hi: hi.length ? `/hi/topic/${slug}` : null } };
  }

  async deleteTag(id: string, actor: AuthenticatedUser) {
    await this.prisma.tag.delete({ where: { id } }); // article links cascade
    await this.audit.log({ action: 'tag.delete', actorId: actor.id, entityType: 'Tag', entityId: id });
  }
}
