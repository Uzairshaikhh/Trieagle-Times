import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { articleBodySchema, sanitizeArticleBody, slugify } from '@trieagle/validation';
import type { Language, Prisma } from '@trieagle/database';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { MediaService } from '../media/media.service.js';
import { PublicContentService } from '../public-site/public-content.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { STATIC_PAGE_KEYS, type GalleryDto, type GalleryItemDto, type GalleryUpdateDto, type SectionsDto, type SlotDto, type SlotUpdateDto, type StaticPageDto, type TopicDto } from './site-cms.dto.js';

/** Homepage curation, videos, photo galleries and static pages. Every change clears the public cache. */
@Injectable()
export class SiteCmsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly media: MediaService,
    private readonly site: PublicContentService,
  ) {}

  private changed(action: string, actor: AuthenticatedUser, entityType: string, entityId: string, metadata?: Prisma.InputJsonValue) {
    this.site.clearCache();
    return this.audit.log({ action, actorId: actor.id, entityType, entityId, metadata });
  }

  private checkWindow(startsAt?: Date | null, endsAt?: Date | null) {
    if (startsAt && endsAt && endsAt <= startsAt) throw new BadRequestException({ message: 'The end time must be after the start time', code: 'INVALID_WINDOW' });
  }

  // ── Homepage ────────────────────────────────────────────────
  async homepage(language: Language) {
    const [slots, sections, topics] = await Promise.all([
      this.prisma.homepageSlot.findMany({ where: { language }, orderBy: [{ zone: 'asc' }, { position: 'asc' }] }),
      this.prisma.homepageSection.findMany({ where: { language }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.trendingTopic.findMany({ where: { language }, orderBy: { sortOrder: 'asc' } }),
    ]);
    const arts = await this.prisma.article.findMany({ where: { id: { in: slots.map((s) => s.articleId) } }, select: { id: true, headline: true, status: true, publishedAt: true } });
    const now = new Date();
    return {
      slots: slots.map((s) => ({ ...s, article: arts.find((a) => a.id === s.articleId) ?? null, live: (!s.startsAt || s.startsAt <= now) && (!s.endsAt || s.endsAt > now) })),
      sections,
      topics,
    };
  }

  async addSlot(dto: SlotDto, actor: AuthenticatedUser) {
    this.checkWindow(dto.startsAt, dto.endsAt);
    const a = await this.prisma.article.findUnique({ where: { id: dto.articleId } });
    if (!a || a.language !== dto.language) throw new BadRequestException({ message: 'Choose a story in the same language', code: 'INVALID_ARTICLE' });
    if (!['PUBLISHED', 'SCHEDULED'].includes(a.status)) throw new BadRequestException({ message: 'Only published or scheduled stories can be placed on the homepage', code: 'NOT_PUBLISHED' });
    if (dto.editionId && !(await this.prisma.edition.findFirst({ where: { id: dto.editionId, publication: { language: dto.language } } })))
      throw new BadRequestException({ message: 'Edition not found for this language', code: 'INVALID_EDITION' });
    const slot = await this.prisma.homepageSlot.create({ data: { ...dto, editionId: dto.editionId ?? null, position: dto.position ?? 0, createdById: actor.id } });
    await this.changed('homepage.slot.add', actor, 'HomepageSlot', slot.id, { zone: slot.zone, articleId: slot.articleId });
    return slot;
  }

  async updateSlot(id: string, dto: SlotUpdateDto, actor: AuthenticatedUser) {
    const s = await this.prisma.homepageSlot.findUnique({ where: { id } });
    if (!s) throw new NotFoundException();
    this.checkWindow(dto.startsAt !== undefined ? dto.startsAt : s.startsAt, dto.endsAt !== undefined ? dto.endsAt : s.endsAt);
    const slot = await this.prisma.homepageSlot.update({ where: { id }, data: dto });
    await this.changed('homepage.slot.update', actor, 'HomepageSlot', id);
    return slot;
  }

  async removeSlot(id: string, actor: AuthenticatedUser) {
    await this.prisma.homepageSlot.delete({ where: { id } });
    await this.changed('homepage.slot.remove', actor, 'HomepageSlot', id);
  }

  /** Replaces the ordered section list for a language (order = array order). */
  async setSections(dto: SectionsDto, actor: AuthenticatedUser) {
    for (const s of dto.sections) {
      if (s.type === 'CATEGORY' && !s.categoryId) throw new BadRequestException({ message: 'Category sections need a category', code: 'CATEGORY_REQUIRED' });
      if (s.type === 'TAG' && !s.tagId) throw new BadRequestException({ message: 'Special-coverage sections need a tag', code: 'TAG_REQUIRED' });
    }
    const tagIds = dto.sections.map((s) => s.tagId).filter((x): x is string => Boolean(x));
    if (tagIds.length && (await this.prisma.tag.count({ where: { id: { in: tagIds }, language: dto.language } })) !== new Set(tagIds).size)
      throw new BadRequestException({ message: 'Tags must exist in the same language', code: 'INVALID_TAG' });
    await this.prisma.$transaction([
      this.prisma.homepageSection.deleteMany({ where: { language: dto.language } }),
      this.prisma.homepageSection.createMany({
        data: dto.sections.map((s, i) => ({ language: dto.language, type: s.type as never, categoryId: s.categoryId ?? null, tagId: s.tagId ?? null, title: s.title ?? null, layout: s.layout ?? 'lead-list', isVisible: s.isVisible, sortOrder: i * 10 })),
      }),
    ]);
    await this.changed('homepage.sections.update', actor, 'HomepageSection', dto.language, { count: dto.sections.length });
    return this.prisma.homepageSection.findMany({ where: { language: dto.language }, orderBy: { sortOrder: 'asc' } });
  }

  async addTopic(dto: TopicDto, actor: AuthenticatedUser) {
    this.checkWindow(dto.startsAt, dto.endsAt);
    if (dto.tagId && !(await this.prisma.tag.findFirst({ where: { id: dto.tagId, language: dto.language } }))) throw new BadRequestException({ message: 'Tag not found in this language', code: 'INVALID_TAG' });
    const t = await this.prisma.trendingTopic.create({ data: { ...dto, sortOrder: dto.sortOrder ?? 0 } });
    await this.changed('homepage.topic.add', actor, 'TrendingTopic', t.id, { label: t.label });
    return t;
  }
  async updateTopic(id: string, dto: Partial<TopicDto>, actor: AuthenticatedUser) {
    const t = await this.prisma.trendingTopic.update({ where: { id }, data: Object.fromEntries(Object.entries(dto).filter(([k, v]) => v !== undefined && k !== 'language')) });
    await this.changed('homepage.topic.update', actor, 'TrendingTopic', id);
    return t;
  }
  async removeTopic(id: string, actor: AuthenticatedUser) {
    await this.prisma.trendingTopic.delete({ where: { id } });
    await this.changed('homepage.topic.remove', actor, 'TrendingTopic', id);
  }

  // ── Videos ──────────────────────────────────────────────────
  private async uniqueSlug(model: 'video' | 'photoGallery', language: Language, title: string, excludeId?: string) {
    const base = slugify(title, 80) || 'item';
    for (let i = 1; ; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      const hit = model === 'video' ? await this.prisma.video.findUnique({ where: { language_slug: { language, slug } } }) : await this.prisma.photoGallery.findUnique({ where: { language_slug: { language, slug } } });
      if (!hit || hit.id === excludeId) return slug;
    }
  }

  private async checkImage(mediaId: string | null | undefined) {
    if (!mediaId) return;
    const m = await this.prisma.media.findUnique({ where: { id: mediaId } });
    if (!m || m.kind !== 'IMAGE' || m.scope !== 'LIBRARY') throw new BadRequestException({ message: 'Choose an image from the media library', code: 'INVALID_MEDIA' });
  }

  // ── Galleries ───────────────────────────────────────────────
  async listGalleries(language?: Language) {
    const gs = await this.prisma.photoGallery.findMany({ where: { language }, orderBy: { createdAt: 'desc' }, include: { _count: { select: { items: true } } }, take: 200 });
    return gs.map(({ _count, ...g }) => ({ ...g, itemCount: _count.items }));
  }

  async getGallery(id: string) {
    const g = await this.prisma.photoGallery.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
    if (!g) throw new NotFoundException();
    const media = await this.prisma.media.findMany({ where: { id: { in: g.items.map((i) => i.mediaId) } } });
    return { ...g, items: g.items.map((i) => ({ ...i, media: media.find((m) => m.id === i.mediaId) ? this.media.view(media.find((m) => m.id === i.mediaId)!) : null })) };
  }

  async createGallery(dto: GalleryDto, actor: AuthenticatedUser) {
    const g = await this.prisma.photoGallery.create({ data: { ...dto, slug: await this.uniqueSlug('photoGallery', dto.language, dto.title), createdById: actor.id } });
    await this.changed('gallery.create', actor, 'PhotoGallery', g.id, { title: g.title });
    return this.getGallery(g.id);
  }

  async updateGallery(id: string, dto: GalleryUpdateDto, actor: AuthenticatedUser) {
    await this.prisma.photoGallery.update({ where: { id }, data: Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) });
    await this.changed('gallery.update', actor, 'PhotoGallery', id);
    return this.getGallery(id);
  }

  async setGalleryItems(id: string, items: GalleryItemDto[], actor: AuthenticatedUser) {
    const g = await this.prisma.photoGallery.findUnique({ where: { id } });
    if (!g) throw new NotFoundException();
    const ids = [...new Set(items.map((i) => i.mediaId))];
    const ok = await this.prisma.media.count({ where: { id: { in: ids }, kind: 'IMAGE', scope: 'LIBRARY' } });
    if (ok !== ids.length) throw new BadRequestException({ message: 'Every item must be an image from the media library', code: 'INVALID_MEDIA' });
    await this.prisma.$transaction([
      this.prisma.photoGalleryItem.deleteMany({ where: { galleryId: id } }),
      this.prisma.photoGalleryItem.createMany({ data: items.map((i, n) => ({ galleryId: id, mediaId: i.mediaId, caption: i.caption ?? null, credit: i.credit ?? null, sortOrder: n })) }),
      this.prisma.photoGallery.update({ where: { id }, data: { coverMediaId: items[0]?.mediaId ?? null } }),
    ]);
    await this.changed('gallery.items', actor, 'PhotoGallery', id, { count: items.length });
    return this.getGallery(id);
  }

  async publishGallery(id: string, publish: boolean, actor: AuthenticatedUser) {
    const g = await this.prisma.photoGallery.findUnique({ where: { id }, include: { _count: { select: { items: true } } } });
    if (!g) throw new NotFoundException();
    if (publish && g._count.items < 2) throw new ConflictException({ message: 'Add at least two photos before publishing', code: 'TOO_FEW_PHOTOS' });
    if (publish) {
      const missingAlt = await this.prisma.media.count({ where: { id: { in: (await this.prisma.photoGalleryItem.findMany({ where: { galleryId: id } })).map((i) => i.mediaId) }, ...(g.language === 'hi' ? { altTextHi: null } : { altTextEn: null }) } });
      if (missingAlt) throw new ConflictException({ message: `${missingAlt} photo(s) need ${g.language === 'hi' ? 'Hindi' : 'English'} alt text in the media library`, code: 'ALT_TEXT' });
    }
    await this.prisma.photoGallery.update({ where: { id }, data: { status: publish ? 'PUBLISHED' : 'DRAFT', publishedAt: publish ? (g.publishedAt ?? new Date()) : g.publishedAt } });
    await this.changed(publish ? 'gallery.publish' : 'gallery.unpublish', actor, 'PhotoGallery', id);
    return this.getGallery(id);
  }

  async deleteGallery(id: string, actor: AuthenticatedUser) {
    await this.prisma.photoGallery.delete({ where: { id } });
    await this.changed('gallery.delete', actor, 'PhotoGallery', id);
  }

  // ── Static pages ────────────────────────────────────────────
  async pages() {
    const rows = await this.prisma.staticPage.findMany();
    return (['en', 'hi'] as const).flatMap((language) =>
      STATIC_PAGE_KEYS.map((key) => {
        const p = rows.find((r) => r.language === language && r.key === key);
        return { language, key, title: p?.title ?? null, status: p?.status ?? null, updatedAt: p?.updatedAt ?? null, body: p?.body ?? null };
      }),
    );
  }

  async savePage(language: Language, key: string, dto: StaticPageDto, actor: AuthenticatedUser) {
    if (!(STATIC_PAGE_KEYS as readonly string[]).includes(key)) throw new NotFoundException();
    const parsed = articleBodySchema.safeParse(dto.body);
    if (!parsed.success) throw new BadRequestException({ message: `Invalid page content: ${parsed.error.issues[0]?.message}`, code: 'INVALID_BODY' });
    const body = sanitizeArticleBody(parsed.data) as Prisma.InputJsonValue;
    const p = await this.prisma.staticPage.upsert({
      where: { language_key: { language, key } },
      update: { title: dto.title, body, status: dto.status, updatedById: actor.id },
      create: { language, key, title: dto.title, body, status: dto.status, updatedById: actor.id },
    });
    await this.changed('page.save', actor, 'StaticPage', p.id, { language, key, status: dto.status });
    return p;
  }
}
