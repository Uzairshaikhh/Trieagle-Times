import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { generateScheduledIssues, type Prisma } from '@trieagle/database';
import { ISSUE_MAX_PAGES, canEditIssue, checkIssueTransition, issueActionsFor, periodLabel, type IssueStatusKey } from '@trieagle/shared';
import { nextDocumentNumber } from '../commercial/sequence.js';
import { materializePage, variantSpecSchema, type MaterializedPage } from '@trieagle/template-schema';
import { ESSENTIAL_BLOCKS, blankPage, threadHead, withBanner } from './page-tools.js';
import { extraPhotosOf } from './extra-photos.js';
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
  NATIONAL_STATE: ['national', 'state', 'politics', 'legal', 'ipr', 'investigation', 'world'],
  CITY_REGIONAL: ['city', 'maharashtra', 'education', 'lifestyle', 'investigation'],
  BACK: ['sports', 'business', 'technology', 'entertainment'],
  INSIDE: ['world', 'business', 'technology', 'entertainment', 'lifestyle', 'education', 'national'],
};

/** Sections for a page purpose label (free text; matched by key words, English or Hindi). */
const LABEL_SECTIONS: [RegExp, string[]][] = [
  [/national|राष्ट्रीय|देश/i, ['national', 'state']],
  [/international|world|विदेश|दुनिया/i, ['world']],
  [/maharashtra|महाराष्ट्र/i, ['maharashtra', 'state']],
  [/mumbai|city|मुंबई|शहर/i, ['city', 'maharashtra']],
  [/politic|राजनीति/i, ['politics']],
  [/business|financ|econom|व्यापार|कारोबार/i, ['business']],
  [/legal|law|court|कानून|अदालत/i, ['legal', 'ipr']],
  [/\bipr\b|intellectual property|trademark|copyright|patent|counterfeit|आईपीआर|ट्रेडमार्क|कॉपीराइट|पेटेंट|नकली/i, ['ipr']],
  [/investigat|अन्वेषण|पड़ताल/i, ['investigation']],
  [/tech|प्रौद्योगिकी|तकनीक/i, ['technology']],
  [/sport|खेल/i, ['sports']],
  [/entertain|मनोरंजन/i, ['entertainment']],
  [/lifestyle|जीवनशैली/i, ['lifestyle']],
  [/opinion|editorial|संपादकीय|विचार/i, ['opinion']],
  [/education|शिक्षा/i, ['education']],
];
function labelSections(label: string): string[] | null {
  const hits = LABEL_SECTIONS.filter(([re]) => re.test(label)).flatMap(([, s]) => s);
  return hits.length ? [...new Set(hits)] : null;
}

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

    // ── Layout checks (warnings: the team decides; nothing is changed automatically) ──
    const print = await this.printSettings();
    if (print.pageMultiple > 1 && pages.length % print.pageMultiple !== 0)
      out.push({ level: 'warning', code: 'PRINT_PAGE_MULTIPLE', message: `The issue has ${pages.length} pages. Your printer setting needs a multiple of ${print.pageMultiple} for folded sheets — add ${print.pageMultiple - (pages.length % print.pageMultiple)} page(s) or remove some, or change the print setting if this issue is e-paper only.` });
    const TEXT = new Set(['HEADLINE', 'SUBHEADLINE', 'KICKER', 'TEXT_FLOW', 'BYLINE', 'CAPTION', 'PULL_QUOTE', 'CORRECTIONS']);
    const overlap = (a: { xMm: number; yMm: number; widthMm: number; heightMm: number }, c: typeof a) => Math.min(a.xMm + a.widthMm, c.xMm + c.widthMm) - Math.max(a.xMm, c.xMm) > 1 && Math.min(a.yMm + a.heightMm, c.yMm + c.heightMm) - Math.max(a.yMm, c.yMm) > 1;
    const layer = (b: { content: unknown }) => ((b.content ?? {}) as { layer?: string }).layer ?? 'base';
    for (const p of pages) {
      const bs = p.blocks.filter((b) => !b.isHidden);
      // The essentials (masthead, page strip, imprint, corrections) alone do not make a page filled.
      const hasContent = bs.some((b) => !ESSENTIAL_BLOCKS.has(b.type) && (b.articleId || b.mediaId || contentOf(b).text || ((contentOf(b).paragraphs as unknown[] | undefined)?.length ?? 0) > 0 || b.type === 'AD_ZONE'));
      if (!bs.length || !hasContent) out.push({ level: 'warning', code: 'BLANK_PAGE', message: `Page ${p.pageNumber} is blank${bs.length ? ' (no stories, photos or ads yet)' : ''}. Fill it or remove it if it is not intended.`, page: p.pageNumber });
      for (const b of bs) {
        const out_ = b.xMm < -p.bleedMm - 0.5 || b.yMm < -p.bleedMm - 0.5 || b.xMm + b.widthMm > p.widthMm + p.bleedMm + 0.5 || b.yMm + b.heightMm > p.heightMm + p.bleedMm + 0.5;
        const pastTrim = b.xMm < -0.5 || b.yMm < -0.5 || b.xMm + b.widthMm > p.widthMm + 0.5 || b.yMm + b.heightMm > p.heightMm + 0.5;
        if (out_ || (TEXT.has(b.type) && pastTrim)) out.push({ level: TEXT.has(b.type) ? 'error' : 'warning', code: 'OFF_PAGE', message: `“${b.name}” crosses the edge of page ${p.pageNumber}${TEXT.has(b.type) ? ' — its text would be cut off when trimmed' : ''}.`, page: p.pageNumber });
        // Centre fold: text too close to the inner (binding) edge. Odd pages bind on the left, even pages on the right.
        if (TEXT.has(b.type) && pages.length > 1 && print.foldMarginMm > 0) {
          const inner = p.pageNumber % 2 === 1 ? b.xMm : p.widthMm - (b.xMm + b.widthMm);
          if (inner < print.foldMarginMm - 0.5) out.push({ level: 'warning', code: 'CENTRE_FOLD', message: `“${b.name}” on page ${p.pageNumber} is ${Math.max(0, inner).toFixed(1)} mm from the centre fold (keep at least ${print.foldMarginMm} mm).`, page: p.pageNumber });
        }
      }
      for (let i = 0; i < bs.length; i++)
        for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i]!, c = bs[j]!;
          if (!overlap(a, c) || layer(a) === 'overlay' || layer(c) === 'overlay') continue;
          const ta = TEXT.has(a.type), tc = TEXT.has(c.type);
          const top = a.zIndex >= c.zIndex ? a : c, under = top === a ? c : a;
          if (ta && tc) out.push({ level: 'warning', code: 'TEXT_OVERLAP', message: `“${a.name}” and “${c.name}” overlap on page ${p.pageNumber}; text may be hidden.`, page: p.pageNumber });
          else if (TEXT.has(under.type) && (top.type === 'IMAGE' || top.type === 'AD_ZONE')) out.push({ level: 'warning', code: 'COVERED_TEXT', message: `${top.type === 'IMAGE' ? 'A photo' : 'An advertisement'} (“${top.name}”) covers “${under.name}” on page ${p.pageNumber}.`, page: p.pageNumber });
        }
    }

    const booked = await this.printBookings(n);
    const unplaced = booked.filter((b) => !b.placements.some((pl) => blocks.some((x) => x.id === pl.pageBlockId)));
    for (const b of unplaced) out.push({ level: forStage === 'compliance' ? 'error' : 'warning', code: 'AD_NOT_PLACED', message: `Booked advertisement ${b.bookingNumber} (${b.advertiser.companyName}) is not placed.` });
    return out;
  }

  /** Printer settings (Settings → Print): pages per folded sheet set, and the centre-fold safety margin. */
  async printSettings(): Promise<{ pageMultiple: number; foldMarginMm: number }> {
    const s = await this.prisma.systemSetting.findUnique({ where: { key: 'print.settings' } });
    const v = (s?.value ?? {}) as { pageMultiple?: number; foldMarginMm?: number };
    return { pageMultiple: v.pageMultiple ?? 4, foldMarginMm: v.foldMarginMm ?? 6 };
  }
  async setPrintSettings(dto: { pageMultiple?: number; foldMarginMm?: number }, u: AuthenticatedUser) {
    const next = { ...(await this.printSettings()), ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) };
    await this.prisma.systemSetting.upsert({ where: { key: 'print.settings' }, create: { key: 'print.settings', value: next as never, updatedById: u.id }, update: { value: next as never, updatedById: u.id } });
    await this.audit.log({ action: 'settings.print', actorId: u.id, entityType: 'SystemSetting', entityId: 'print.settings', metadata: next });
    return next;
  }

  private printBookings(n: { editionId: string; issueDate: Date; periodEnd?: Date | null }) {
    return this.prisma.adBooking.findMany({
      // Ads booked for any date the issue covers (e.g. 1–15 December).
      where: { channel: 'PRINT', editionId: n.editionId, publishDate: n.periodEnd ? { gte: n.issueDate, lte: n.periodEnd } : n.issueDate, status: { in: ['CONFIRMED', 'PLACED'] } },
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
    // Direct publication (without submitting) is only for issues the Super Admin prepared; an
    // admin's issue must be submitted by that admin first.
    if (action === 'approve_publish' && n.status !== 'PENDING_APPROVAL' && n.createdById !== u.id)
      throw new BadRequestException({ message: 'This issue was prepared by an admin and has not been submitted yet. It can be approved once its admin submits it.', code: 'INVALID_TRANSITION' });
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

    const name = `${n.edition.name} No. ${n.issueNumber} (${periodLabel(n.issueDate, n.periodEnd, 'en')}, ${n.language === 'hi' ? 'Hindi' : 'English'})`;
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
        periodEnd: n.periodEnd,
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
      actions: issueActionsFor(n.status as IssueStatusKey, u.permissions).filter((x) => x !== 'approve_publish' || n.status === 'PENDING_APPROVAL' || n.createdById === u.id),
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

  /** Page 1 is the front page, the last page the back page; pages in between keep their own role. */
  private async normaliseRoles(tx: Prisma.TransactionClient, id: string) {
    const pages = await tx.newspaperPage.findMany({ where: { newspaperId: id }, orderBy: { pageNumber: 'asc' }, select: { id: true, role: true } });
    for (const [i, p] of pages.entries()) {
      const want = i === 0 ? 'FRONT' : i === pages.length - 1 ? 'BACK' : p.role === 'FRONT' || p.role === 'BACK' ? 'INSIDE' : p.role;
      if (want !== p.role) await tx.newspaperPage.update({ where: { id: p.id }, data: { role: want as never } });
    }
  }

  /** Opens a gap of `count` page numbers after page `after` (unique numbers are kept throughout). */
  private async openGap(tx: Prisma.TransactionClient, id: string, after: number, count: number) {
    await tx.newspaperPage.updateMany({ where: { newspaperId: id, pageNumber: { gt: after } }, data: { pageNumber: { increment: 10_000 } } });
    await tx.newspaperPage.updateMany({ where: { newspaperId: id, pageNumber: { gt: 10_000 } }, data: { pageNumber: { decrement: 10_000 - count } } });
  }

  /** Writes a materialised page as page `pageNumber` (blocks first, then thread links). */
  private async createPage(tx: Prisma.TransactionClient, id: string, pageNumber: number, p0: MaterializedPage, pageTemplateId: string | null, label: string | null) {
    const p = withBanner(p0);
    const page = await tx.newspaperPage.create({ data: { newspaperId: id, pageNumber, role: p.role, language: p.language, label, pageTemplateId, widthMm: p.widthMm, heightMm: p.heightMm, bleedMm: p.bleedMm, grid: p.grid as unknown as Prisma.InputJsonValue, background: p.background } });
    if (p.blocks.length) await tx.pageBlock.createMany({ data: p.blocks.map((b) => ({ id: b.id, pageId: page.id, type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, protectedReason: b.protectedReason, style: b.style as unknown as Prisma.InputJsonValue, content: b.content as unknown as Prisma.InputJsonValue })) });
    for (const b of p.blocks.filter((x) => x.nextBlockId)) await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: b.nextBlockId } });
    return page;
  }

  /**
   * Adds any number of pages (up to ISSUE_MAX_PAGES in total) after a chosen page — by default
   * before the back page. `design` pages cycle through the template's inside designs; `blank`
   * pages carry only the grid.
   */
  async addPages(id: string, dto: { count: number; after?: number; kind?: 'design' | 'blank'; label?: string | null }, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    const count = dto.count;
    if (count < 1 || n.pageCount + count > ISSUE_MAX_PAGES) throw new BadRequestException({ message: `An issue can have up to ${ISSUE_MAX_PAGES} pages (it has ${n.pageCount}).`, code: 'PAGE_COUNT' });
    const after = dto.after ?? Math.max(1, n.pageCount - 1);
    if (after < 1 || after > n.pageCount) throw new BadRequestException({ message: `Choose a page between 1 and ${n.pageCount} to add pages after`, code: 'INVALID_PAGE' });
    if (!n.templateVersion) throw new BadRequestException({ message: 'Issue has no template', code: 'NO_TEMPLATE' });
    const variant = variantSpecSchema.parse(n.templateVersion.spec);
    const insideIdx = variant.pages.map((p, i) => ({ p, i })).filter(({ p }) => p.role !== 'FRONT' && p.role !== 'BACK');
    const tvPages = await this.prisma.pageTemplate.findMany({ where: { templateVersionId: n.templateVersion.id }, orderBy: { pageIndex: 'asc' }, select: { id: true, pageIndex: true } });
    await this.prisma.$transaction(async (tx) => {
      await this.openGap(tx, id, after, count);
      for (let k = 0; k < count; k++) {
        const pick = dto.kind !== 'blank' && insideIdx.length ? insideIdx[k % insideIdx.length]! : null;
        const m = pick ? materializePage(variant, { ...pick.p, role: 'INSIDE' }) : blankPage(variant, 'INSIDE');
        await this.createPage(tx, id, after + 1 + k, m, pick ? (tvPages.find((t) => t.pageIndex === pick.i)?.id ?? null) : null, dto.label ?? null);
        // A blank page is designed by hand: Auto mode stays off so nothing is arranged for the designer.
        if (!pick) await tx.newspaperPage.update({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber: after + 1 + k } }, data: { autoLayout: false } });
      }
      await tx.newspaper.update({ where: { id }, data: { pageCount: n.pageCount + count, status: n.status === 'DRAFT' ? 'IN_DESIGN' : n.status } });
      await this.normaliseRoles(tx, id);
    }, { timeout: 120_000 });
    await this.audit.log({ action: 'issue.pages.add', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { count, after, kind: dto.kind ?? 'design', pageCount: n.pageCount + count } });
    return { pageCount: n.pageCount + count, added: Array.from({ length: count }, (_, k) => after + 1 + k) };
  }

  /** Removes the last `count` pages before the back page (never page 1, never pages with placed advertisements). */
  async removePages(id: string, count: number, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    const first = n.pageCount - count; // first page number to remove
    if (count < 1 || first < 2) throw new BadRequestException({ message: 'The front page and the back page always stay; choose fewer pages to remove', code: 'PAGE_COUNT' });
    const victims = await this.prisma.newspaperPage.findMany({ where: { newspaperId: id, pageNumber: { gte: first, lt: n.pageCount } }, include: { blocks: { include: { adPlacement: true } } } });
    if (victims.some((p) => p.blocks.some((b) => b.adPlacement))) throw new ConflictException({ message: 'A page to be removed carries a placed advertisement. Move the advertisement first.', code: 'ADS_ON_PAGE' });
    await this.prisma.$transaction(async (tx) => {
      for (const v of victims) await this.dropPage(tx, v.id);
      await tx.newspaperPage.update({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber: n.pageCount } }, data: { pageNumber: n.pageCount - count } });
      await tx.newspaper.update({ where: { id }, data: { pageCount: n.pageCount - count } });
      await this.normaliseRoles(tx, id);
    });
    await this.audit.log({ action: 'issue.pages.remove', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { count } });
    return { pageCount: n.pageCount - count };
  }

  /** Deletes a page's row and everything on it (placements and thread links into it are cleared first). */
  private async dropPage(tx: Prisma.TransactionClient, pageId: string) {
    const ids = (await tx.pageBlock.findMany({ where: { pageId }, select: { id: true } })).map((b) => b.id);
    await tx.pageBlock.updateMany({ where: { nextBlockId: { in: ids } }, data: { nextBlockId: null } });
    await tx.pageBlock.updateMany({ where: { pageId }, data: { nextBlockId: null } });
    await tx.articlePlacement.deleteMany({ where: { pageBlockId: { in: ids } } });
    await tx.newspaperPage.delete({ where: { id: pageId } });
  }

  /**
   * Deletes one page (any page except the front page). A page with stories or other content
   * needs `force` — the stories are taken off the page (they stay in the newsroom), never lost.
   */
  async deletePage(id: string, pageNumber: number, force: boolean, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    if (pageNumber === 1) throw new BadRequestException({ message: 'The front page (page 1, with the masthead) cannot be deleted.', code: 'FRONT_PAGE' });
    const page = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber } }, include: { blocks: { include: { adPlacement: true } } } });
    if (!page) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
    if (page.blocks.some((b) => b.adPlacement)) throw new ConflictException({ message: `Page ${pageNumber} carries a placed advertisement. Move the advertisement first.`, code: 'ADS_ON_PAGE' });
    const stories = new Set(page.blocks.filter((b) => b.articleId).map((b) => b.articleId)).size;
    const filled = page.blocks.filter((b) => b.articleId || b.mediaId || contentOf(b).text).length;
    if (filled && !force) throw new ConflictException({ message: `Page ${pageNumber} has content (${stories} stor${stories === 1 ? 'y' : 'ies'}). Confirm to delete it; the stories stay in the newsroom.`, code: 'PAGE_HAS_CONTENT', details: { stories, filledBlocks: filled } });
    if (page.blocks.some((b) => b.type === 'IMPRINT' && !b.isHidden) && !force) throw new ConflictException({ message: `Page ${pageNumber} carries the imprint (required by law). Confirm, then add an imprint block to another page.`, code: 'PAGE_HAS_CONTENT', details: { imprint: true } });
    await this.prisma.$transaction(async (tx) => {
      await this.dropPage(tx, page.id);
      await tx.newspaperPage.updateMany({ where: { newspaperId: id, pageNumber: { gt: pageNumber } }, data: { pageNumber: { increment: 10_000 } } });
      await tx.newspaperPage.updateMany({ where: { newspaperId: id, pageNumber: { gt: 10_000 } }, data: { pageNumber: { decrement: 10_001 } } });
      await tx.newspaper.update({ where: { id }, data: { pageCount: n.pageCount - 1 } });
      await this.normaliseRoles(tx, id);
    });
    await this.audit.log({ action: 'issue.page.delete', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { page: pageNumber, stories, force } });
    return { pageCount: n.pageCount - 1, removedStories: stories };
  }

  /** Sets a page's purpose label (free text, e.g. "Sports"). */
  async setPageMeta(id: string, pageNumber: number, dto: { label?: string | null; columns?: number; gutterMm?: number; margins?: { top: number; right: number; bottom: number; left: number } }, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    const page = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber } } });
    if (!page) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
    const g = page.grid as { columns: number; gutterMm: number; margins: { top: number; right: number; bottom: number; left: number } };
    const grid = { ...g, ...(dto.columns !== undefined ? { columns: dto.columns } : {}), ...(dto.gutterMm !== undefined ? { gutterMm: dto.gutterMm } : {}), ...(dto.margins ? { margins: dto.margins } : {}) };
    const usable = page.widthMm - grid.margins.left - grid.margins.right - grid.gutterMm * (grid.columns - 1);
    if (usable < grid.columns * 10) throw new BadRequestException({ message: 'Those margins, columns and gutter leave columns narrower than 10 mm.', code: 'INVALID_GRID' });
    if (grid.margins.top + grid.margins.bottom >= page.heightMm - 20) throw new BadRequestException({ message: 'The top and bottom margins leave no room on the page.', code: 'INVALID_GRID' });
    const gridChanged = dto.columns !== undefined || dto.gutterMm !== undefined || dto.margins !== undefined;
    await this.prisma.newspaperPage.update({ where: { id: page.id }, data: { ...(dto.label !== undefined ? { label: dto.label } : {}), ...(gridChanged ? { grid: grid as Prisma.InputJsonValue, revision: { increment: 1 } } : {}) } });
    if (gridChanged) await this.audit.log({ action: 'issue.page.grid', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { page: pageNumber, grid } });
    return { pageNumber, label: dto.label !== undefined ? dto.label : page.label, grid };
  }

  /**
   * Moves an element to another page of the same issue, at the same position. A story moves as a
   * whole (all blocks of its slot group). Masthead, imprint and booked advertisement zones stay put.
   */
  async moveBlock(id: string, blockId: string, toPage: number, u: AuthenticatedUser) {
    const n = await this.issue(id);
    this.assertEditable(n, u);
    const b = await this.prisma.pageBlock.findUnique({ where: { id: blockId }, include: { page: true, adPlacement: true } });
    if (!b || b.page.newspaperId !== id) throw new NotFoundException({ message: 'Element not found in this issue', code: 'BLOCK_NOT_FOUND' });
    if (b.page.pageNumber === toPage) throw new BadRequestException({ message: 'The element is already on that page', code: 'SAME_PAGE' });
    if (['MASTHEAD', 'IMPRINT'].includes(b.type) || b.isProtected) throw new BadRequestException({ message: 'Protected elements (masthead, imprint) cannot be moved to another page.', code: 'PROTECTED' });
    if (b.adPlacement) throw new BadRequestException({ message: 'A booked advertisement follows its booking. Take it off this page and place it on the other one.', code: 'AD_PLACEMENT' });
    const target = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber: toPage } } });
    if (!target) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
    const group = contentOf(b).slot?.group;
    const siblings = group ? (await this.prisma.pageBlock.findMany({ where: { pageId: b.pageId }, include: { adPlacement: true } })).filter((x) => contentOf(x).slot?.group === group) : [{ ...b }];
    if (siblings.some((x) => x.isProtected || x.adPlacement)) throw new BadRequestException({ message: 'This story slot contains a protected element or advertisement and cannot be moved.', code: 'PROTECTED' });
    const ids = new Set(siblings.map((x) => x.id));
    const outside = await this.prisma.pageBlock.count({ where: { OR: [{ id: { in: [...ids] }, nextBlockId: { notIn: [...ids] } }, { nextBlockId: { in: [...ids] }, id: { notIn: [...ids] } }] } });
    if (outside) throw new BadRequestException({ message: 'The text continues into another frame outside this story. Unlink the text flow first.', code: 'THREADED' });
    const fit = (x: { xMm: number; yMm: number; widthMm: number; heightMm: number }) => ({ xMm: Math.min(Math.max(0, x.xMm), Math.max(0, target.widthMm - x.widthMm)), yMm: Math.min(Math.max(0, x.yMm), Math.max(0, target.heightMm - x.heightMm)) });
    await this.prisma.$transaction(async (tx) => {
      for (const x of siblings) await tx.pageBlock.update({ where: { id: x.id }, data: { pageId: target.id, ...fit(x) } });
      await tx.newspaperPage.update({ where: { id: b.pageId }, data: { revision: { increment: 1 } } });
      await tx.newspaperPage.update({ where: { id: target.id }, data: { revision: { increment: 1 } } });
    });
    await this.audit.log({ action: 'issue.block.move_page', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { blocks: siblings.length, from: b.page.pageNumber, to: toPage } });
    return { moved: siblings.length, from: b.page.pageNumber, to: toPage };
  }

  /**
   * Stories for "Compose page": those already on this page first (in the order of their spaces),
   * then approved stories in the page's language that are not on another page of this issue —
   * front page: featured, breaking and this edition's stories first; section pages: stories of
   * the page's sections. Each comes with its full text and photo size so the designer can measure
   * it exactly before anything is placed.
   */
  async composePool(id: string, pageNumber: number) {
    const n = await this.issue(id);
    const page = await this.prisma.newspaperPage.findFirst({ where: { newspaperId: id, pageNumber }, include: { blocks: true } });
    if (!page) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
    const lang = page.language ?? n.language;
    // The design's own boxes for this page (blocks move once composed; the design does not).
    let design: { name: string; xMm: number; yMm: number; widthMm: number; heightMm: number }[] = [];
    const pageTpl = page.pageTemplateId ? await this.prisma.pageTemplate.findUnique({ where: { id: page.pageTemplateId }, include: { templateVersion: true } }) : null;
    const variant = pageTpl ? variantSpecSchema.safeParse(pageTpl.templateVersion.spec).data : undefined;
    const spec = variant?.pages[pageTpl!.pageIndex];
    if (variant && spec) {
      const m0 = materializePage(variant, spec);
      // When this page carries the masthead banner, the design's boxes moved down with it (same rule as on the page).
      const mast = page.blocks.find((b) => b.type === 'MASTHEAD');
      const m0Mast = m0.blocks.find((b) => b.type === 'MASTHEAD');
      const banner = mast && m0Mast && Math.abs(mast.heightMm - m0Mast.heightMm) > 0.5 ? withBanner(m0) : m0;
      design = banner.blocks.map((b) => ({ name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm }));
    }
    const since = new Date(Math.min(n.issueDate.getTime(), Date.now()) - 3 * 86_400_000);
    const until = n.periodEnd ? new Date(n.periodEnd.getTime() + 86_400_000) : null;
    const here = new Map<string, { group: string; priority: number }>();
    for (const b of page.blocks) {
      const sl = contentOf(b).slot;
      if (b.articleId && sl?.group && !here.has(b.articleId)) here.set(b.articleId, { group: sl.group, priority: sl.priority ?? 9 });
    }
    const elsewhere = new Set((await this.prisma.articlePlacement.findMany({ where: { newspaperId: id, pageBlock: { pageId: { not: page.id } } }, select: { articleId: true } })).map((p) => p.articleId));
    const include = { category: { include: { translations: true } }, reporter: true, editions: { select: { editionId: true } }, featuredMedia: { select: { id: true, widthPx: true, heightPx: true } } } as const;
    const recent = await this.prisma.article.findMany({
      where: { language: lang, status: { in: ['APPROVED', 'SCHEDULED', 'PUBLISHED'] }, isSponsored: false, OR: [{ publishedAt: null }, { publishedAt: { gte: since, ...(until ? { lt: until } : {}) } }] },
      orderBy: [{ isBreaking: 'desc' }, { isFeatured: 'desc' }, { publishedAt: 'desc' }],
      include,
      take: 200,
    });
    // A story that is also on another page is continued there (or from there): it is not a fresh
    // candidate for this page — its continued part stays where it is.
    const placed = here.size ? await this.prisma.article.findMany({ where: { id: { in: [...here.keys()].filter((x) => !elsewhere.has(x)) } }, include }) : [];
    const sections = (page.label && labelSections(page.label)) || (ROLE_SECTIONS[page.role] ?? []);
    const local = (a: (typeof recent)[number]) => a.editions.some((e) => e.editionId === n.editionId);
    const relevance = (a: (typeof recent)[number]) => (page.role === 'FRONT' ? (a.isFeatured ? 6 : 0) + (a.isBreaking ? 4 : 0) + (local(a) ? 1 : 0) : (sections.includes(a.category.slug) ? 3 : 0) + (page.role === 'CITY_REGIONAL' && local(a) ? 3 : 0));
    let others = recent.filter((a) => !here.has(a.id) && !elsewhere.has(a.id));
    const relevant = others.filter((a) => page.role === 'FRONT' || relevance(a) > 0);
    if (relevant.length) others = relevant;
    others.sort((a, b) => relevance(b) - relevance(a) + ((b.featuredMediaId ? 1 : 0) - (a.featuredMediaId ? 1 : 0)) * 0.5);
    const ordered = [...placed.sort((a, b) => here.get(a.id)!.priority - here.get(b.id)!.priority), ...others].slice(0, 40);
    return {
      language: lang,
      design,
      stories: ordered.map((a) => ({
        id: a.id,
        headline: a.headline,
        deck: a.subheadline ?? a.summary ?? null,
        kicker: a.category.translations.find((t) => t.language === a.language)?.name ?? a.category.slug,
        byline: a.reporter ? ((a.language === 'hi' ? a.reporter.displayNameHi : null) ?? a.reporter.displayNameEn) : null,
        caption: [a.featuredCaption, a.featuredCredit ? `(${a.featuredCredit})` : null].filter(Boolean).join(' ') || null,
        photo: a.featuredMedia?.widthPx && a.featuredMedia.heightPx ? { mediaId: a.featuredMedia.id, widthPx: a.featuredMedia.widthPx, heightPx: a.featuredMedia.heightPx } : null,
        paragraphs: bodyToParagraphs(a.body),
        placedGroup: here.get(a.id)?.group ?? null,
        isFeatured: a.isFeatured,
        isBreaking: a.isBreaking,
      })),
    };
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
    // …and nothing published after the last day the issue covers.
    const until = n.periodEnd ? new Date(n.periodEnd.getTime() + 86_400_000) : null;
    // Pages may be in another language than the issue (e.g. Hindi pages in an English issue).
    const langs = [...new Set([n.language, ...(await this.prisma.newspaperPage.findMany({ where: { newspaperId: id, language: { not: null } }, select: { language: true } })).map((p) => p.language!)])];
    const pool = await this.prisma.article.findMany({
      where: { language: { in: langs }, status: { in: ['APPROVED', 'SCHEDULED', 'PUBLISHED'] }, OR: [{ publishedAt: null }, { publishedAt: { gte: since, ...(until ? { lt: until } : {}) } }], isSponsored: false },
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
      // A page purpose such as "Sports" decides the sections; otherwise the page role does.
      const sections = (page.label && labelSections(page.label)) || (ROLE_SECTIONS[page.role] ?? []);
      const local = (a: (typeof pool)[number]) => a.editions.some((e) => e.editionId === n.editionId);
      const relevance = (a: (typeof pool)[number]) =>
        page.role === 'FRONT' ? (a.isFeatured ? 6 : 0) + (a.isBreaking ? 4 : 0) + (local(a) ? 1 : 0) : (sections.includes(a.category.slug) ? 3 : 0) + (page.role === 'CITY_REGIONAL' && local(a) ? 3 : 0);
      // Length: roughly how many words the space's text frames hold (about one word per 26 mm² of
      // body text). Stories that fit are preferred; only the lead space takes a story that must continue.
      const capacity = Math.max(30, blocks.filter((b) => b.type === 'TEXT_FLOW').reduce((s2, b) => s2 + b.widthMm * b.heightMm, 0) / 26);
      const isLead = Math.min(...blocks.map((b) => contentOf(b).slot?.priority ?? 9)) === 1;
      const lengthFit = (a: (typeof pool)[number]) => {
        const r = a.wordCount / capacity;
        if (r >= 0.55 && r <= 1.15) return 2;
        if (r < 0.55) return r < 0.25 ? -2 : 0;
        return isLead && r <= 2.5 ? 0 : r <= 1.6 ? -1 : -3;
      };
      const score = (a: (typeof pool)[number]) => relevance(a) + (wantsPhoto ? (a.featuredMediaId ? 1 : -4) : 0) + lengthFit(a);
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
    const head = threadHead(texts) ?? undefined;
    const kicker = a.category.translations.find((t) => t.language === a.language)?.name ?? a.category.slug;
    const byline = a.reporter ? ((a.language === 'hi' ? a.reporter.displayNameHi : null) ?? a.reporter.displayNameEn) : null;
    const extras = await extraPhotosOf(this.prisma, a);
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
        else if (b.type === 'TEXT_FLOW') {
          patch['paragraphs'] = b.id === head?.id ? bodyToParagraphs(a.body) : null;
          if (b.id === head?.id) patch['props'] = { ...(c.props ?? {}), extraPhotos: extras };
        }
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
      zones: zones
        .sort((a, b) => a.page.pageNumber - b.page.pageNumber)
        .map((z) => ({ id: z.id, name: z.name, pageNumber: z.page.pageNumber, widthMm: z.widthMm, heightMm: z.heightMm, placement: String(contentOf(z).props?.['placement'] ?? ''), bookingId: z.adPlacement?.bookingId ?? null, filled: Boolean(z.mediaId), ownAd: Boolean(contentOf(z).props?.['ownAd']), advertiser: (contentOf(z).props?.['advertiser'] as string | undefined) ?? null, hidden: z.isHidden })),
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
