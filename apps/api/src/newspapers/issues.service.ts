import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { generateScheduledIssues, type Prisma } from '@trieagle/database';
import { canEditIssue, checkIssueTransition, issueActionsFor, type IssueStatusKey } from '@trieagle/shared';
import { nextDocumentNumber } from '../commercial/sequence.js';
import { materializePage, variantSpecSchema } from '@trieagle/template-schema';
import { bodyToParagraphs } from '@trieagle/validation';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface IssueCheck {
  level: 'error' | 'warning';
  code: string;
  message: string;
  page?: number;
}

/** Imprint particulars that must be present (wording itself comes from the profile, reviewed by counsel). */
const IMPRINT_FIELDS = ['ownerName', 'publisherName', 'printerName', 'printingPress', 'placeOfPrinting', 'placeOfPublication', 'editorName'] as const;
const PLACEABLE = ['APPROVED', 'SCHEDULED', 'PUBLISHED'];

/** Which sections feed which page when auto-filling. */
const ROLE_SECTIONS: Record<string, string[]> = {
  FRONT: [],
  NATIONAL_STATE: ['national', 'state', 'politics', 'legal', 'investigation', 'world'],
  CITY_REGIONAL: ['city', 'maharashtra', 'education', 'lifestyle', 'investigation'],
  BACK: ['sports', 'business', 'technology', 'entertainment'],
  INSIDE: ['world', 'business', 'technology', 'entertainment', 'lifestyle', 'education', 'national'],
};

interface Content {
  slot?: { kind: string; priority: number; group?: string } | null;
  text?: string | null;
  paragraphs?: unknown;
  articleVersion?: number;
  props?: Record<string, unknown>;
}
const contentOf = (b: { content: unknown }) => (b.content ?? {}) as Content;

@Injectable()
export class IssuesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private async issue(id: string) {
    const n = await this.prisma.newspaper.findUnique({ where: { id }, include: { edition: true, templateVersion: true } });
    if (!n) throw new NotFoundException();
    return n;
  }

  /** Server-side checks of an issue. Text overflow is measured by the layout engine (designer, preflight). */
  async checks(id: string, forStage: 'complete' | 'compliance' | 'any' = 'any'): Promise<IssueCheck[]> {
    const n = await this.issue(id);
    const out: IssueCheck[] = [];
    const profile = await this.prisma.publicationProfile.findUnique({ where: { publicationId: n.publicationId } });
    const missing = profile ? IMPRINT_FIELDS.filter((f) => !String(profile[f] ?? '').trim()) : [...IMPRINT_FIELDS];
    if (!profile?.imprintTemplate?.trim() || missing.length) out.push({ level: 'error', code: 'IMPRINT_INCOMPLETE', message: `Imprint incomplete: ${[...(profile?.imprintTemplate?.trim() ? [] : ['imprint wording']), ...missing].join(', ')}. Complete the publication profile in Settings.` });
    if (profile && (profile.registrationNumber || profile.registrationStatement) && !profile.registrationVerified)
      out.push({ level: forStage === 'compliance' ? 'error' : 'warning', code: 'REGISTRATION_UNVERIFIED', message: 'Registration details on the masthead have not been verified by the publisher.' });

    const pages = await this.prisma.newspaperPage.findMany({ where: { newspaperId: id }, orderBy: { pageNumber: 'asc' }, include: { blocks: { include: { article: { select: { id: true, status: true, version: true, headline: true } }, adPlacement: true } } } });
    const blocks = pages.flatMap((p) => p.blocks.map((b) => ({ ...b, pageNumber: p.pageNumber })));
    if (!blocks.some((b) => b.type === 'MASTHEAD' && b.pageNumber === 1 && !b.isHidden)) out.push({ level: 'error', code: 'MASTHEAD_MISSING', message: 'The front page has no visible masthead.', page: 1 });
    if (!blocks.some((b) => b.type === 'IMPRINT' && !b.isHidden)) out.push({ level: 'error', code: 'IMPRINT_BLOCK_MISSING', message: 'No visible imprint block in the issue.' });
    for (const b of blocks.filter((x) => x.isProtected && x.isHidden)) out.push({ level: 'error', code: 'PROTECTED_HIDDEN', message: `Protected zone “${b.name}” is hidden.`, page: b.pageNumber });
    // Stories pulled from the website after they were placed (unpublish = PUBLISHED → APPROVED).
    const placements = await this.prisma.articlePlacement.findMany({ where: { newspaperId: id }, select: { articleId: true, placedAt: true } });
    const placedAt = new Map<string, Date>();
    for (const pl of placements) if (!placedAt.has(pl.articleId) || pl.placedAt < placedAt.get(pl.articleId)!) placedAt.set(pl.articleId, pl.placedAt);
    const withdrawals = placements.length
      ? await this.prisma.articleWorkflowEvent.findMany({ where: { articleId: { in: [...placedAt.keys()] }, fromStatus: 'PUBLISHED', toStatus: { not: 'PUBLISHED' } }, orderBy: { createdAt: 'desc' } })
      : [];
    const withdrawn = new Map(withdrawals.filter((w) => w.createdAt > placedAt.get(w.articleId)!).map((w) => [w.articleId, w.comment]));
    const seen = new Set<string>();
    for (const b of blocks) {
      if (!b.article || seen.has(`${b.pageNumber}-${b.article.id}`)) continue;
      seen.add(`${b.pageNumber}-${b.article.id}`);
      if (withdrawn.has(b.article.id) && b.article.status !== 'PUBLISHED') out.push({ level: 'error', code: 'STORY_WITHDRAWN', message: `“${b.article.headline}” was withdrawn from the website after it was placed${withdrawn.get(b.article.id) ? ` (${withdrawn.get(b.article.id)})` : ''}. Confirm with the desk, then remove or re-place it.`, page: b.pageNumber });
      else if (!PLACEABLE.includes(b.article.status)) out.push({ level: 'error', code: 'STORY_WITHDRAWN', message: `“${b.article.headline}” is no longer approved (${b.article.status.toLowerCase()}). Remove or replace it.`, page: b.pageNumber });
      else if (contentOf(b).articleVersion !== undefined && contentOf(b).articleVersion !== b.article.version) out.push({ level: 'warning', code: 'STORY_CHANGED', message: `“${b.article.headline}” was edited after it was placed.`, page: b.pageNumber });
    }
    const groups = new Map<string, { page: number; filled: boolean }>();
    for (const b of blocks) {
      const g = contentOf(b).slot?.group;
      if (!g || contentOf(b).slot?.kind === 'ad' || b.isHidden) continue;
      const key = `${b.pageNumber}:${g}`;
      const filled = Boolean(b.articleId || contentOf(b).text || b.mediaId);
      groups.set(key, { page: b.pageNumber, filled: (groups.get(key)?.filled ?? false) || filled });
    }
    const empty = [...groups.values()].filter((g) => !g.filled);
    for (const p of new Set(empty.map((e) => e.page))) out.push({ level: 'warning', code: 'EMPTY_SLOTS', message: `${empty.filter((e) => e.page === p).length} story slot(s) are still empty.`, page: p });

    const booked = await this.printBookings(n);
    const unplaced = booked.filter((b) => !b.placements.some((pl) => blocks.some((x) => x.id === pl.pageBlockId)));
    for (const b of unplaced) out.push({ level: forStage === 'compliance' ? 'error' : 'warning', code: 'AD_NOT_PLACED', message: `Booked advertisement ${b.bookingNumber} (${b.advertiser.companyName}) is not placed.` });
    return out;
  }

  private printBookings(n: { editionId: string; issueDate: Date }) {
    return this.prisma.adBooking.findMany({
      where: { channel: 'PRINT', editionId: n.editionId, publishDate: n.issueDate, status: { in: ['CONFIRMED', 'PLACED'] } },
      include: { advertiser: { select: { companyName: true } }, creatives: { where: { status: 'APPROVED' }, orderBy: { version: 'desc' }, take: 1 }, placements: true },
      orderBy: { bookingNumber: 'asc' },
    });
  }

  /** Full snapshot of the issue's pages and blocks (stored immutably). */
  private async snapshot(tx: Prisma.TransactionClient, id: string) {
    const n = await tx.newspaper.findUniqueOrThrow({ where: { id } });
    const pages = await tx.newspaperPage.findMany({ where: { newspaperId: id }, orderBy: { pageNumber: 'asc' }, include: { blocks: { orderBy: [{ zIndex: 'asc' }, { createdAt: 'asc' }] } } });
    return { issueVersion: n.currentVersion, status: n.status, templateVersionId: n.templateVersionId, takenAt: new Date().toISOString(), pages } as unknown as Prisma.InputJsonValue;
  }

  /** Validates a requested move (status, permissions, reason) without changing anything. */
  async checkMove(id: string, action: string, comment: string | undefined, u: AuthenticatedUser) {
    const n = await this.issue(id);
    const check = checkIssueTransition(action, n.status as IssueStatusKey, u.permissions, comment);
    if (!check.ok) throw check.code === 'FORBIDDEN' ? new ForbiddenException({ message: check.message, code: check.code }) : new BadRequestException({ message: check.message, code: check.code });
    return { n, t: check.transition };
  }

  /** Server-side issue checks as a gate; throws with the list of errors. */
  async assertChecks(id: string, stage: 'complete' | 'compliance') {
    const errors = (await this.checks(id, stage)).filter((c) => c.level === 'error');
    if (errors.length) throw new ConflictException({ message: `The issue is not ready (${errors.length} problem${errors.length === 1 ? '' : 's'} to fix)`, code: 'ISSUE_CHECKS_FAILED', details: errors });
  }

  /**
   * Applies a workflow move after the caller has run its gates (see IssueWorkflowService):
   * status change (compare-and-swap), immutable snapshot with a submission reference,
   * review record, audit entry and notifications.
   */
  async applyTransition(id: string, action: string, comment: string | undefined, pages: number[], u: AuthenticatedUser) {
    const { n, t } = await this.checkMove(id, action, comment, u);
    let reference: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.newspaper.updateMany({
        where: { id, status: n.status },
        data: {
          status: t.to,
          ...(t.newVersion ? { currentVersion: { increment: 1 }, approvedById: null, approvedAt: null } : {}),
          ...(t.to === 'PUBLISHED' ? { approvedById: u.id, approvedAt: new Date(), publishedAt: new Date() } : {}),
        },
      });
      if (moved.count === 0) throw new ConflictException({ message: 'The issue changed meanwhile. Reload and try again.', code: 'STATUS_CONFLICT' });
      if (action === 'submit') reference = await nextDocumentNumber(tx, 'submission');
      if (t.snapshot) {
        const last = await tx.newspaperVersion.aggregate({ where: { newspaperId: id }, _max: { version: true } });
        await tx.newspaperVersion.create({ data: { newspaperId: id, version: (last._max.version ?? 0) + 1, snapshot: await this.snapshot(tx, id), reason: comment?.trim() || t.label, statusAtSnapshot: t.to, createdById: u.id, reference } });
      }
      const current = await tx.newspaper.findUniqueOrThrow({ where: { id }, select: { currentVersion: true } });
      await tx.issueReview.create({ data: { newspaperId: id, issueVersion: current.currentVersion, action: action.toUpperCase(), notes: comment?.trim() || null, pages, reviewerId: u.id } });
    });
    await this.audit.log({ action: `issue.${action}`, actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { from: n.status, to: t.to, comment: comment ?? null, pages, reference, roles: u.roles.map((r) => r.key) } });

    const name = `${n.edition.name} No. ${n.issueNumber} (${n.issueDate.toISOString().slice(0, 10)}, ${n.language === 'hi' ? 'Hindi' : 'English'})`;
    if (action === 'submit') {
      // The approval queue is the source of truth; the notification is a convenience.
      await this.notifications.toPermission('issues.approve', { type: 'issue-submitted', title: `New newspaper for approval: ${name}`, body: reference ? `Reference ${reference}` : undefined, link: `/super-admin/approvals` }, u.id);
    } else {
      const submitter = await this.prisma.issueReview.findFirst({ where: { newspaperId: id, action: 'SUBMIT' }, orderBy: { createdAt: 'desc' } });
      const people = [...new Set([submitter?.reviewerId, n.assignedDesignerId, n.assignedEditorId].filter((x): x is string => Boolean(x) && x !== u.id))];
      const titles: Record<string, string> = {
        request_corrections: `Corrections requested: ${name}`,
        reject: `Rejected: ${name}`,
        approve_publish: `Approved and published: ${name}`,
        allow_resubmission: `You may resubmit: ${name}`,
        archive: `Archived: ${name}`,
      };
      if (people.length) await this.notifications.toUsers(people, { type: 'issue-review', title: titles[action] ?? `${t.label}: ${name}`, body: [comment, pages.length ? `Pages: ${pages.join(', ')}` : null].filter(Boolean).join(' · ') || undefined, link: `/issues/${id}` });
    }
    return { reference };
  }

  /** Super Admin approval queue: everything that has been submitted at least once. */
  async approvals(q: { status?: string; language?: string; editionId?: string; from?: string; to?: string }) {
    const statuses = ['PENDING_APPROVAL', 'REVISION_REQUESTED', 'REJECTED', 'PUBLISHED', 'ARCHIVED'];
    const where: Prisma.NewspaperWhereInput = {
      status: q.status && statuses.includes(q.status) ? (q.status as never) : { in: statuses as never[] },
      reviews: { some: { action: 'SUBMIT' } },
      ...(q.language === 'en' || q.language === 'hi' ? { language: q.language } : {}),
      ...(q.editionId ? { editionId: q.editionId } : {}),
      ...(q.from || q.to ? { issueDate: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T00:00:00Z`) } : {}) } } : {}),
    };
    const rows = await this.prisma.newspaper.findMany({
      where,
      orderBy: [{ issueDate: 'asc' }],
      take: 200,
      include: {
        edition: { select: { name: true } },
        templateVersion: { select: { version: true, template: { select: { familyKey: true, name: true } } } },
        reviews: { orderBy: { createdAt: 'desc' }, take: 10 },
        versions: { where: { reference: { not: null } }, orderBy: { version: 'desc' }, take: 1, select: { reference: true } },
      },
    });
    const ids = [...new Set(rows.flatMap((r) => r.reviews.map((v) => v.reviewerId)))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })).map((p) => [p.id, p.displayName]));
    const today = new Date(new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10) + 'T00:00:00Z');
    return rows.map((n) => {
      const sub = n.reviews.find((r) => r.action === 'SUBMIT');
      const days = Math.round((n.issueDate.getTime() - today.getTime()) / 86_400_000);
      return {
        id: n.id,
        title: n.title ?? `${n.edition.name} No. ${n.issueNumber}`,
        edition: n.edition.name,
        language: n.language,
        issueDate: n.issueDate,
        pageCount: n.pageCount,
        template: n.templateVersion ? `${n.templateVersion.template.familyKey} ${n.templateVersion.template.name}` : null,
        status: n.status,
        version: n.currentVersion,
        reference: n.versions[0]?.reference ?? null,
        submittedBy: sub ? (names.get(sub.reviewerId) ?? null) : null,
        submittedAt: sub?.createdAt ?? null,
        resubmission: n.reviews.filter((r) => r.action === 'SUBMIT').length > 1,
        lastReview: n.reviews.find((r) => r.action !== 'SUBMIT') ?? null,
        updatedAt: n.updatedAt,
        priority: n.status !== 'PENDING_APPROVAL' ? null : days <= 0 ? 'urgent' : days === 1 ? 'high' : 'normal',
      };
    });
  }

  async pendingCount() {
    return { pending: await this.prisma.newspaper.count({ where: { status: 'PENDING_APPROVAL' } }) };
  }

  /** Status counts for the signed-in admin's own issues (created or submitted by them). */
  async mine(u: AuthenticatedUser) {
    const rows = await this.prisma.newspaper.groupBy({ by: ['status'], where: { OR: [{ createdById: u.id }, { assignedDesignerId: u.id }, { reviews: { some: { reviewerId: u.id, action: 'SUBMIT' } } }] }, _count: { _all: true } });
    return Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
  }

  async summary(id: string, u: AuthenticatedUser) {
    const n = await this.prisma.newspaper.findUniqueOrThrow({
      where: { id },
      include: {
        assignedEditor: { select: { id: true, displayName: true } },
        assignedDesigner: { select: { id: true, displayName: true } },
        versions: { orderBy: { version: 'desc' }, select: { version: true, reason: true, reference: true, statusAtSnapshot: true, createdAt: true, createdById: true } },
        reviews: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...n.reviews.map((r) => r.reviewerId), ...n.versions.map((v) => v.createdById)] } }, select: { id: true, displayName: true } })).map((p) => [p.id, p.displayName]));
    return {
      id: n.id,
      status: n.status,
      currentVersion: n.currentVersion,
      deadlineAt: n.deadlineAt,
      approvedAt: n.approvedAt,
      publishedAt: n.publishedAt,
      assignedEditor: n.assignedEditor,
      assignedDesigner: n.assignedDesigner,
      actions: issueActionsFor(n.status as IssueStatusKey, u.permissions),
      editable: canEditIssue(n.status, u.permissions),
      versions: n.versions.map((v) => ({ ...v, by: people.get(v.createdById) ?? null })),
      reviews: n.reviews.map((r) => ({ ...r, by: people.get(r.reviewerId) ?? null })),
      checks: await this.checks(id),
    };
  }

  async version(id: string, version: number) {
    const v = await this.prisma.newspaperVersion.findUnique({ where: { newspaperId_version: { newspaperId: id, version } } });
    if (!v) throw new NotFoundException();
    return v;
  }

  async assign(id: string, dto: { assignedEditorId?: string | null; assignedDesignerId?: string | null; deadlineAt?: Date | null; title?: string | null; volumeNumber?: number | null }, u: AuthenticatedUser) {
    await this.issue(id);
    const need = async (userId: string | null | undefined, perm: string, label: string) => {
      if (!userId) return;
      const usr = await this.prisma.user.findFirst({ where: { id: userId, status: 'ACTIVE', roles: { some: { role: { permissions: { some: { permission: { key: perm } } } } } } } });
      if (!usr) throw new BadRequestException({ message: `The ${label} must be an active user who can ${perm === 'designer.use' ? 'use the designer' : 'review issues'}`, code: 'INVALID_ASSIGNEE' });
    };
    await need(dto.assignedDesignerId, 'designer.use', 'designer');
    await need(dto.assignedEditorId, 'issues.read', 'editor');
    const data = Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));
    await this.prisma.newspaper.update({ where: { id }, data });
    await this.audit.log({ action: 'issue.assign', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { fields: Object.keys(data) } });
    const notify = [dto.assignedDesignerId, dto.assignedEditorId].filter((x): x is string => Boolean(x) && x !== u.id);
    if (notify.length) await this.notifications.toUsers(notify, { type: 'issue', title: 'You have been assigned to an issue', body: undefined, link: `/issues/${id}` });
    return this.summary(id, u);
  }

  private assertEditable(n: { status: string }, u: AuthenticatedUser) {
    if (!canEditIssue(n.status, u.permissions)) throw new ConflictException({ message: n.status === 'PENDING_APPROVAL' ? 'This issue is with the Super Admin for approval and cannot be changed now.' : 'This issue can no longer be edited (rejected, published or archived issues are kept as they are).', code: 'ISSUE_LOCKED' });
  }

  /** Adds pages in multiples of four (inside pages before the back page), built from the template's inside designs. */
  async addPages(id: string, count: number, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    if (count % 4 !== 0 || count < 4 || n.pageCount + count > 64) throw new BadRequestException({ message: 'Pages are added in multiples of four (up to 64 pages)', code: 'PAGE_COUNT' });
    if (!n.templateVersion) throw new BadRequestException({ message: 'Issue has no template', code: 'NO_TEMPLATE' });
    const variant = variantSpecSchema.parse(n.templateVersion.spec);
    const insides = variant.pages.filter((p) => p.role !== 'FRONT' && p.role !== 'BACK');
    const backNo = n.pageCount;
    await this.prisma.$transaction(async (tx) => {
      // Move the back page to the end (via a temporary number to respect the unique key).
      const back = await tx.newspaperPage.findUniqueOrThrow({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber: backNo } } });
      await tx.newspaperPage.update({ where: { id: back.id }, data: { pageNumber: 10_000 } });
      for (let i = 0; i < count; i++) {
        const spec = insides[i % insides.length]!;
        const p = materializePage(variant, { ...spec, role: 'INSIDE' });
        const page = await tx.newspaperPage.create({ data: { newspaperId: id, pageNumber: backNo + i, role: 'INSIDE', widthMm: p.widthMm, heightMm: p.heightMm, bleedMm: p.bleedMm, grid: p.grid as unknown as Prisma.InputJsonValue, background: p.background } });
        await tx.pageBlock.createMany({ data: p.blocks.map((b) => ({ id: b.id, pageId: page.id, type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, protectedReason: b.protectedReason, style: b.style as unknown as Prisma.InputJsonValue, content: b.content as unknown as Prisma.InputJsonValue })) });
        for (const b of p.blocks.filter((x) => x.nextBlockId)) await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: b.nextBlockId } });
      }
      await tx.newspaperPage.update({ where: { id: back.id }, data: { pageNumber: backNo + count } });
      await tx.newspaper.update({ where: { id }, data: { pageCount: n.pageCount + count, status: n.status === 'DRAFT' ? 'IN_DESIGN' : n.status } });
    });
    await this.audit.log({ action: 'issue.pages.add', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { count, pageCount: n.pageCount + count } });
    return { pageCount: n.pageCount + count };
  }

  /** Removes the last `count` inside pages (never the front or back page, never pages carrying placed advertisements). */
  async removePages(id: string, count: number, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    if (count % 4 !== 0 || n.pageCount - count < 4) throw new BadRequestException({ message: 'Pages are removed in multiples of four; an issue keeps at least four pages', code: 'PAGE_COUNT' });
    const victims = await this.prisma.newspaperPage.findMany({ where: { newspaperId: id, pageNumber: { gt: n.pageCount - 1 - count, lt: n.pageCount } }, include: { blocks: { include: { adPlacement: true } } } });
    if (victims.some((p) => p.role !== 'INSIDE')) throw new BadRequestException({ message: 'Only added inside pages can be removed', code: 'PAGE_ROLE' });
    if (victims.some((p) => p.blocks.some((b) => b.adPlacement))) throw new ConflictException({ message: 'A page to be removed carries a placed advertisement. Move the advertisement first.', code: 'ADS_ON_PAGE' });
    await this.prisma.$transaction(async (tx) => {
      await tx.newspaperPage.deleteMany({ where: { id: { in: victims.map((v) => v.id) } } });
      await tx.newspaperPage.update({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber: n.pageCount } }, data: { pageNumber: n.pageCount - count } });
      await tx.newspaper.update({ where: { id }, data: { pageCount: n.pageCount - count } });
    });
    await this.audit.log({ action: 'issue.pages.remove', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { count } });
    return { pageCount: n.pageCount - count };
  }

  /**
   * Fills EMPTY story slots with approved stories in the issue's language. Front page:
   * featured / breaking first. Inside pages: sections matching the page role. Stories
   * tagged for the issue's edition rank first; slots with a photo prefer stories with one.
   * Never replaces anything an editor placed, never places a story twice.
   */
  async autofill(id: string, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    // Recent stories: three days back from today or the issue date, whichever is earlier.
    const since = new Date(Math.min(n.issueDate.getTime(), Date.now()) - 3 * 86_400_000);
    // Pages may be in another language than the issue (e.g. Hindi pages in an English issue).
    const langs = [...new Set([n.language, ...(await this.prisma.newspaperPage.findMany({ where: { newspaperId: id, language: { not: null } }, select: { language: true } })).map((p) => p.language!)])];
    const pool = await this.prisma.article.findMany({
      where: { language: { in: langs }, status: { in: ['APPROVED', 'SCHEDULED', 'PUBLISHED'] }, OR: [{ publishedAt: null }, { publishedAt: { gte: since } }], isSponsored: false },
      orderBy: [{ isBreaking: 'desc' }, { isFeatured: 'desc' }, { publishedAt: 'desc' }],
      include: { category: { include: { translations: true } }, reporter: true, editions: { select: { editionId: true } } },
      take: 400,
    });
    const used = new Set((await this.prisma.articlePlacement.findMany({ where: { newspaperId: id }, select: { articleId: true } })).map((p) => p.articleId));
    const pages = await this.prisma.newspaperPage.findMany({ where: { newspaperId: id }, orderBy: { pageNumber: 'asc' }, include: { blocks: true } });
    const placed: { page: number; group: string; headline: string }[] = [];
    // Fill order: the front-page lead first, then section pages (so they keep their own
    // stories), then the rest of the front page from what remains.
    type Task = { page: (typeof pages)[number]; group: string; blocks: (typeof pages)[number]['blocks']; priority: number; order: number };
    const tasks: Task[] = [];
    for (const page of pages) {
      const groups = new Map<string, typeof page.blocks>();
      for (const b of page.blocks) {
        const sl = contentOf(b).slot;
        if (!sl?.group || sl.kind === 'ad' || b.isHidden) continue;
        groups.set(sl.group, [...(groups.get(sl.group) ?? []), b]);
      }
      for (const [group, blocks] of groups) {
        const priority = Math.min(...blocks.map((b) => contentOf(b).slot?.priority ?? 9));
        const order = page.role === 'FRONT' ? (priority === 1 ? 0 : 2) : 1;
        tasks.push({ page, group, blocks, priority, order });
      }
    }
    tasks.sort((a, b) => a.order - b.order || a.page.pageNumber - b.page.pageNumber || a.priority - b.priority);
    const touched = new Set<string>();
    for (const { page, group, blocks } of tasks) {
      if (blocks.some((b) => b.articleId || contentOf(b).text || (Array.isArray(contentOf(b).paragraphs) && (contentOf(b).paragraphs as unknown[]).length) || (b.type === 'IMAGE' && b.mediaId))) continue; // never overwrite what is already on the page
      if (!blocks.some((b) => b.type === 'HEADLINE' || b.type === 'TEXT_FLOW')) continue;
      const wantsPhoto = blocks.some((b) => b.type === 'IMAGE');
      const sections = ROLE_SECTIONS[page.role] ?? [];
      const local = (a: (typeof pool)[number]) => a.editions.some((e) => e.editionId === n.editionId);
      const relevance = (a: (typeof pool)[number]) =>
        page.role === 'FRONT' ? (a.isFeatured ? 6 : 0) + (a.isBreaking ? 4 : 0) + (local(a) ? 1 : 0) : (sections.includes(a.category.slug) ? 3 : 0) + (page.role === 'CITY_REGIONAL' && local(a) ? 3 : 0);
      const score = (a: (typeof pool)[number]) => relevance(a) + (wantsPhoto ? (a.featuredMediaId ? 1 : -4) : 0);
      const pageLang = page.language ?? n.language;
      let candidates = pool.filter((a) => a.language === pageLang && !used.has(a.id) && (page.role === 'FRONT' || relevance(a) > 0)).sort((a, b) => score(b) - score(a));
      // A page in another language than the issue takes any recent story in its language.
      if (!candidates.length && pageLang !== n.language) candidates = pool.filter((a) => a.language === pageLang && !used.has(a.id)).sort((a, b) => score(b) - score(a));
      const pick = candidates[0];
      if (!pick) continue;
      used.add(pick.id);
      await this.fillGroup(n.id, blocks, pick, u.id);
      placed.push({ page: page.pageNumber, group, headline: pick.headline });
      touched.add(page.id);
    }
    for (const pageId of touched) await this.prisma.newspaperPage.update({ where: { id: pageId }, data: { revision: { increment: 1 } } });
    if (placed.length && n.status === 'DRAFT') await this.prisma.newspaper.update({ where: { id }, data: { status: 'IN_DESIGN' } });
    await this.audit.log({ action: 'issue.autofill', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { placed: placed.length } });
    return { placed };
  }

  private async fillGroup(newspaperId: string, blocks: Prisma.PageBlockGetPayload<object>[], a: Prisma.ArticleGetPayload<{ include: { category: { include: { translations: true } }; reporter: true } }>, userId: string) {
    const texts = blocks.filter((b) => b.type === 'TEXT_FLOW');
    const head = texts.find((t) => !texts.some((o) => o.nextBlockId === t.id)) ?? texts[0];
    const kicker = a.category.translations.find((t) => t.language === a.language)?.name ?? a.category.slug;
    const byline = a.reporter ? ((a.language === 'hi' ? a.reporter.displayNameHi : null) ?? a.reporter.displayNameEn) : null;
    await this.prisma.$transaction(async (tx) => {
      for (const b of blocks) {
        const c = contentOf(b);
        const patch: Record<string, unknown> = { articleVersion: a.version };
        let mediaId: string | null | undefined;
        if (b.type === 'HEADLINE') patch['text'] = a.headline;
        else if (b.type === 'SUBHEADLINE') patch['text'] = a.subheadline ?? a.summary ?? null;
        else if (b.type === 'KICKER' && !c.props?.['text']) patch['text'] = kicker;
        else if (b.type === 'BYLINE') patch['text'] = byline;
        else if (b.type === 'CAPTION') patch['text'] = [a.featuredCaption, a.featuredCredit ? `(${a.featuredCredit})` : null].filter(Boolean).join(' ') || null;
        else if (b.type === 'TEXT_FLOW') patch['paragraphs'] = b.id === head?.id ? bodyToParagraphs(a.body) : null;
        else if (b.type === 'IMAGE') mediaId = a.featuredMediaId;
        await tx.pageBlock.update({ where: { id: b.id }, data: { articleId: a.id, ...(mediaId !== undefined ? { mediaId } : {}), content: { ...c, ...patch } as Prisma.InputJsonValue } });
        await tx.articlePlacement.create({ data: { newspaperId, articleId: a.id, pageBlockId: b.id, continuationOrder: b.id === head?.id ? 0 : 1, placedById: userId } });
      }
    });
  }

  // ── Print advertisements ───────────────────────────────────
  async printAds(id: string) {
    const n = await this.issue(id);
    const bookings = await this.printBookings(n);
    const zones = await this.prisma.pageBlock.findMany({ where: { type: 'AD_ZONE', page: { newspaperId: id } }, include: { page: { select: { pageNumber: true } }, adPlacement: true } });
    return {
      bookings: bookings.map((b) => ({ id: b.id, bookingNumber: b.bookingNumber, advertiser: b.advertiser.companyName, pageNumber: b.pageNumber, placement: b.placement, widthColumns: b.widthColumns, heightCm: b.heightCm ? Number(b.heightCm) : null, status: b.status, hasApprovedCreative: b.creatives.length > 0, placedIn: zones.find((z) => z.adPlacement?.bookingId === b.id)?.id ?? null })),
      zones: zones.map((z) => ({ id: z.id, name: z.name, pageNumber: z.page.pageNumber, widthMm: z.widthMm, heightMm: z.heightMm, placement: String(contentOf(z).props?.['placement'] ?? ''), bookingId: z.adPlacement?.bookingId ?? null })),
    };
  }

  async placeAd(id: string, blockId: string, bookingId: string, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    const block = await this.prisma.pageBlock.findFirst({ where: { id: blockId, type: 'AD_ZONE', page: { newspaperId: id } }, include: { page: true, adPlacement: true } });
    if (!block) throw new NotFoundException({ message: 'Advertisement zone not found in this issue', code: 'AD_ZONE_NOT_FOUND' });
    if (block.adPlacement) throw new ConflictException({ message: 'This zone already carries an advertisement. Remove it first.', code: 'ZONE_OCCUPIED' });
    const booking = (await this.printBookings(n)).find((b) => b.id === bookingId);
    if (!booking) throw new BadRequestException({ message: 'Choose a confirmed print booking for this edition and date', code: 'INVALID_BOOKING' });
    if (booking.placements.length) throw new ConflictException({ message: 'This booking is already placed', code: 'ALREADY_PLACED' });
    const creative = booking.creatives[0];
    if (!creative) throw new BadRequestException({ message: 'The booking has no approved creative', code: 'CREATIVE_NOT_APPROVED' });
    const warnings: string[] = [];
    if (booking.pageNumber && booking.pageNumber !== block.page.pageNumber) warnings.push(`Booked for page ${booking.pageNumber}, placed on page ${block.page.pageNumber}.`);
    if (booking.heightCm && Math.abs(Number(booking.heightCm) * 10 - block.heightMm) > 5) warnings.push(`Booked height ${Number(booking.heightCm)} cm; zone is ${(block.heightMm / 10).toFixed(1)} cm.`);
    await this.prisma.$transaction(async (tx) => {
      await tx.adPlacement.create({ data: { bookingId, pageBlockId: blockId, placedById: u.id } });
      await tx.pageBlock.update({ where: { id: blockId }, data: { mediaId: creative.mediaId, content: { ...contentOf(block), props: { ...(contentOf(block).props ?? {}), advertiser: booking.advertiser.companyName, bookingNumber: booking.bookingNumber } } as Prisma.InputJsonValue } });
      await tx.newspaperPage.update({ where: { id: block.pageId }, data: { revision: { increment: 1 } } });
      if (booking.status === 'CONFIRMED') await tx.adBooking.update({ where: { id: bookingId }, data: { status: 'PLACED' } });
    });
    await this.audit.log({ action: 'issue.ad.place', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { bookingId, blockId, warnings } });
    return { ok: true, warnings };
  }

  /** The publisher's own advertisement: no booking or invoice; the image is printed under the ADVERTISEMENT label. */
  async placeOwnAd(id: string, blockId: string, mediaId: string, advertiser: string, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    const block = await this.prisma.pageBlock.findFirst({ where: { id: blockId, type: 'AD_ZONE', page: { newspaperId: id } }, include: { adPlacement: true, page: { select: { language: true } } } });
    if (!block) throw new NotFoundException({ message: 'Advertisement zone not found in this issue', code: 'AD_ZONE_NOT_FOUND' });
    if (block.adPlacement) throw new ConflictException({ message: 'This zone carries a booked advertisement. Remove it first.', code: 'ZONE_OCCUPIED' });
    const m = await this.prisma.media.findUnique({ where: { id: mediaId } });
    if (!m || m.kind !== 'IMAGE') throw new BadRequestException({ message: 'Upload the advertisement as an image (JPEG or PNG)', code: 'INVALID_MEDIA' });
    const c = contentOf(block);
    await this.prisma.$transaction(async (tx) => {
      await tx.pageBlock.update({ where: { id: blockId }, data: { mediaId, content: { ...c, props: { ...(c.props ?? {}), label: String(c.props?.['label'] ?? '').trim() || ((block.page.language ?? n.language) === 'hi' ? 'विज्ञापन' : 'ADVERTISEMENT'), advertiser, ownAd: true } } as Prisma.InputJsonValue } });
      await tx.newspaperPage.update({ where: { id: block.pageId }, data: { revision: { increment: 1 } } });
    });
    await this.audit.log({ action: 'issue.ad.own.place', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { blockId, mediaId, advertiser } });
    return { ok: true, warnings: [] as string[] };
  }

  async unplaceAd(id: string, blockId: string, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    const block = await this.prisma.pageBlock.findFirst({ where: { id: blockId, page: { newspaperId: id } }, include: { adPlacement: true } });
    if (block && !block.adPlacement && contentOf(block).props?.['ownAd']) {
      const { advertiser: _a, ownAd: _o, ...rest } = contentOf(block).props ?? {};
      await this.prisma.$transaction(async (tx) => {
        await tx.pageBlock.update({ where: { id: blockId }, data: { mediaId: null, content: { ...contentOf(block), props: rest } as Prisma.InputJsonValue } });
        await tx.newspaperPage.update({ where: { id: block.pageId }, data: { revision: { increment: 1 } } });
      });
      await this.audit.log({ action: 'issue.ad.own.unplace', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { blockId } });
      return { ok: true };
    }
    if (!block?.adPlacement) throw new NotFoundException({ message: 'No advertisement in this zone', code: 'NO_AD' });
    const { advertiser: _a, bookingNumber: _b, ...props } = contentOf(block).props ?? {};
    await this.prisma.$transaction(async (tx) => {
      await tx.adPlacement.delete({ where: { id: block.adPlacement!.id } });
      await tx.pageBlock.update({ where: { id: blockId }, data: { mediaId: null, content: { ...contentOf(block), props } as Prisma.InputJsonValue } });
      await tx.newspaperPage.update({ where: { id: block.pageId }, data: { revision: { increment: 1 } } });
      await tx.adBooking.updateMany({ where: { id: block.adPlacement!.bookingId, status: 'PLACED' }, data: { status: 'CONFIRMED' } });
    });
    await this.audit.log({ action: 'issue.ad.unplace', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { blockId } });
    return { ok: true };
  }

  // ── Schedules ──────────────────────────────────────────────
  /** Creates DRAFT issues for scheduled publication days in the next `days` days (idempotent). */
  generateScheduled(days: number, actorId: string) {
    return generateScheduledIssues(this.prisma, days, actorId);
  }
}
