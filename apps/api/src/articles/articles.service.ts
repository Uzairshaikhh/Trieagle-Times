import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  TRANSITIONS,
  availableActions,
  canEditArticle,
  canReadArticle,
  checkTransition,
  sameJson,
  type ArticleAction,
  type ArticleStatusKey,
} from '@trieagle/shared';
import { EMPTY_BODY, articleBodySchema, bodyToPlainText, countWords, sanitizeArticleBody, slugSchema, slugify } from '@trieagle/validation';
import type { Prisma } from '@trieagle/database';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { MediaService } from '../media/media.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { paginate } from '../common/dto/pagination.dto.js';
import { publishBlockers } from './publish-checks.js';
import { buildIndex } from './similar.js';
import type { ArticleQueryDto, SimilarQueryDto, CorrectionDto, CreateArticleDto, TransitionDto, UpdateArticleDto } from './dto/article.dto.js';

const DETAIL_INCLUDE = {
  category: { include: { translations: true } },
  subcategory: { include: { translations: true } },
  reporter: { select: { id: true, displayNameEn: true, displayNameHi: true, slug: true } },
  author: { select: { id: true, displayName: true } },
  editor: { select: { id: true, displayName: true } },
  featuredMedia: true,
  tags: { include: { tag: true } },
  editions: { include: { edition: { select: { id: true, name: true, slug: true } } } },
  related: { include: { related: { select: { id: true, headline: true, status: true, language: true } } }, orderBy: { sortOrder: 'asc' } },
  corrections: { orderBy: { createdAt: 'desc' } },
  storyGroup: { include: { articles: { select: { id: true, language: true, headline: true, status: true } } } },
  places: { include: { subcategory: { include: { translations: true, category: { select: { slug: true } } } } } },
  photos: { include: { media: true }, orderBy: { sortOrder: 'asc' } },
  _count: { select: { versions: true } },
} satisfies Prisma.ArticleInclude;

type ArticleDetail = Prisma.ArticleGetPayload<{ include: typeof DETAIL_INCLUDE }>;

/** Fields captured in every version snapshot (the editorial content, not workflow state). */
const SNAPSHOT_FIELDS = [
  'headline',
  'subheadline',
  'summary',
  'body',
  'slug',
  'featuredMediaId',
  'featuredCaption',
  'featuredCredit',
  'reporterId',
  'categoryId',
  'subcategoryId',
  'seoTitle',
  'seoDescription',
  'isBreaking',
  'isFeatured',
  'isSponsored',
  'sponsorLabel',
  'incidentDate',
] as const;

const NOTIFY_ON: Partial<Record<ArticleAction, { author?: string; reviewers?: string }>> = {
  submit: { reviewers: 'A story was submitted for review' },
  return: { author: 'Your story was returned for revision' },
  reject: { author: 'Your story was rejected' },
  approve: { author: 'Your story was approved' },
  schedule: { author: 'Your story was scheduled' },
  publish: { author: 'Your story was published' },
  unpublish: { author: 'Your story was unpublished' },
};

@Injectable()
export class ArticlesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly media: MediaService,
  ) {}

  // ── Possible repeats ────────────────────────────────────────
  private similarCache = new Map<string, { at: number; ix: ReturnType<typeof buildIndex>; rows: { id: string; headline: string; status: string; authorId: string; publishedAt: Date | null; slug: string; category: { slug: string } }[] }>();

  /**
   * Stories that may already cover the same incident (see similar.ts). Scores: 0.45 and above
   * "likely the same story", 0.30–0.45 "similar — check". Calibrated on the live archive
   * (30 Dec 2026): known repeats scored 0.41–0.72, different stories on one theme under 0.40.
   * Reporters (read_own) are only shown published stories and their own drafts.
   */
  async similar(dto: SimilarQueryDto, user: AuthenticatedUser) {
    const language = dto.language ?? 'en';
    let c = this.similarCache.get(language);
    if (!c || Date.now() - c.at > 60_000) {
      const rows = await this.prisma.article.findMany({
        where: { language, status: { notIn: ['REJECTED'] } },
        orderBy: { updatedAt: 'desc' },
        take: 4000,
        select: { id: true, headline: true, subheadline: true, summary: true, bodyText: true, status: true, authorId: true, publishedAt: true, slug: true, category: { select: { slug: true } } },
      });
      const ix = buildIndex(rows.map((r) => ({ id: r.id, headline: r.headline, text: [r.subheadline, r.summary, (r.bodyText ?? '').slice(0, 1500)].filter(Boolean).join('\n') })));
      c = { at: Date.now(), ix, rows: rows.map(({ id, headline, status, authorId, publishedAt, slug, category }) => ({ id, headline, status, authorId, publishedAt, slug, category })) };
      this.similarCache.set(language, c);
    }
    const all = user.permissions.has('articles.read');
    const byId = new Map(c.rows.map((r) => [r.id, r]));
    const visible = new Set(c.rows.filter((r) => all || r.status === 'PUBLISHED' || r.authorId === user.id).map((r) => r.id));
    return dto.items.map((it) =>
      c!.ix
        .match(it.headline, (it.text ?? '').slice(0, 3000), { exclude: it.excludeId ? [it.excludeId] : [], limit: 12, min: 0.3 })
        .filter((m) => visible.has(m.id))
        .slice(0, 3)
        .map((m) => {
          const r = byId.get(m.id)!;
          return { id: r.id, headline: r.headline, status: r.status, publishedAt: r.publishedAt, url: r.status === 'PUBLISHED' ? `/${language}/${r.category.slug}/${r.slug}` : null, score: m.score, level: m.score >= 0.45 ? 'likely' : 'similar', shared: m.shared };
        }),
    );
  }

  // ── Helpers ─────────────────────────────────────────────────
  private async uniqueSlug(language: 'en' | 'hi', base: string, excludeId?: string) {
    const root = slugify(base) || 'story';
    for (let i = 1; i < 500; i++) {
      const slug = i === 1 ? root : `${root}-${i}`;
      const hit = await this.prisma.article.findUnique({ where: { language_slug: { language, slug } }, select: { id: true } });
      if (!hit || hit.id === excludeId) return slug;
    }
    throw new ConflictException({ message: 'Could not allocate a unique slug', code: 'SLUG_EXHAUSTED' });
  }

  private snapshot(a: Record<string, unknown>, tagIds: string[]) {
    return { ...Object.fromEntries(SNAPSHOT_FIELDS.map((f) => [f, a[f] ?? null])), tagIds } as Prisma.InputJsonValue;
  }

  private async load(id: string): Promise<ArticleDetail> {
    const a = await this.prisma.article.findUnique({ where: { id }, include: DETAIL_INCLUDE });
    if (!a) throw new NotFoundException();
    return a;
  }

  private assertCanRead(a: { status: string; authorId: string }, user: AuthenticatedUser) {
    // Respond 404, not 403, so reporters cannot probe for other people's stories.
    if (!canReadArticle({ status: a.status as ArticleStatusKey, authorId: a.authorId }, user)) throw new NotFoundException();
  }

  private blockers(a: ArticleDetail) {
    return publishBlockers({
      language: a.language,
      headline: a.headline,
      summary: a.summary,
      bodyText: a.bodyText,
      categoryActive: a.category.isActive,
      isSponsored: a.isSponsored,
      sponsorLabel: a.sponsorLabel,
      featuredMedia: a.featuredMedia,
      aiPending: (a.aiExpansion as { status?: string } | null)?.status === 'PENDING_APPROVAL',
    });
  }

  private async present(a: ArticleDetail, user: AuthenticatedUser) {
    const policy = await this.settings.editorialPolicy();
    const wf = { status: a.status as ArticleStatusKey, authorId: a.authorId };
    const { featuredMedia, tags, editions, related, _count, places, photos, ...rest } = a;
    return {
      ...rest,
      incidentDate: a.incidentDate ? a.incidentDate.toISOString().slice(0, 10) : null,
      photos: photos.map((p) => ({ mediaId: p.mediaId, caption: p.caption, media: this.media.view(p.media) })),
      // States and cities the story was filed under automatically (from its text).
      places: places.map((p) => ({ kind: p.subcategory.category.slug, slug: p.subcategory.slug, name: p.subcategory.translations.find((t) => t.language === 'en')?.name ?? p.subcategory.slug })),
      featuredMedia: featuredMedia ? this.media.view(featuredMedia) : null,
      tags: tags.map((t) => t.tag),
      editions: editions.map((e) => e.edition),
      related: related.map((r) => r.related),
      versionCount: _count.versions,
      permissions: {
        canEdit: canEditArticle(wf, user),
        actions: availableActions(wf, user, policy).map((action) => ({
          action,
          label: TRANSITIONS[action].label,
          commentRequired: Boolean(TRANSITIONS[action].commentRequired),
        })),
        canCorrect: a.status === 'PUBLISHED' && user.permissions.has('articles.correct'),
        canDelete: user.permissions.has('roles.manage') || (user.permissions.has('articles.delete') && ['DRAFT', 'REJECTED'].includes(a.status) && !a.firstPublishedAt),
      },
      publishBlockers: this.blockers(a),
      policy,
    };
  }

  // ── Queries ─────────────────────────────────────────────────
  async list(q: ArticleQueryDto, user: AuthenticatedUser) {
    const onlyOwn = q.mine || !user.permissions.has('articles.read');
    const where: Prisma.ArticleWhereInput = {
      status: q.status,
      language: q.language,
      categoryId: q.categoryId,
      reporterId: q.reporterId,
      authorId: onlyOwn ? user.id : undefined,
      ...(q.q
        ? { OR: [{ headline: { contains: q.q, mode: 'insensitive' } }, { slug: { contains: q.q.toLowerCase() } }, { summary: { contains: q.q, mode: 'insensitive' } }] }
        : {}),
      // Date filter, whole days in India time (from and to inclusive).
      ...(q.from || q.to
        ? {
            [q.dateField === 'created' ? 'createdAt' : q.dateField === 'updated' ? 'updatedAt' : 'publishedAt']: {
              ...(q.from ? { gte: new Date(`${q.from}T00:00:00+05:30`) } : {}),
              ...(q.to ? { lt: new Date(new Date(`${q.to}T00:00:00+05:30`).getTime() + 86_400_000) } : {}),
            },
          }
        : {}),
    };
    const orderBy: Prisma.ArticleOrderByWithRelationInput =
      q.sort === 'published' ? { publishedAt: { sort: 'desc', nulls: 'last' } } : q.sort === 'created' ? { createdAt: 'desc' } : { updatedAt: 'desc' };
    const [items, total, counts] = await Promise.all([
      this.prisma.article.findMany({
        where,
        orderBy,
        ...paginate(q),
        select: {
          id: true,
          language: true,
          status: true,
          headline: true,
          slug: true,
          wordCount: true,
          isBreaking: true,
          isSponsored: true,
          updatedAt: true,
          publishedAt: true,
          scheduledFor: true,
          version: true,
          category: { select: { slug: true, translations: true } },
          author: { select: { id: true, displayName: true } },
          reporter: { select: { displayNameEn: true, displayNameHi: true } },
        },
      }),
      this.prisma.article.count({ where }),
      this.prisma.article.groupBy({ by: ['status'], where: { ...where, status: undefined }, _count: { _all: true } }),
    ]);
    return {
      items,
      total,
      page: q.page,
      pageSize: q.pageSize,
      statusCounts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
    };
  }

  async get(id: string, user: AuthenticatedUser) {
    const a = await this.load(id);
    this.assertCanRead(a, user);
    return this.present(a, user);
  }

  // ── Create ──────────────────────────────────────────────────
  async create(dto: CreateArticleDto, user: AuthenticatedUser) {
    const category = await this.prisma.category.findUnique({ where: { id: dto.categoryId } });
    if (!category?.isActive) throw new BadRequestException({ message: 'Choose an active category', code: 'INVALID_CATEGORY' });

    let storyGroupId: string | undefined;
    if (dto.counterpartOf) {
      const other = await this.prisma.article.findUnique({ where: { id: dto.counterpartOf } });
      if (!other) throw new BadRequestException({ message: 'Counterpart article not found', code: 'COUNTERPART_NOT_FOUND' });
      this.assertCanRead(other, user);
      if (other.language === dto.language)
        throw new BadRequestException({ message: 'A counterpart must be in the other language', code: 'COUNTERPART_SAME_LANGUAGE' });
      storyGroupId = other.storyGroupId ?? (await this.prisma.storyGroup.create({ data: {} })).id;
      if (!other.storyGroupId) await this.prisma.article.update({ where: { id: other.id }, data: { storyGroupId } });
      const taken = await this.prisma.article.count({ where: { storyGroupId, language: dto.language } });
      if (taken) throw new ConflictException({ message: `This story already has a ${dto.language === 'hi' ? 'Hindi' : 'English'} version`, code: 'COUNTERPART_EXISTS' });
    }

    const reporterId = dto.reporterId ?? (await this.prisma.reporter.findUnique({ where: { userId: user.id } }))?.id ?? null;
    const slug = await this.uniqueSlug(dto.language, dto.headline);
    const article = await this.prisma.$transaction(async (tx) => {
      const a = await tx.article.create({
        data: {
          language: dto.language,
          headline: dto.headline,
          slug,
          body: EMPTY_BODY as Prisma.InputJsonValue,
          categoryId: dto.categoryId,
          reporterId,
          authorId: user.id,
          storyGroupId,
        },
      });
      await tx.articleVersion.create({ data: { articleId: a.id, version: 1, snapshot: this.snapshot(a, []), changeSummary: 'Created', createdById: user.id } });
      await tx.articleWorkflowEvent.create({ data: { articleId: a.id, fromStatus: null, toStatus: 'DRAFT', actorId: user.id } });
      return a;
    });
    await this.audit.log({ action: 'article.create', actorId: user.id, entityType: 'Article', entityId: article.id, metadata: { language: article.language } });
    return this.get(article.id, user);
  }

  /** A new draft copy (text, section, tags, editions, photo), credited to the person duplicating it. */
  async duplicate(id: string, user: AuthenticatedUser) {
    const src = await this.prisma.article.findUnique({ where: { id }, include: { tags: true, editions: true } });
    if (!src) throw new NotFoundException();
    this.assertCanRead(src, user);
    const headline = `${src.language === 'hi' ? 'प्रति:' : 'Copy of'} ${src.headline}`.slice(0, 300);
    const slug = await this.uniqueSlug(src.language, headline);
    const copy = await this.prisma.$transaction(async (tx) => {
      const a = await tx.article.create({
        data: {
          language: src.language, headline, slug, subheadline: src.subheadline, summary: src.summary, body: src.body as Prisma.InputJsonValue, bodyText: src.bodyText, wordCount: src.wordCount,
          featuredMediaId: src.featuredMediaId, featuredCaption: src.featuredCaption, featuredCredit: src.featuredCredit, reporterId: src.reporterId, categoryId: src.categoryId, subcategoryId: src.subcategoryId,
          seoTitle: src.seoTitle, seoDescription: src.seoDescription, isSponsored: src.isSponsored, sponsorLabel: src.sponsorLabel, authorId: user.id,
          tags: { create: src.tags.map((t) => ({ tagId: t.tagId })) },
          editions: { create: src.editions.map((e) => ({ editionId: e.editionId })) },
        },
        include: { tags: true },
      });
      await tx.articleVersion.create({ data: { articleId: a.id, version: 1, snapshot: this.snapshot(a, a.tags.map((t) => t.tagId)), changeSummary: `Duplicated from “${src.headline}”`, createdById: user.id } });
      await tx.articleWorkflowEvent.create({ data: { articleId: a.id, fromStatus: null, toStatus: 'DRAFT', actorId: user.id } });
      return a;
    });
    await this.audit.log({ action: 'article.duplicate', actorId: user.id, entityType: 'Article', entityId: copy.id, metadata: { from: id } });
    return this.get(copy.id, user);
  }

  /** Paragraph-level comparison of two saved versions (headline, summary and body). */
  async compare(id: string, from: number, to: number, user: AuthenticatedUser) {
    const a = await this.prisma.article.findUnique({ where: { id }, select: { status: true, authorId: true } });
    if (!a) throw new NotFoundException();
    this.assertCanRead(a, user);
    const [x, y] = await Promise.all([from, to].map((v) => this.prisma.articleVersion.findUnique({ where: { articleId_version: { articleId: id, version: v } } })));
    if (!x || !y) throw new NotFoundException({ message: 'Version not found', code: 'VERSION_NOT_FOUND' });
    const sx = x.snapshot as Record<string, unknown>;
    const sy = y.snapshot as Record<string, unknown>;
    const paras = (snap: Record<string, unknown>) => bodyToPlainText(snap['body']).split(/\n{2,}/).map((t) => t.trim()).filter(Boolean);
    const A = paras(sx);
    const Bp = paras(sy);
    // Longest-common-subsequence diff over paragraphs.
    const L = Array.from({ length: A.length + 1 }, () => new Array<number>(Bp.length + 1).fill(0));
    for (let i = A.length - 1; i >= 0; i--) for (let j = Bp.length - 1; j >= 0; j--) L[i]![j] = A[i] === Bp[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
    const body: { op: 'same' | 'added' | 'removed'; text: string }[] = [];
    let i = 0;
    let j = 0;
    while (i < A.length || j < Bp.length) {
      if (i < A.length && j < Bp.length && A[i] === Bp[j]) body.push({ op: 'same', text: A[i++]! }), j++;
      else if (j < Bp.length && (i >= A.length || L[i]![j + 1]! >= L[i + 1]![j]!)) body.push({ op: 'added', text: Bp[j++]! });
      else body.push({ op: 'removed', text: A[i++]! });
    }
    const field = (k: string) => ({ from: (sx[k] as string | null) ?? null, to: (sy[k] as string | null) ?? null, changed: (sx[k] ?? null) !== (sy[k] ?? null) });
    return { from: { version: from, at: x.createdAt, summary: x.changeSummary }, to: { version: to, at: y.createdAt, summary: y.changeSummary }, headline: field('headline'), subheadline: field('subheadline'), summary: field('summary'), body };
  }

  // ── Update (content) ────────────────────────────────────────
  async update(id: string, dto: UpdateArticleDto, user: AuthenticatedUser) {
    const a = await this.load(id);
    this.assertCanRead(a, user);
    if (!canEditArticle({ status: a.status as ArticleStatusKey, authorId: a.authorId }, user))
      throw new ForbiddenException({ message: `You cannot edit this article while it is ${a.status.replace(/_/g, ' ').toLowerCase()}`, code: 'NOT_EDITABLE' });
    if (dto.expectedVersion !== a.version)
      throw new ConflictException({ message: 'Someone else saved this article after you opened it. Reload to see their changes.', code: 'VERSION_CONFLICT', details: { currentVersion: a.version } });

    const data: Prisma.ArticleUncheckedUpdateInput = {};
    const { expectedVersion: _v, tagIds, editionIds, relatedIds, changeSummary, body, slug, photos, incidentDate, ...fields } = dto;
    // class-transformer leaves absent properties as keys holding `undefined`; drop them so
    // only fields the client actually sent are compared, saved and reported as changed.
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) (data as Record<string, unknown>)[k] = v;

    if (body !== undefined) {
      const parsed = articleBodySchema.safeParse(body);
      if (!parsed.success) throw new BadRequestException({ message: `Invalid article body: ${parsed.error.issues[0]?.message}`, code: 'INVALID_BODY' });
      // Store the canonical form only: allow-listed properties, link marks reduced to href.
      const clean = sanitizeArticleBody(parsed.data);
      const text = bodyToPlainText(clean);
      Object.assign(data, { body: clean as Prisma.InputJsonValue, bodyText: text, wordCount: countWords(text) });
    }
    if (incidentDate !== undefined) {
      if (incidentDate === null) data.incidentDate = null;
      else {
        const d = new Date(`${incidentDate}T00:00:00Z`);
        const tomorrowIst = new Date(Date.now() + 330 * 60_000 + 86_400_000).toISOString().slice(0, 10);
        if (isNaN(+d) || incidentDate > tomorrowIst) throw new BadRequestException({ message: 'The incident date must be a real date, not in the future', code: 'INVALID_DATE' });
        data.incidentDate = d;
      }
    }
    if (photos !== undefined) {
      const ids = photos.map((p) => p.mediaId);
      if (new Set(ids).size !== ids.length) throw new BadRequestException({ message: 'The same photo is listed twice', code: 'DUPLICATE_PHOTO' });
      const ok = ids.length ? await this.prisma.media.count({ where: { id: { in: ids }, kind: 'IMAGE', scope: 'LIBRARY', scanStatus: { not: 'INFECTED' } } }) : 0;
      if (ok !== ids.length) throw new BadRequestException({ message: 'Photos must be images from the media library', code: 'INVALID_MEDIA' });
    }
    if (slug !== undefined && slug !== a.slug) {
      if (a.firstPublishedAt) throw new BadRequestException({ message: 'The URL of a published article cannot change', code: 'SLUG_LOCKED' });
      const norm = slug.normalize('NFC');
      if (!slugSchema.safeParse(norm).success) throw new BadRequestException({ message: 'Invalid slug', code: 'INVALID_SLUG' });
      if ((await this.uniqueSlug(a.language, norm, a.id)) !== norm) throw new ConflictException({ message: 'Slug already in use', code: 'SLUG_TAKEN' });
      data.slug = norm;
    }
    const categoryId = dto.categoryId ?? a.categoryId;
    if (dto.categoryId) {
      const c = await this.prisma.category.findUnique({ where: { id: dto.categoryId } });
      if (!c?.isActive) throw new BadRequestException({ message: 'Choose an active category', code: 'INVALID_CATEGORY' });
      // Changing section clears a subsection that belonged to the old one.
      if (dto.categoryId !== a.categoryId && dto.subcategoryId === undefined && a.subcategoryId) data.subcategoryId = null;
    }
    if (dto.subcategoryId) {
      const s = await this.prisma.subcategory.findUnique({ where: { id: dto.subcategoryId } });
      if (!s || s.categoryId !== categoryId) throw new BadRequestException({ message: 'Subcategory does not belong to the category', code: 'INVALID_SUBCATEGORY' });
    }
    if (dto.featuredMediaId) {
      const m = await this.prisma.media.findUnique({ where: { id: dto.featuredMediaId } });
      if (!m || m.kind !== 'IMAGE' || m.scope !== 'LIBRARY') throw new BadRequestException({ message: 'Featured media must be an image from the library', code: 'INVALID_MEDIA' });
    }
    if (dto.reporterId) {
      const r = await this.prisma.reporter.findUnique({ where: { id: dto.reporterId } });
      if (!r?.isActive) throw new BadRequestException({ message: 'Unknown or inactive reporter', code: 'INVALID_REPORTER' });
    }
    if (tagIds?.length) {
      const n = await this.prisma.tag.count({ where: { id: { in: tagIds }, language: a.language } });
      if (n !== tagIds.length) throw new BadRequestException({ message: 'Tags must exist and match the article language', code: 'INVALID_TAGS' });
    }
    if (relatedIds?.length) {
      if (relatedIds.includes(a.id)) throw new BadRequestException({ message: 'An article cannot be related to itself', code: 'INVALID_RELATED' });
      const n = await this.prisma.article.count({ where: { id: { in: relatedIds }, language: a.language } });
      if (n !== relatedIds.length) throw new BadRequestException({ message: 'Related articles must exist in the same language', code: 'INVALID_RELATED' });
    }
    if (editionIds?.length) {
      const n = await this.prisma.edition.count({ where: { id: { in: editionIds }, publication: { language: a.language } } });
      if (n !== editionIds.length) throw new BadRequestException({ message: 'Editions must belong to a publication in the article language', code: 'INVALID_EDITIONS' });
    }

    // Structural comparison (JSONB reorders keys): re-sending unchanged values is a no-op.
    for (const k of Object.keys(data)) if (sameJson((a as Record<string, unknown>)[k], (data as Record<string, unknown>)[k])) delete (data as Record<string, unknown>)[k];
    const changed = Object.keys(data).filter((k) => !['bodyText', 'wordCount'].includes(k));
    const setDiffers = (next: string[] | undefined, cur: string[]) => next !== undefined && !sameJson([...next].sort(), [...cur].sort());
    const tagsChanged = setDiffers(tagIds, a.tags.map((t) => t.tagId));
    const editionsChanged = setDiffers(editionIds, a.editions.map((e) => e.edition.id));
    const relatedChanged = relatedIds !== undefined && !sameJson(relatedIds, a.related.map((r) => r.related.id)); // order matters
    const photosChanged = photos !== undefined && !sameJson(photos.map((p) => [p.mediaId, p.caption ?? null]), a.photos.map((p) => [p.mediaId, p.caption ?? null]));
    if (photosChanged) changed.push('photos');
    if (tagsChanged) changed.push('tags');
    if (editionsChanged) changed.push('editions');
    if (relatedChanged) changed.push('related');
    if (!changed.length) return this.present(a, user);

    const nextVersion = a.version + 1;
    await this.prisma.$transaction(async (tx) => {
      // Conditional write closes the race between the version check above and this update.
      const res = await tx.article.updateMany({ where: { id, version: a.version }, data: { ...(data as Prisma.ArticleUncheckedUpdateManyInput), version: nextVersion } });
      if (res.count !== 1) throw new ConflictException({ message: 'Someone else saved this article first. Reload to continue.', code: 'VERSION_CONFLICT' });
      if (photosChanged && photos) {
        await tx.articlePhoto.deleteMany({ where: { articleId: id } });
        if (photos.length) await tx.articlePhoto.createMany({ data: photos.map((p, i) => ({ articleId: id, mediaId: p.mediaId, caption: p.caption ?? null, sortOrder: i })) });
      }
      if (tagsChanged && tagIds) {
        await tx.articleTag.deleteMany({ where: { articleId: id } });
        await tx.articleTag.createMany({ data: tagIds.map((tagId) => ({ articleId: id, tagId })) });
      }
      if (editionsChanged && editionIds) {
        await tx.articleEdition.deleteMany({ where: { articleId: id } });
        await tx.articleEdition.createMany({ data: editionIds.map((editionId) => ({ articleId: id, editionId })) });
      }
      if (relatedChanged && relatedIds) {
        await tx.relatedArticle.deleteMany({ where: { articleId: id } });
        await tx.relatedArticle.createMany({ data: relatedIds.map((relatedId, sortOrder) => ({ articleId: id, relatedId, sortOrder })) });
      }
      const fresh = await tx.article.findUniqueOrThrow({ where: { id }, include: { tags: true, category: true, featuredMedia: true } });
      // A scheduled or live story must stay publishable; otherwise the worker would publish
      // (or the site would keep showing) something that fails the publishing checklist.
      if (a.status === 'SCHEDULED' || a.status === 'PUBLISHED') {
        const blockers = publishBlockers({
          language: fresh.language,
          headline: fresh.headline,
          summary: fresh.summary,
          bodyText: fresh.bodyText,
          categoryActive: fresh.category.isActive,
          isSponsored: fresh.isSponsored,
          sponsorLabel: fresh.sponsorLabel,
          featuredMedia: fresh.featuredMedia,
          aiPending: (fresh.aiExpansion as { status?: string } | null)?.status === 'PENDING_APPROVAL',
        });
        if (blockers.length)
          throw new UnprocessableEntityException({
            message: `This change would make a ${a.status.toLowerCase()} story unpublishable. ${a.status === 'SCHEDULED' ? 'Unschedule it first' : 'Fix the issues'} or revise the change.`,
            code: 'PUBLISH_BLOCKED',
            details: blockers,
          });
      }
      await tx.articleVersion.create({
        data: {
          articleId: id,
          version: nextVersion,
          snapshot: this.snapshot(fresh, fresh.tags.map((t) => t.tagId)),
          changeSummary: changeSummary ?? `Edited: ${changed.join(', ')}`,
          createdById: user.id,
        },
      });
    });
    await this.audit.log({
      action: a.status === 'PUBLISHED' ? 'article.update.published' : 'article.update',
      actorId: user.id,
      entityType: 'Article',
      entityId: id,
      metadata: { version: nextVersion, changed },
    });
    return this.get(id, user);
  }

  // ── Workflow ────────────────────────────────────────────────
  async transition(id: string, dto: TransitionDto, user: AuthenticatedUser) {
    const a = await this.load(id);
    this.assertCanRead(a, user);
    const policy = await this.settings.editorialPolicy();
    const check = checkTransition(dto.action, { status: a.status as ArticleStatusKey, authorId: a.authorId }, user, policy, dto.comment);
    if (!check.ok) {
      const status = check.code === 'COMMENT_REQUIRED' ? BadRequestException : check.code === 'INVALID_TRANSITION' ? ConflictException : ForbiddenException;
      throw new status({ message: check.reason, code: check.code });
    }

    const now = new Date();
    const data: Prisma.ArticleUncheckedUpdateManyInput = { status: check.to };
    switch (dto.action) {
      case 'start_review':
      case 'approve':
        data.editorId = user.id;
        break;
      case 'schedule': {
        const at = dto.scheduledFor;
        if (!at || at.getTime() < now.getTime() + 60_000 || at.getTime() > now.getTime() + 366 * 86_400_000)
          throw new BadRequestException({ message: 'Choose a time at least one minute ahead and within a year', code: 'INVALID_SCHEDULE' });
        Object.assign(data, { scheduledFor: at, scheduledById: user.id });
        break;
      }
      case 'unschedule':
        Object.assign(data, { scheduledFor: null, scheduledById: null });
        break;
      case 'publish': {
        // A chosen date (e.g. older news being added now) is shown to readers; default is now.
        const at = dto.publishedAt ? this.checkPublicationDate(dto.publishedAt) : now;
        Object.assign(data, { publishedAt: at, firstPublishedAt: a.firstPublishedAt ?? at, scheduledFor: null, scheduledById: null, editorId: a.editorId ?? user.id });
        break;
      }
      case 'archive':
        data.archivedAt = now;
        break;
      case 'restore':
        data.archivedAt = null;
        break;
    }
    if (dto.action === 'publish' || dto.action === 'schedule') {
      const blockers = this.blockers(a);
      if (blockers.length) throw new UnprocessableEntityException({ message: 'This article is not ready to publish', code: 'PUBLISH_BLOCKED', details: blockers });
    }

    await this.prisma.$transaction(async (tx) => {
      const res = await tx.article.updateMany({ where: { id, status: a.status }, data });
      if (res.count !== 1) throw new ConflictException({ message: 'The article changed status meanwhile. Reload and try again.', code: 'STATUS_CONFLICT' });
      await tx.articleWorkflowEvent.create({ data: { articleId: id, fromStatus: a.status, toStatus: check.to, actorId: user.id, comment: dto.comment || null } });
    });
    await this.audit.log({
      action: `article.workflow.${dto.action}`,
      actorId: user.id,
      entityType: 'Article',
      entityId: id,
      metadata: { from: a.status, to: check.to, comment: dto.comment ?? null, scheduledFor: dto.scheduledFor?.toISOString() ?? null },
    });

    const n = NOTIFY_ON[dto.action];
    const link = `/articles/${id}`;
    if (n?.author && a.authorId !== user.id) await this.notifications.toUsers([a.authorId], { type: `article.${dto.action}`, title: n.author, body: dto.comment ? `${a.headline} — “${dto.comment}”` : a.headline, link });
    if (n?.reviewers) await this.notifications.toPermission('articles.review', { type: `article.${dto.action}`, title: n.reviewers, body: a.headline, link }, user.id);
    return this.get(id, user);
  }

  // ── Versions & history ──────────────────────────────────────
  async versions(id: string, user: AuthenticatedUser) {
    const a = await this.prisma.article.findUnique({ where: { id }, select: { status: true, authorId: true } });
    if (!a) throw new NotFoundException();
    this.assertCanRead(a, user);
    const rows = await this.prisma.articleVersion.findMany({ where: { articleId: id }, orderBy: { version: 'desc' }, select: { version: true, changeSummary: true, createdAt: true, createdById: true } });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]));
    return rows.map((r) => ({ ...r, createdBy: names.get(r.createdById) ?? 'Unknown' }));
  }

  async version(id: string, v: number, user: AuthenticatedUser) {
    const a = await this.prisma.article.findUnique({ where: { id }, select: { status: true, authorId: true } });
    if (!a) throw new NotFoundException();
    this.assertCanRead(a, user);
    const row = await this.prisma.articleVersion.findUnique({ where: { articleId_version: { articleId: id, version: v } } });
    if (!row) throw new NotFoundException();
    return row;
  }

  /**
   * Restoring creates a NEW version with the old content; history is never rewritten.
   * Every snapshot field is restored. References that no longer exist or are inactive
   * (deleted media, inactive category/byline) keep their current value and are reported.
   */
  async restoreVersion(id: string, v: number, expectedVersion: number, user: AuthenticatedUser) {
    const row = await this.version(id, v, user);
    const s = row.snapshot as Record<string, unknown>;
    const current = await this.prisma.article.findUniqueOrThrow({ where: { id } });
    const kept: string[] = [];
    const str = (k: string) => (s[k] ?? null) as string | null;

    let categoryId = str('categoryId') ?? current.categoryId;
    let subcategoryId = str('subcategoryId');
    if (!(await this.prisma.category.findFirst({ where: { id: categoryId, isActive: true } }))) {
      kept.push('section');
      categoryId = current.categoryId;
      subcategoryId = current.subcategoryId;
    } else if (subcategoryId && !(await this.prisma.subcategory.findFirst({ where: { id: subcategoryId, categoryId, isActive: true } }))) {
      kept.push('subsection');
      subcategoryId = null;
    }
    let reporterId = str('reporterId');
    if (reporterId && !(await this.prisma.reporter.findFirst({ where: { id: reporterId, isActive: true } }))) {
      kept.push('byline');
      reporterId = current.reporterId;
    }
    let featuredMediaId = str('featuredMediaId');
    if (featuredMediaId && !(await this.prisma.media.findUnique({ where: { id: featuredMediaId } }))) {
      kept.push('featured image (deleted)');
      featuredMediaId = current.featuredMediaId;
    }
    const tagIds = ((s['tagIds'] as string[]) ?? []).length
      ? (await this.prisma.tag.findMany({ where: { id: { in: s['tagIds'] as string[] } }, select: { id: true } })).map((t) => t.id)
      : [];

    return this.update(
      id,
      {
        expectedVersion,
        headline: s['headline'] as string,
        subheadline: str('subheadline'),
        summary: str('summary'),
        body: s['body'] as Record<string, unknown>,
        slug: current.firstPublishedAt ? current.slug : (s['slug'] as string),
        featuredMediaId,
        featuredCaption: str('featuredCaption'),
        featuredCredit: str('featuredCredit'),
        reporterId,
        categoryId,
        subcategoryId,
        seoTitle: str('seoTitle'),
        seoDescription: str('seoDescription'),
        isBreaking: Boolean(s['isBreaking']),
        isFeatured: Boolean(s['isFeatured']),
        isSponsored: Boolean(s['isSponsored']),
        sponsorLabel: str('sponsorLabel'),
        tagIds,
        changeSummary: `Restored version ${v}${kept.length ? ` (kept current ${kept.join(', ')})` : ''}`,
      },
      user,
    );
  }

  async history(id: string, user: AuthenticatedUser) {
    const a = await this.prisma.article.findUnique({ where: { id }, select: { status: true, authorId: true } });
    if (!a) throw new NotFoundException();
    this.assertCanRead(a, user);
    const events = await this.prisma.articleWorkflowEvent.findMany({ where: { articleId: id }, orderBy: { createdAt: 'desc' } });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: events.map((e) => e.actorId) } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]));
    return events.map((e) => ({ ...e, actor: names.get(e.actorId) ?? 'Unknown' }));
  }

  /** A publication date must be real: not in the future (use Schedule) and not before 1990. */
  private checkPublicationDate(at: Date) {
    if (isNaN(at.getTime()) || at.getTime() > Date.now() + 60_000) throw new BadRequestException({ message: 'The publication date cannot be in the future. To publish later, use Schedule.', code: 'INVALID_DATE' });
    if (at.getFullYear() < 1990) throw new BadRequestException({ message: 'Choose a date after 1990', code: 'INVALID_DATE' });
    return at;
  }

  /** Change the date shown to readers on a published story (corrections, older news). */
  async setPublishedAt(id: string, publishedAt: Date, user: AuthenticatedUser) {
    const a = await this.load(id);
    if (a.status !== 'PUBLISHED') throw new ConflictException({ message: 'Only a published story’s date can be changed. Set the date when you publish.', code: 'NOT_PUBLISHED' });
    const at = this.checkPublicationDate(publishedAt);
    await this.prisma.article.update({ where: { id }, data: { publishedAt: at, firstPublishedAt: a.firstPublishedAt && a.firstPublishedAt < at ? a.firstPublishedAt : at } });
    await this.audit.log({ action: 'article.published_at', actorId: user.id, entityType: 'Article', entityId: id, metadata: { from: a.publishedAt?.toISOString() ?? null, to: at.toISOString() } });
    return this.get(id, user);
  }

  // ── Corrections ─────────────────────────────────────────────
  async addCorrection(id: string, dto: CorrectionDto, user: AuthenticatedUser) {
    const a = await this.prisma.article.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    if (a.status !== 'PUBLISHED') throw new ConflictException({ message: 'Corrections apply to published articles', code: 'NOT_PUBLISHED' });
    const c = await this.prisma.$transaction(async (tx) => {
      const c = await tx.articleCorrection.create({ data: { articleId: id, kind: dto.kind, note: dto.note, correctedById: user.id } });
      await tx.article.update({ where: { id }, data: { updatedAt: new Date() } });
      return c;
    });
    await this.audit.log({ action: 'article.correction', actorId: user.id, entityType: 'Article', entityId: id, metadata: { kind: dto.kind } });
    if (a.authorId !== user.id)
      await this.notifications.toUsers([a.authorId], { type: 'article.correction', title: `A ${dto.kind.toLowerCase().replace(/_/g, ' ')} was added to your story`, body: a.headline, link: `/articles/${id}` });
    return c;
  }

  // ── Delete ──────────────────────────────────────────────────
  async remove(id: string, user: AuthenticatedUser) {
    const a = await this.prisma.article.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    // Editors delete unpublished drafts and rejected stories; the Super Admin may delete any story.
    const superAdmin = user.permissions.has('roles.manage');
    if (!superAdmin && (!['DRAFT', 'REJECTED'].includes(a.status) || a.firstPublishedAt))
      throw new ConflictException({ message: 'Only unpublished drafts and rejected stories can be deleted. Archive published stories instead (or ask the Super Admin).', code: 'NOT_DELETABLE' });
    if (await this.prisma.articlePlacement.count({ where: { articleId: id } }))
      throw new ConflictException({ message: 'This story is placed on a newspaper page. Remove it from the page first.', code: 'ARTICLE_PLACED' });
    // Its automatic Hindi version goes with it (unless an editor has made it their own).
    const machineCopies = await this.prisma.article.findMany({ where: { autoTranslatedFromId: id }, select: { id: true, version: true, autoWrittenVersion: true } });
    const auto = machineCopies.filter((c) => c.autoWrittenVersion === c.version).map((c) => c.id);
    if (auto.length && (await this.prisma.articlePlacement.count({ where: { articleId: { in: auto } } }))) throw new ConflictException({ message: 'Its Hindi version is placed on a newspaper page. Remove it from the page first.', code: 'ARTICLE_PLACED' });
    await this.prisma.$transaction([
      this.prisma.article.updateMany({ where: { autoTranslatedFromId: id, id: { notIn: auto } }, data: { autoTranslatedFromId: null } }),
      this.prisma.article.deleteMany({ where: { id: { in: auto } } }),
      this.prisma.article.delete({ where: { id } }),
    ]);
    await this.audit.log({ action: 'article.delete', actorId: user.id, entityType: 'Article', entityId: id, metadata: { headline: a.headline, status: a.status } });
  }
}
