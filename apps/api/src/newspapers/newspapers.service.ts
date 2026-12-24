import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@trieagle/database';
import { HOUSE_BODY, materializePage, variantSpecSchema, type VariantSpec } from '@trieagle/template-schema';
import { bodyToParagraphs } from '@trieagle/validation';
import { canEditIssue, defaultPeriodEnd, periodProblem } from '@trieagle/shared';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { MASTHEAD_BANNER, MASTHEAD_BANNER_ON, blankPage, threadHead, withBanner } from './page-tools.js';
import { extraPhotosOf } from './extra-photos.js';
import { pageOpSchema, type CreateIssueDto, type PageOp, type WriteStoryDto } from './newspapers.dto.js';

const PLACEABLE = ['APPROVED', 'SCHEDULED', 'PUBLISHED'] as const;
const SCREEN_URL_TTL = 6 * 3600;

type BlockRow = Prisma.PageBlockGetPayload<{ include: { media: true } }>;
interface BlockContent {
  props?: Record<string, unknown>;
  slot?: { kind: string; priority: number; group?: string } | null;
  thread?: { id: string; order: number } | null;
  layer?: string;
  text?: string | null;
  paragraphs?: { text: string; kind: string }[] | null;
  crop?: unknown;
  articleVersion?: number;
  continuation?: { toBlockId?: string | null; fromBlockId?: string | null; split?: { paragraph: number; offset: number } | null } | null;
}
type Para = { text: string; kind: string };
const contentOf = (b: { content: unknown }) => ((b.content ?? {}) as BlockContent);

@Injectable()
export class NewspapersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  // ── Templates ───────────────────────────────────────────────
  /**
   * Template list for galleries and pickers: summaries plus compact page geometry (for
   * thumbnails) of one language. Full specs come from `template(id)`.
   */
  async templates(language?: 'en' | 'hi', category?: string, editionId?: string) {
    const rows = await this.prisma.newspaperTemplate.findMany({
      where: { status: 'ACTIVE', ...(category ? { category: category as never } : {}), ...(editionId ? { OR: [{ editionAssignments: { none: {} } }, { editionAssignments: { some: { editionId } } }] } : {}) },
      orderBy: [{ category: 'asc' }, { familyKey: 'asc' }],
      include: { versions: { where: { isCurrent: true }, select: { id: true, language: true, version: true, spec: true } } },
    });
    const previewLang = language ?? 'en';
    return rows.map((t) => {
      const v = t.versions.find((x) => x.language === previewLang) ?? t.versions[0];
      const spec = v ? variantSpecSchema.safeParse(v.spec).data : undefined;
      return {
        id: t.id,
        familyKey: t.familyKey,
        name: t.name,
        category: t.category,
        description: t.description,
        styleTags: t.styleTags,
        variants: t.versions.filter((x) => !language || x.language === language).map((x) => ({ id: x.id, language: x.language, version: x.version })),
        preview: spec
          ? {
              language: spec.language,
              page: spec.page,
              palette: spec.palette,
              pages: spec.pages.map((p) => ({ role: p.role, grid: p.grid, blocks: p.blocks.map((b) => ({ type: b.type, frame: b.frame, layer: b.layer })) })),
            }
          : null,
      };
    });
  }

  async template(id: string) {
    const t = await this.prisma.newspaperTemplate.findUnique({ where: { id }, include: { versions: { where: { isCurrent: true }, select: { id: true, language: true, version: true, spec: true, createdAt: true } } } });
    if (!t) throw new NotFoundException();
    const usedBy = await this.prisma.newspaper.count({ where: { templateVersion: { templateId: id } } });
    return { ...t, usedBy };
  }

  // ── Issues ──────────────────────────────────────────────────
  async list(q: { editionId?: string; status?: string; language?: string }) {
    return this.prisma.newspaper.findMany({
      where: { ...(q.editionId ? { editionId: q.editionId } : {}), ...(q.status ? { status: q.status as never } : {}), ...(q.language === 'en' || q.language === 'hi' ? { language: q.language } : {}) },
      orderBy: [{ issueDate: 'desc' }, { issueNumber: 'desc' }],
      take: 200,
      include: { edition: { select: { name: true, slug: true } }, publication: { select: { name: true } }, templateVersion: { select: { version: true, template: { select: { familyKey: true, name: true } } } } },
    });
  }

  async create(dto: CreateIssueDto, u: AuthenticatedUser) {
    const pub = await this.prisma.publication.findUnique({ where: { id: dto.publicationId } });
    if (!pub) throw new NotFoundException({ message: 'Publication not found', code: 'PUBLICATION_NOT_FOUND' });
    const edition = await this.prisma.edition.findFirst({ where: { id: dto.editionId, publicationId: pub.id, isActive: true } });
    if (!edition) throw new BadRequestException({ message: 'Choose an active edition of this publication', code: 'INVALID_EDITION' });
    const tv = await this.prisma.templateVersion.findFirst({ where: { templateId: dto.templateId, language: pub.language, isCurrent: true, template: { status: 'ACTIVE' } }, include: { pages: { orderBy: { pageIndex: 'asc' } } } });
    if (!tv) throw new BadRequestException({ message: `This template has no ${pub.language === 'hi' ? 'Hindi' : 'English'} version`, code: 'INVALID_TEMPLATE' });
    const assigned = await this.prisma.templateEditionAssignment.findMany({ where: { templateId: dto.templateId }, select: { editionId: true } });
    if (assigned.length && !assigned.some((a) => a.editionId === edition.id)) throw new BadRequestException({ message: `This design is assigned to other editions, not ${edition.name}`, code: 'TEMPLATE_NOT_FOR_EDITION' });
    const variant = variantSpecSchema.parse(tv.spec);
    if (variant.language !== pub.language) throw new BadRequestException({ message: 'Template language does not match the publication', code: 'LANGUAGE_MISMATCH' });
    const issueDate = new Date(`${dto.issueDate}T00:00:00Z`);
    if (isNaN(+issueDate)) throw new BadRequestException({ message: 'Invalid issue date', code: 'INVALID_DATE' });
    const periodEndIso = dto.periodEnd ?? defaultPeriodEnd(dto.issueDate);
    const bad = periodProblem(dto.issueDate, periodEndIso);
    if (bad) throw new BadRequestException({ message: bad, code: 'INVALID_PERIOD' });
    const issueNumber = dto.issueNumber ?? ((await this.prisma.newspaper.aggregate({ where: { editionId: edition.id }, _max: { issueNumber: true } }))._max.issueNumber ?? 0) + 1;
    if (await this.prisma.newspaper.findUnique({ where: { editionId_issueNumber: { editionId: edition.id, issueNumber } } }))
      throw new ConflictException({ message: `Issue No. ${issueNumber} already exists for ${edition.name}`, code: 'DUPLICATE_ISSUE_NUMBER' });
    // Any page count: front = the design's front page, last = its back page, pages in between
    // cycle through its inside pages (a design with no inside pages gets blank inside pages).
    const L = variant.pages.length;
    const want = dto.pageCount ?? L;
    const plan: { idx: number | null; role: 'FRONT' | 'BACK' | null }[] =
      want === L
        ? variant.pages.map((_, i) => ({ idx: i, role: null }))
        : Array.from({ length: want }, (_, i) => {
            if (i === 0) return { idx: 0, role: null };
            if (i === want - 1) return { idx: L > 1 ? L - 1 : null, role: 'BACK' as const };
            return { idx: L > 2 ? 1 + ((i - 1) % (L - 2)) : null, role: null };
          });
    const pages = plan.map(({ idx, role }) => {
      if (idx === null) return blankPage(variant, role ?? 'INSIDE');
      const spec = variant.pages[idx]!;
      const r = role ?? (want !== L && spec.role === 'BACK' ? 'INSIDE' : spec.role);
      return withBanner(materializePage(variant, { ...spec, role: r }));
    });
    const issue = await this.prisma.$transaction(async (tx) => {
      const n = await tx.newspaper.create({
        data: {
          publicationId: pub.id,
          editionId: edition.id,
          language: pub.language,
          frequency: pub.frequency,
          issueDate,
          periodEnd: new Date(`${periodEndIso}T00:00:00Z`),
          issueNumber,
          volumeNumber: dto.volumeNumber ?? null,
          title: dto.title ?? null,
          isSpecialEdition: dto.isSpecialEdition ?? false,
          pageCount: pages.length,
          templateVersionId: tv.id,
          createdById: u.id,
        },
      });
      for (const [i, p] of pages.entries()) {
        const page = await tx.newspaperPage.create({
          data: { newspaperId: n.id, pageNumber: i + 1, role: p.role, language: p.language, pageTemplateId: plan[i]!.idx === null ? null : (tv.pages[plan[i]!.idx!]?.id ?? null), widthMm: p.widthMm, heightMm: p.heightMm, bleedMm: p.bleedMm, grid: p.grid as unknown as Prisma.InputJsonValue, background: p.background },
        });
        // Create first without thread links (FK targets must exist), then link.
        await tx.pageBlock.createMany({
          data: p.blocks.map((b) => ({ id: b.id, pageId: page.id, type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, protectedReason: b.protectedReason, style: b.style as unknown as Prisma.InputJsonValue, content: b.content as unknown as Prisma.InputJsonValue })),
        });
        for (const b of p.blocks.filter((x) => x.nextBlockId)) await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: b.nextBlockId } });
      }
      return n;
    });
    await this.audit.log({ action: 'issue.create', actorId: u.id, entityType: 'Newspaper', entityId: issue.id, metadata: { edition: edition.name, issueNumber, template: tv.id } });
    return this.get(issue.id, u);
  }

  async get(id: string, u?: AuthenticatedUser) {
    const n = await this.prisma.newspaper.findUnique({
      where: { id },
      include: {
        edition: { select: { id: true, name: true, slug: true } },
        publication: { select: { id: true, name: true, language: true } },
        templateVersion: { select: { id: true, version: true, template: { select: { id: true, familyKey: true, name: true } } } },
        pages: { orderBy: { pageNumber: 'asc' }, select: { id: true, pageNumber: true, role: true, label: true, revision: true, updatedAt: true, _count: { select: { blocks: true } } } },
      },
    });
    if (!n) throw new NotFoundException();
    return { ...n, editable: u ? canEditIssue(n.status, u.permissions) : false };
  }

  private async issueFor(id: string) {
    const n = await this.prisma.newspaper.findUnique({ where: { id }, include: { templateVersion: true } });
    if (!n) throw new NotFoundException();
    return n;
  }
  private assertEditable(n: { status: string }, u: AuthenticatedUser) {
    if (!canEditIssue(n.status, u.permissions)) throw new ConflictException({ message: n.status === 'PENDING_APPROVAL' ? 'This issue is with the Super Admin for approval and cannot be changed now.' : 'This issue can no longer be edited (rejected, published or archived issues are kept as they are).', code: 'ISSUE_LOCKED' });
  }
  private async pageRow(newspaperId: string, pageNumber: number) {
    const p = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId, pageNumber } } });
    if (!p) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
    return p;
  }

  /**
   * Social handles and website for the masthead's top-right corner: the networks saved in Settings →
   * Social links (Instagram, Facebook, YouTube… in that order), the handle read from those links, and
   * the site's domain. Until links are saved, the paper's own: @trieagletimes and trieagletimes.com.
   */
  private async mastheadSocial() {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: 'site.social' } }).catch(() => null);
    const links = (row?.value ?? {}) as Partial<Record<string, string>>;
    const order = ['instagram', 'facebook', 'youtube', 'x', 'threads', 'telegram', 'whatsapp'];
    const saved = order.filter((k) => typeof links[k] === 'string' && links[k]);
    const handleOf = (url?: string) => {
      const m = url ? /^https:\/\/[^/]+\/(?:@)?([A-Za-z0-9._]{2,40})\/?$/.exec(url) : null;
      return m ? `@${m[1]}` : null;
    };
    const handle = handleOf(links['instagram']) ?? saved.map((k) => handleOf(links[k])).find(Boolean) ?? '@trieagletimes';
    const website = (process.env['SITE_DOMAIN'] ?? '').replace(/^www\./, '') || 'trieagletimes.com';
    return { networks: saved.length ? saved.filter((k) => ['instagram', 'facebook', 'youtube', 'x', 'threads'].includes(k)).slice(0, 4) : ['instagram', 'facebook', 'youtube'], handle, website };
  }

  /** Page with blocks, the template's palette and typography, and placement freshness. */
  async page(newspaperId: string, pageNumber: number, rendition: 'web' | 'print' = 'web', u?: AuthenticatedUser) {
    const n = await this.issueFor(newspaperId);
    const p = await this.pageRow(newspaperId, pageNumber);
    const blocks = await this.prisma.pageBlock.findMany({ where: { pageId: p.id }, orderBy: [{ zIndex: 'asc' }, { createdAt: 'asc' }], include: { media: true } });
    // A page may come from a different design (and language) than the rest of the issue.
    const pageTpl = p.pageTemplateId ? await this.prisma.pageTemplate.findUnique({ where: { id: p.pageTemplateId }, include: { templateVersion: true } }) : null;
    const pageVersion = pageTpl?.templateVersion ?? null;
    // Original reference artwork for this design page (designer-only layer; never printed).
    const ref = pageTpl && rendition === 'web' ? await this.prisma.templateDesignReference.findFirst({ where: { templateId: pageTpl.templateVersion.templateId, pageIndex: pageTpl.pageIndex, mediaId: { not: null } } }) : null;
    const source = pageVersion && pageVersion.id !== n.templateVersionId ? pageVersion : n.templateVersion;
    const variant = source ? (variantSpecSchema.safeParse(source.spec).data as VariantSpec | undefined) : undefined;
    const language = p.language ?? n.language;
    const edition = await this.prisma.edition.findUnique({ where: { id: n.editionId }, select: { name: true, city: true } });
    const articleIds = [...new Set(blocks.map((b) => b.articleId).filter((x): x is string => Boolean(x)))];
    const arts = await this.prisma.article.findMany({ where: { id: { in: articleIds } }, select: { id: true, version: true, headline: true, status: true } });
    const pub = await this.prisma.publicationProfile.findFirst({ where: { publicationId: n.publicationId } }).catch(() => null);
    const cont = await this.continuationInfo(n.id, blocks);
    return {
      issue: { id: n.id, language, issueLanguage: n.language, edition: edition ?? null, status: n.status, issueDate: n.issueDate, periodEnd: n.periodEnd, issueNumber: n.issueNumber, volumeNumber: n.volumeNumber, editable: u ? canEditIssue(n.status, u.permissions) : false, pageCount: n.pageCount, editionId: n.editionId, publicationId: n.publicationId },
      page: { id: p.id, pageNumber: p.pageNumber, role: p.role, label: p.label, language, templateVersionId: source?.id ?? null, widthMm: p.widthMm, heightMm: p.heightMm, bleedMm: p.bleedMm, grid: p.grid, background: p.background, revision: p.revision, autoLayout: p.autoLayout, autoBackup: rendition === 'web' ? p.autoLayoutBackup : null },
      palette: variant?.palette ?? {},
      typography: variant?.typography ?? {},
      profile: pub,
      social: await this.mastheadSocial(),
      mastheadBanner: MASTHEAD_BANNER_ON ? { url: MASTHEAD_BANNER.path, widthPx: MASTHEAD_BANNER.widthPx, heightPx: MASTHEAD_BANNER.heightPx, boxWidthMm: MASTHEAD_BANNER.boxWidthMm, boxHeightMm: MASTHEAD_BANNER.boxHeightMm, stripMm: MASTHEAD_BANNER.stripMm } : null,
      reference: ref?.mediaId ? { title: ref.title, url: this.storage.signFilePath(ref.mediaId, 'web', SCREEN_URL_TTL) } : null,
      blocks: blocks.map((b) => {
        const out = this.blockOut(b, arts, rendition);
        const c = cont.get(b.id);
        return c ? { ...out, content: { ...(out.content as object), ...(c.paragraphs ? { paragraphs: c.paragraphs } : {}) }, jump: { toPage: c.toPage, fromPage: c.fromPage, broken: c.broken } } : out;
      }),
    };
  }

  /** Paragraphs a block shows: its own, or — on a continuation's head — the rest of the source story after its split. */
  private async displayedParagraphs(blockId: string, newspaperId: string, depth = 0): Promise<Para[] | null> {
    if (depth > 20) return null;
    const b = await this.prisma.pageBlock.findFirst({ where: { id: blockId, page: { newspaperId } }, select: { content: true } });
    if (!b) return null;
    const c = contentOf(b);
    if (!c.continuation?.fromBlockId) return (c.paragraphs ?? []).filter((x) => x.text.trim());
    const src = await this.prisma.pageBlock.findFirst({ where: { id: c.continuation.fromBlockId, page: { newspaperId } }, select: { content: true } });
    const split = src ? contentOf(src).continuation?.split : null;
    const all = await this.displayedParagraphs(c.continuation.fromBlockId, newspaperId, depth + 1);
    if (!all || !split || split.paragraph >= all.length) return [];
    const first = all[split.paragraph]!;
    return [{ ...first, text: first.text.slice(split.offset) }, ...all.slice(split.paragraph + 1)].filter((x) => x.text.trim());
  }

  /** Continuation links on a page: derived text for continuation heads and the page numbers for the jump lines. */
  private async continuationInfo(newspaperId: string, blocks: { id: string; content: unknown }[]) {
    const out = new Map<string, { paragraphs: Para[] | null; toPage: number | null; fromPage: number | null; broken: boolean }>();
    const linked = blocks.filter((b) => contentOf(b).continuation?.toBlockId || contentOf(b).continuation?.fromBlockId);
    if (!linked.length) return out;
    const ids = linked.flatMap((b) => [contentOf(b).continuation?.toBlockId, contentOf(b).continuation?.fromBlockId]).filter((x): x is string => Boolean(x));
    const where = new Map((await this.prisma.pageBlock.findMany({ where: { id: { in: ids }, page: { newspaperId } }, select: { id: true, page: { select: { pageNumber: true } } } })).map((x) => [x.id, x.page.pageNumber]));
    for (const b of linked) {
      const c = contentOf(b).continuation!;
      const toPage = c.toBlockId ? (where.get(c.toBlockId) ?? null) : null;
      const fromPage = c.fromBlockId ? (where.get(c.fromBlockId) ?? null) : null;
      out.set(b.id, { paragraphs: c.fromBlockId ? await this.displayedParagraphs(b.id, newspaperId) : null, toPage, fromPage, broken: Boolean((c.toBlockId && toPage === null) || (c.fromBlockId && fromPage === null)) });
    }
    return out;
  }

  private blockOut(b: BlockRow, arts: { id: string; version: number; headline: string; status: string }[], rendition: 'web' | 'print' = 'web') {
    const c = contentOf(b);
    const a = b.articleId ? arts.find((x) => x.id === b.articleId) : undefined;
    return {
      id: b.id,
      type: b.type,
      name: b.name,
      xMm: b.xMm,
      yMm: b.yMm,
      widthMm: b.widthMm,
      heightMm: b.heightMm,
      zIndex: b.zIndex,
      isLocked: b.isLocked,
      isHidden: b.isHidden,
      isProtected: b.isProtected,
      protectedReason: b.protectedReason,
      style: b.style,
      content: b.content,
      nextBlockId: b.nextBlockId,
      articleId: b.articleId,
      article: a ? { id: a.id, headline: a.headline, status: a.status, changedSincePlacement: c.articleVersion !== undefined && a.version !== c.articleVersion } : null,
      media: b.media
        ? {
            id: b.media.id,
            url: this.storage.signFilePath(b.media.id, rendition, rendition === 'print' ? 1800 : SCREEN_URL_TTL),
            widthPx: b.media.widthPx,
            heightPx: b.media.heightPx,
            alt: b.media.altTextEn ?? b.media.altTextHi ?? '',
            credit: b.media.credit,
            focal: b.media.focalX != null && b.media.focalY != null ? { x: b.media.focalX, y: b.media.focalY } : null,
          }
        : null,
    };
  }

  /** Bumps the page revision if it still equals `expected` (optimistic locking). */
  private async bump(tx: Prisma.TransactionClient, pageId: string, expected: number) {
    const r = await tx.newspaperPage.updateMany({ where: { id: pageId, revision: expected }, data: { revision: { increment: 1 } } });
    if (r.count === 0) {
      const cur = await tx.newspaperPage.findUnique({ where: { id: pageId }, select: { revision: true } });
      throw new ConflictException({ message: 'This page was changed by someone else. Reload to see the latest version.', code: 'REVISION_CONFLICT', currentRevision: cur?.revision });
    }
  }

  // ── Designer edits ──────────────────────────────────────────
  async edit(newspaperId: string, pageNumber: number, expectedRevision: number, rawOps: unknown[], u: AuthenticatedUser) {
    const n = await this.issueFor(newspaperId);
    this.assertEditable(n, u);
    const p = await this.pageRow(newspaperId, pageNumber);
    const ops: PageOp[] = rawOps.map((o, i) => {
      const r = pageOpSchema.safeParse(o);
      if (!r.success) throw new BadRequestException({ message: `Operation ${i + 1}: ${r.error.issues[0]?.path.join('.')} ${r.error.issues[0]?.message}`, code: 'INVALID_OPERATION' });
      return r.data;
    });
    const canProtected = u.permissions.has('designer.edit_protected_zones');
    const protectedTouches: string[] = [];
    const bleed = p.bleedMm;
    const inBounds = (b: { xMm: number; yMm: number; widthMm: number; heightMm: number }) =>
      b.xMm >= -bleed - 0.01 && b.yMm >= -bleed - 0.01 && b.xMm + b.widthMm <= p.widthMm + bleed + 0.01 && b.yMm + b.heightMm <= p.heightMm + bleed + 0.01;

    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, p.id, expectedRevision);
      const blocks = new Map((await tx.pageBlock.findMany({ where: { pageId: p.id } })).map((b) => [b.id, b]));
      const need = (id: string) => {
        const b = blocks.get(id);
        if (!b) throw new NotFoundException({ message: 'Block not found on this page', code: 'BLOCK_NOT_FOUND' });
        return b;
      };
      for (const op of ops) {
        if (op.op === 'update') {
          const b = need(op.id);
          const geo = ['xMm', 'yMm', 'widthMm', 'heightMm'].some((k) => k in op.patch);
          if (b.isProtected && (geo || op.patch.isHidden === true || 'zIndex' in op.patch)) {
            if (!canProtected) throw new ForbiddenException({ message: `“${b.name}” is a protected zone (${b.protectedReason ?? 'compliance'}). Only users allowed to edit protected zones can move, resize or hide it.`, code: 'PROTECTED_ZONE' });
            protectedTouches.push(b.name);
          }
          if (b.isLocked && geo && op.patch.isLocked !== false) throw new ConflictException({ message: `“${b.name}” is locked. Unlock it first.`, code: 'BLOCK_LOCKED' });
          const next = { xMm: op.patch.xMm ?? b.xMm, yMm: op.patch.yMm ?? b.yMm, widthMm: op.patch.widthMm ?? b.widthMm, heightMm: op.patch.heightMm ?? b.heightMm };
          if (geo && !inBounds(next)) throw new BadRequestException({ message: `“${b.name}” would extend beyond the page and bleed.`, code: 'OUT_OF_BOUNDS' });
          if (op.patch.mediaId !== undefined && op.patch.mediaId !== null) {
            if (b.type !== 'IMAGE') throw new BadRequestException({ message: 'Photos go in image blocks', code: 'NOT_AN_IMAGE_BLOCK' });
            const m = await tx.media.findFirst({ where: { id: op.patch.mediaId, scope: 'LIBRARY', mimeType: { startsWith: 'image/' } } });
            if (!m) throw new BadRequestException({ message: 'Choose a photo from the media library', code: 'INVALID_MEDIA' });
          }
          const style = op.patch.style ? { ...((b.style ?? {}) as Record<string, unknown>), text: { ...(((b.style as { text?: object })?.text ?? {}) as object), ...op.patch.style } } : undefined;
          const content = op.patch.content ? { ...contentOf(b), ...op.patch.content } : undefined;
          const updated = await tx.pageBlock.update({
            where: { id: b.id },
            data: {
              ...next,
              ...(op.patch.name !== undefined ? { name: op.patch.name } : {}),
              ...(op.patch.zIndex !== undefined ? { zIndex: op.patch.zIndex } : {}),
              ...(op.patch.isLocked !== undefined ? { isLocked: op.patch.isLocked } : {}),
              ...(op.patch.isHidden !== undefined ? { isHidden: op.patch.isHidden } : {}),
              ...(style ? { style: style as Prisma.InputJsonValue } : {}),
              ...(content ? { content: content as Prisma.InputJsonValue } : {}),
              ...(op.patch.mediaId !== undefined ? { mediaId: op.patch.mediaId } : {}),
            },
          });
          blocks.set(b.id, updated);
        } else if (op.op === 'create') {
          if (!inBounds(op)) throw new BadRequestException({ message: `“${op.name}” would extend beyond the page and bleed.`, code: 'OUT_OF_BOUNDS' });
          const variant = n.templateVersion ? variantSpecSchema.safeParse(n.templateVersion.spec).data : undefined;
          const base = op.styleKey && variant ? (variant.typography[op.styleKey] ?? null) : null;
          // New text frames are set at the house size (9.5 pt; 11.5 pt line spacing, 12.5 in Hindi) in every issue.
          const text = base && (op.styleKey === 'bodyText' || op.styleKey === 'bodyOpinion') ? { ...base, ...HOUSE_BODY[(p.language ?? n.language) === 'hi' ? 'hi' : 'en'] } : base;
          if (op.styleKey && !text) throw new BadRequestException({ message: `Unknown text style “${op.styleKey}”`, code: 'INVALID_STYLE' });
          if (op.mediaId) {
            if (op.type !== 'IMAGE') throw new BadRequestException({ message: 'Photos go in image blocks', code: 'NOT_AN_IMAGE_BLOCK' });
            const m = await tx.media.findFirst({ where: { id: op.mediaId, scope: 'LIBRARY', mimeType: { startsWith: 'image/' }, scanStatus: { not: 'INFECTED' } } });
            if (!m) throw new BadRequestException({ message: 'Choose a photo from the media library', code: 'INVALID_MEDIA' });
          }
          const created = await tx.pageBlock.create({
            data: { id: randomUUID(), pageId: p.id, type: op.type, name: op.name, ...(op.mediaId ? { mediaId: op.mediaId } : {}), xMm: op.xMm, yMm: op.yMm, widthMm: op.widthMm, heightMm: op.heightMm, zIndex: op.zIndex ?? 5, style: { key: op.styleKey ?? null, text } as Prisma.InputJsonValue, content: { props: {}, slot: null, thread: null, layer: 'base', ...(op.content ?? {}) } as Prisma.InputJsonValue },
          });
          blocks.set(created.id, created);
        } else if (op.op === 'delete') {
          const b = need(op.id);
          if (b.type === 'AD_ZONE') {
            // An advertisement space may be removed by anyone who designs the page (its label goes
            // with it); a space holding a booked advertisement only after that booking is taken out.
            if (await tx.adPlacement.findUnique({ where: { pageBlockId: b.id } }))
              throw new ConflictException({ message: `“${b.name}” holds a booked advertisement. Remove the booking from it first (Print advertisements), then delete the space.`, code: 'AD_BOOKED' });
            protectedTouches.push(b.name);
          } else if (b.isProtected) {
            if (!canProtected) throw new ForbiddenException({ message: `“${b.name}” is a protected zone and cannot be deleted.`, code: 'PROTECTED_ZONE' });
            protectedTouches.push(b.name);
          }
          // Keep the thread intact: the previous frame now flows into this one's successor.
          const prev = [...blocks.values()].find((x) => x.nextBlockId === b.id);
          await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: null } });
          if (prev) await tx.pageBlock.update({ where: { id: prev.id }, data: { nextBlockId: b.nextBlockId } });
          await tx.articlePlacement.deleteMany({ where: { pageBlockId: b.id } });
          await tx.pageBlock.delete({ where: { id: b.id } });
          blocks.delete(b.id);
          if (prev) blocks.set(prev.id, { ...prev, nextBlockId: b.nextBlockId });
        } else if (op.op === 'link') {
          const b = need(op.id);
          if (b.type !== 'TEXT_FLOW') throw new BadRequestException({ message: 'Only text frames can be threaded', code: 'NOT_A_TEXT_FRAME' });
          if (op.nextId) {
            const nb = need(op.nextId);
            if (nb.type !== 'TEXT_FLOW') throw new BadRequestException({ message: 'Only text frames can be threaded', code: 'NOT_A_TEXT_FRAME' });
            if ([...blocks.values()].some((x) => x.nextBlockId === nb.id && x.id !== b.id)) throw new ConflictException({ message: `“${nb.name}” already continues another frame`, code: 'ALREADY_THREADED' });
            // No cycles.
            for (let cur: string | null = nb.id, guard = 0; cur && guard < 500; guard++) {
              if (cur === b.id) throw new BadRequestException({ message: 'That would make the text flow in a loop', code: 'THREAD_CYCLE' });
              cur = blocks.get(cur)?.nextBlockId ?? null;
            }
          }
          const updated = await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: op.nextId } });
          blocks.set(b.id, updated);
        }
      }
      if (n.status === 'DRAFT') await tx.newspaper.update({ where: { id: n.id }, data: { status: 'IN_DESIGN' } });
    });
    if (protectedTouches.length) await this.audit.log({ action: 'designer.protected_zone.edit', actorId: u.id, entityType: 'NewspaperPage', entityId: p.id, metadata: { blocks: protectedTouches, issue: n.id, page: pageNumber } });
    return this.page(newspaperId, pageNumber, 'web', u);
  }

  // ── Story placement ─────────────────────────────────────────
  private groupBlocks<T extends { content: unknown }>(blocks: T[], group: string) {
    return blocks.filter((b) => contentOf(b).slot?.group === group);
  }

  async place(newspaperId: string, pageNumber: number, group: string, articleId: string, expectedRevision: number, u: AuthenticatedUser) {
    const n = await this.issueFor(newspaperId);
    this.assertEditable(n, u);
    const p = await this.pageRow(newspaperId, pageNumber);
    const a = await this.prisma.article.findUnique({ where: { id: articleId }, include: { category: { include: { translations: true } }, reporter: true } });
    if (!a) throw new NotFoundException({ message: 'Story not found', code: 'ARTICLE_NOT_FOUND' });
    const pageLang = p.language ?? n.language;
    if (a.language !== pageLang) throw new BadRequestException({ message: `This is a ${pageLang === 'hi' ? 'Hindi' : 'English'} page; choose a story in the same language.`, code: 'LANGUAGE_MISMATCH' });
    if (!(PLACEABLE as readonly string[]).includes(a.status)) throw new BadRequestException({ message: 'Only approved, scheduled or published stories can go on a page.', code: 'NOT_APPROVED' });
    const all = await this.prisma.pageBlock.findMany({ where: { pageId: p.id } });
    const target = this.groupBlocks(all, group);
    if (!target.length) throw new NotFoundException({ message: `No story slot “${group}” on this page`, code: 'GROUP_NOT_FOUND' });

    const paragraphs = bodyToParagraphs(a.body);
    const kicker = a.category.translations.find((t) => t.language === a.language)?.name ?? a.category.slug;
    const byline = a.reporter ? ((a.language === 'hi' ? a.reporter.displayNameHi : null) ?? a.reporter.displayNameEn) : null;
    const texts = target.filter((b) => b.type === 'TEXT_FLOW');
    // The head of the thread receives the text; continuation frames show the rest.
    const head = threadHead(texts) ?? undefined;
    const elsewhere = await this.prisma.articlePlacement.findMany({ where: { newspaperId: n.id, articleId: a.id, pageBlock: { pageId: { not: p.id } } }, include: { pageBlock: { include: { page: { select: { pageNumber: true } } } } } });
    const extras = await extraPhotosOf(this.prisma, a);
    // Extra-photo blocks added for the previous story in this space go with it.
    const oldExtras = target.filter((b) => contentOf(b).props?.['extraPhoto']);

    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, p.id, expectedRevision);
      if (head) {
        await this.clearContinuationFrom(tx, head.id);
        await this.detachFromSource(tx, head);
      }
      await tx.articlePlacement.deleteMany({ where: { pageBlockId: { in: target.map((b) => b.id) } } });
      if (oldExtras.length) await tx.pageBlock.deleteMany({ where: { id: { in: oldExtras.map((b) => b.id) } } });
      for (const b of target.filter((x) => !oldExtras.includes(x))) {
        const c = { ...contentOf(b), continuation: undefined, ...(b.id === head?.id ? { props: { ...(contentOf(b).props ?? {}), extraPhotos: extras } } : {}) };
        let text: string | null | undefined;
        let paras: { text: string; kind: string }[] | null | undefined;
        let mediaId: string | null | undefined;
        if (b.type === 'HEADLINE') text = a.headline;
        else if (b.type === 'SUBHEADLINE') text = a.subheadline ?? a.summary ?? null;
        else if (b.type === 'KICKER' && !c.props?.['text']) text = kicker;
        else if (b.type === 'BYLINE') text = byline;
        else if (b.type === 'CAPTION') text = [a.featuredCaption, a.featuredCredit ? `(${a.featuredCredit})` : null].filter(Boolean).join(' ') || null;
        else if (b.type === 'TEXT_FLOW') paras = b.id === head?.id ? paragraphs : null;
        else if (b.type === 'IMAGE') mediaId = a.featuredMediaId;
        await tx.pageBlock.update({
          where: { id: b.id },
          data: {
            articleId: a.id,
            ...(mediaId !== undefined ? { mediaId } : {}),
            content: { ...c, ...(text !== undefined ? { text } : {}), ...(paras !== undefined ? { paragraphs: paras } : {}), articleVersion: a.version } as Prisma.InputJsonValue,
          },
        });
        await tx.articlePlacement.create({ data: { newspaperId: n.id, articleId: a.id, pageBlockId: b.id, continuationOrder: b.id === head?.id ? 0 : 1, placedById: u.id } });
      }
      if (n.status === 'DRAFT') await tx.newspaper.update({ where: { id: n.id }, data: { status: 'IN_DESIGN' } });
    });
    await this.audit.log({ action: 'issue.story.place', actorId: u.id, entityType: 'Newspaper', entityId: n.id, metadata: { page: pageNumber, group, articleId: a.id } });
    const page = await this.page(newspaperId, pageNumber, 'web', u);
    return { ...page, warnings: [...(!a.featuredMediaId && target.some((b) => b.type === 'IMAGE') ? ['This story has no photograph; the image block stays empty.'] : []), ...(elsewhere.length ? [`This story is also on page ${[...new Set(elsewhere.map((e) => e.pageBlock.page.pageNumber))].join(', ')}.`] : [])] };
  }

  /** Fills a story slot with text typed on the page (and an uploaded photo), without an Article. */
  async writeStory(newspaperId: string, pageNumber: number, dto: WriteStoryDto, u: AuthenticatedUser) {
    const n = await this.issueFor(newspaperId);
    this.assertEditable(n, u);
    const p = await this.pageRow(newspaperId, pageNumber);
    const target = this.groupBlocks(await this.prisma.pageBlock.findMany({ where: { pageId: p.id } }), dto.group);
    if (!target.length) throw new NotFoundException({ message: `No story slot “${dto.group}” on this page`, code: 'GROUP_NOT_FOUND' });
    if (dto.mediaId) {
      const m = await this.prisma.media.findUnique({ where: { id: dto.mediaId } });
      if (!m || m.kind !== 'IMAGE') throw new BadRequestException({ message: 'Choose an uploaded photo', code: 'INVALID_MEDIA' });
    }
    // Paragraphs: blank lines (or single line breaks) separate them; a line starting "## " is a crosshead.
    const paragraphs = (dto.body ?? '')
      .replace(/\r\n?/g, '\n')
      .split(/\n+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('## ') ? { text: t.slice(3).trim(), kind: 'h' } : { text: t, kind: 'p' }));
    if (!dto.headline && !paragraphs.length) throw new BadRequestException({ message: 'Write at least a headline or the story text.', code: 'EMPTY_STORY' });
    const texts = target.filter((b) => b.type === 'TEXT_FLOW');
    const head = threadHead(texts) ?? undefined;
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, p.id, dto.expectedRevision);
      await tx.articlePlacement.deleteMany({ where: { pageBlockId: { in: target.map((b) => b.id) } } });
      for (const b of target) {
        const { articleVersion: _v, ...c } = contentOf(b);
        let text: string | null | undefined;
        let paras: { text: string; kind: string }[] | null | undefined;
        let mediaId: string | null | undefined;
        if (b.type === 'HEADLINE') text = dto.headline ?? null;
        else if (b.type === 'SUBHEADLINE') text = dto.deck ?? null;
        else if (b.type === 'KICKER' && !c.props?.['text']) text = dto.kicker ?? null;
        else if (b.type === 'BYLINE') text = dto.byline ?? null;
        else if (b.type === 'CAPTION') text = dto.caption ?? null;
        else if (b.type === 'TEXT_FLOW') paras = b.id === head?.id ? paragraphs : null;
        else if (b.type === 'IMAGE') mediaId = dto.mediaId ?? null;
        await tx.pageBlock.update({
          where: { id: b.id },
          data: { articleId: null, ...(mediaId !== undefined ? { mediaId } : {}), content: { ...c, ...(text !== undefined ? { text } : {}), ...(paras !== undefined ? { paragraphs: paras } : {}) } as Prisma.InputJsonValue },
        });
      }
      if (n.status === 'DRAFT') await tx.newspaper.update({ where: { id: n.id }, data: { status: 'IN_DESIGN' } });
    });
    await this.audit.log({ action: 'issue.story.write', actorId: u.id, entityType: 'Newspaper', entityId: n.id, metadata: { page: pageNumber, group: dto.group, words: paragraphs.reduce((k, x) => k + x.text.split(/\s+/).length, 0), photo: Boolean(dto.mediaId) } });
    return this.page(newspaperId, pageNumber, 'web', u);
  }

  async unplace(newspaperId: string, pageNumber: number, group: string, expectedRevision: number, u: AuthenticatedUser) {
    const n = await this.issueFor(newspaperId);
    this.assertEditable(n, u);
    const p = await this.pageRow(newspaperId, pageNumber);
    const target = this.groupBlocks(await this.prisma.pageBlock.findMany({ where: { pageId: p.id } }), group);
    if (!target.length) throw new NotFoundException({ message: `No story slot “${group}” on this page`, code: 'GROUP_NOT_FOUND' });
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, p.id, expectedRevision);
      const h = this.headOf(target);
      if (h) {
        await this.clearContinuationFrom(tx, h.id);
        await this.detachFromSource(tx, h);
      }
      await tx.articlePlacement.deleteMany({ where: { pageBlockId: { in: target.map((b) => b.id) } } });
      const extraBlocks = target.filter((b) => contentOf(b).props?.['extraPhoto']);
      if (extraBlocks.length) await tx.pageBlock.deleteMany({ where: { id: { in: extraBlocks.map((b) => b.id) } } });
      for (const b of target.filter((x) => !extraBlocks.includes(x))) {
        const { text: _t, paragraphs: _p, articleVersion: _v, continuation: _c, ...rest } = contentOf(b);
        if (rest.props?.['extraPhotos']) rest.props = Object.fromEntries(Object.entries(rest.props).filter(([k]) => k !== 'extraPhotos'));
        await tx.pageBlock.update({ where: { id: b.id }, data: { articleId: null, ...(b.type === 'IMAGE' ? { mediaId: null } : {}), content: rest as Prisma.InputJsonValue } });
      }
    });
    await this.audit.log({ action: 'issue.story.unplace', actorId: u.id, entityType: 'Newspaper', entityId: n.id, metadata: { page: pageNumber, group } });
    return this.page(newspaperId, pageNumber, 'web', u);
  }

  // ── Automatic layout ────────────────────────────────────────
  /** Automatic / manual mode of a page (manual: placed stories are not fitted automatically). */
  async setAutoMode(newspaperId: string, pageNumber: number, on: boolean, u: AuthenticatedUser) {
    const n = await this.issueFor(newspaperId);
    this.assertEditable(n, u);
    const p = await this.pageRow(newspaperId, pageNumber);
    await this.prisma.newspaperPage.update({ where: { id: p.id }, data: { autoLayout: on } });
    return this.page(newspaperId, pageNumber, 'web', u);
  }

  /** Keeps the page as it was before an automatic layout, for "Reset auto layout". */
  async saveAutoBackup(newspaperId: string, pageNumber: number, dto: { revision: number; blocks: unknown[] }, u: AuthenticatedUser) {
    const n = await this.issueFor(newspaperId);
    this.assertEditable(n, u);
    const p = await this.pageRow(newspaperId, pageNumber);
    const ids = new Set((await this.prisma.pageBlock.findMany({ where: { pageId: p.id }, select: { id: true } })).map((b) => b.id));
    const blocks = dto.blocks.filter((b): b is Record<string, unknown> => typeof b === 'object' && b !== null && ids.has(String((b as { id?: unknown }).id)));
    const size = JSON.stringify(blocks).length;
    if (size > 2_000_000) throw new BadRequestException({ message: 'Backup too large', code: 'BACKUP_TOO_LARGE' });
    await this.prisma.newspaperPage.update({ where: { id: p.id }, data: { autoLayoutBackup: { at: new Date().toISOString(), revision: dto.revision, blocks } as Prisma.InputJsonValue } });
    return { ok: true };
  }

  /** Thread head of a story group (the frame no other frame flows into). */
  private headOf<T extends { id: string; type: string; nextBlockId: string | null }>(group: T[]) {
    return threadHead(group);
  }

  /**
   * Continues a story that does not fit onto another page: the next page (after this one, same
   * language) with a free story space, or `targetPage`. The text there is always the rest of the
   * story after `split`, so it re-flows when the first page changes; jump lines show live page numbers.
   */
  async continueStory(newspaperId: string, pageNumber: number, dto: { group: string; expectedRevision: number; paragraph: number; offset: number; targetPage?: number }, u: AuthenticatedUser) {
    const n = await this.issueFor(newspaperId);
    this.assertEditable(n, u);
    const p = await this.pageRow(newspaperId, pageNumber);
    const all = await this.prisma.pageBlock.findMany({ where: { pageId: p.id } });
    const group = this.groupBlocks(all, dto.group);
    const head = this.headOf(group);
    if (!head) throw new NotFoundException({ message: `No story text in “${dto.group}” on this page`, code: 'GROUP_NOT_FOUND' });
    const hc = contentOf(head);
    const split = { paragraph: dto.paragraph, offset: dto.offset };
    const existing = hc.continuation?.toBlockId ? await this.prisma.pageBlock.findFirst({ where: { id: hc.continuation.toBlockId, page: { newspaperId: n.id } }, include: { page: { select: { pageNumber: true } } } }) : null;
    if (existing) {
      await this.prisma.$transaction(async (tx) => {
        await this.bump(tx, p.id, dto.expectedRevision);
        await tx.pageBlock.update({ where: { id: head.id }, data: { content: { ...hc, continuation: { ...hc.continuation, split } } as Prisma.InputJsonValue } });
      });
      return { page: await this.page(newspaperId, pageNumber, 'web', u), targetPage: existing.page.pageNumber };
    }
    const language = p.language ?? n.language;
    const candidates = await this.prisma.newspaperPage.findMany({
      where: { newspaperId: n.id, ...(dto.targetPage ? { pageNumber: dto.targetPage } : { pageNumber: { gt: pageNumber } }) },
      orderBy: { pageNumber: 'asc' },
      include: { blocks: true },
    });
    let target: { page: (typeof candidates)[number]; group: (typeof all) } | null = null;
    for (const cp of candidates) {
      if ((cp.language ?? n.language) !== language || cp.id === p.id) continue;
      const groups = new Map<string, typeof all>();
      for (const b of cp.blocks) {
        const g = contentOf(b).slot?.group;
        if (!g || contentOf(b).slot?.kind === 'ad') continue;
        groups.set(g, [...(groups.get(g) ?? []), b]);
      }
      const free = [...groups.values()].filter((g) => g.some((b) => b.type === 'TEXT_FLOW') && !g.some((b) => b.articleId || b.isProtected || contentOf(b).text || (contentOf(b).paragraphs ?? []).length || contentOf(b).continuation?.fromBlockId));
      // The free space with the most text area takes the continuation.
      const best = free.sort((a, b) => b.filter((x) => x.type === 'TEXT_FLOW').reduce((s, x) => s + x.widthMm * x.heightMm, 0) - a.filter((x) => x.type === 'TEXT_FLOW').reduce((s, x) => s + x.widthMm * x.heightMm, 0))[0];
      if (best) {
        target = { page: cp, group: best };
        break;
      }
    }
    if (!target) throw new ConflictException({ message: dto.targetPage ? `Page ${dto.targetPage} has no free story space for the continuation.` : 'No later page has a free story space. Add a page (or free a story space) and continue again.', code: 'NO_FREE_SPACE' });
    const tHead = this.headOf(target.group)!;
    const article = head.articleId ? await this.prisma.article.findUnique({ where: { id: head.articleId }, select: { id: true, headline: true } }) : null;
    const headlineText = contentOf(group.find((b) => b.type === 'HEADLINE') ?? { content: null }).text ?? article?.headline ?? null;
    const prevOrder = head.articleId ? ((await this.prisma.articlePlacement.findFirst({ where: { newspaperId: n.id, articleId: head.articleId, pageBlockId: head.id } }))?.continuationOrder ?? 0) : 0;
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, p.id, dto.expectedRevision);
      await tx.newspaperPage.update({ where: { id: target!.page.id }, data: { revision: { increment: 1 } } });
      await tx.pageBlock.update({ where: { id: head.id }, data: { content: { ...hc, continuation: { ...(hc.continuation ?? {}), toBlockId: tHead.id, split } } as Prisma.InputJsonValue } });
      for (const b of target!.group) {
        const c = contentOf(b);
        const patch: BlockContent = { ...c };
        if (b.type === 'HEADLINE') patch.text = headlineText;
        if (b.id === tHead.id) patch.continuation = { fromBlockId: head.id };
        // The continuation repeats only the headline: no second photo, deck or byline.
        await tx.pageBlock.update({ where: { id: b.id }, data: { articleId: head.articleId, ...(b.type === 'IMAGE' ? { mediaId: null } : {}), content: patch as Prisma.InputJsonValue } });
        if (head.articleId) await tx.articlePlacement.create({ data: { newspaperId: n.id, articleId: head.articleId, pageBlockId: b.id, continuationOrder: prevOrder + 1, placedById: u.id } });
      }
    });
    await this.audit.log({ action: 'issue.story.continue', actorId: u.id, entityType: 'Newspaper', entityId: n.id, metadata: { from: pageNumber, to: target.page.pageNumber, group: dto.group } });
    return { page: await this.page(newspaperId, pageNumber, 'web', u), targetPage: target.page.pageNumber };
  }

  /** Ends a continuation that starts at `headId` (and any continuation of the continuation). */
  private async clearContinuationFrom(tx: Prisma.TransactionClient, headId: string, depth = 0): Promise<void> {
    if (depth > 20) return;
    const head = await tx.pageBlock.findUnique({ where: { id: headId } });
    const to = head ? contentOf(head).continuation?.toBlockId : null;
    if (!head || !to) return;
    const tb = await tx.pageBlock.findUnique({ where: { id: to } });
    if (tb) {
      await this.clearContinuationFrom(tx, tb.id, depth + 1);
      const g = contentOf(tb).slot?.group;
      const groupBlocks = g ? await tx.pageBlock.findMany({ where: { pageId: tb.pageId } }).then((bs) => bs.filter((x) => contentOf(x).slot?.group === g)) : [tb];
      await tx.articlePlacement.deleteMany({ where: { pageBlockId: { in: groupBlocks.map((x) => x.id) } } });
      for (const x of groupBlocks) {
        const { text: _t, paragraphs: _p, articleVersion: _v, continuation: _c, ...rest } = contentOf(x);
        await tx.pageBlock.update({ where: { id: x.id }, data: { articleId: null, ...(x.type === 'IMAGE' ? { mediaId: null } : {}), content: rest as Prisma.InputJsonValue } });
      }
      await tx.newspaperPage.update({ where: { id: tb.pageId }, data: { revision: { increment: 1 } } });
    }
    const { continuation: _c, ...rest } = contentOf(head);
    await tx.pageBlock.update({ where: { id: head.id }, data: { content: rest as Prisma.InputJsonValue } });
  }

  /** A continuation space is reused or emptied: the story it continued no longer points to it. */
  private async detachFromSource(tx: Prisma.TransactionClient, head: { content: unknown }) {
    const from = contentOf(head).continuation?.fromBlockId;
    const src = from ? await tx.pageBlock.findUnique({ where: { id: from } }) : null;
    if (!src) return;
    const { continuation: _c, ...rest } = contentOf(src);
    await tx.pageBlock.update({ where: { id: src.id }, data: { content: rest as Prisma.InputJsonValue } });
    await tx.newspaperPage.update({ where: { id: src.pageId }, data: { revision: { increment: 1 } } });
  }

  /** Removes the continuation of a story group (the continued text goes back to being overset on its first page). */
  async stopContinuation(newspaperId: string, pageNumber: number, group: string, expectedRevision: number, u: AuthenticatedUser) {
    const n = await this.issueFor(newspaperId);
    this.assertEditable(n, u);
    const p = await this.pageRow(newspaperId, pageNumber);
    const head = this.headOf(this.groupBlocks(await this.prisma.pageBlock.findMany({ where: { pageId: p.id } }), group));
    if (!head) throw new NotFoundException({ message: `No story text in “${group}”`, code: 'GROUP_NOT_FOUND' });
    await this.prisma.$transaction(async (tx) => {
      await this.bump(tx, p.id, expectedRevision);
      await this.clearContinuationFrom(tx, head.id);
    });
    return this.page(newspaperId, pageNumber, 'web', u);
  }

  /** Stories that can be placed in this issue (same language, approved or later), with where they already are. */
  async stories(newspaperId: string, q?: string, language?: string) {
    const n = await this.issueFor(newspaperId);
    const term = q?.trim().slice(0, 100);
    const rows = await this.prisma.article.findMany({
      where: { language: language === 'en' || language === 'hi' ? language : n.language, status: { in: [...PLACEABLE] }, ...(term ? { headline: { contains: term, mode: 'insensitive' } } : {}) },
      orderBy: [{ publishedAt: 'desc' }, { updatedAt: 'desc' }],
      take: 40,
      select: { id: true, headline: true, status: true, wordCount: true, featuredMediaId: true, publishedAt: true, category: { select: { slug: true } }, placements: { where: { newspaperId: n.id }, select: { pageBlock: { select: { page: { select: { pageNumber: true } } } } } } },
    });
    return rows.map(({ placements, ...r }) => ({ ...r, hasPhoto: Boolean(r.featuredMediaId), onPages: [...new Set(placements.map((x) => x.pageBlock.page.pageNumber))].sort() }));
  }
}
