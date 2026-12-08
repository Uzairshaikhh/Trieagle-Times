import { BadRequestException, ConflictException, Controller, Delete, ForbiddenException, HttpCode, NotFoundException, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@trieagle/database';
import { CurrentUser, RequireAnyPermission } from './decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { publicCache } from '../public-site/public-cache.js';

type Rule = {
  /** Any of these permissions may delete. */
  permissions: string[];
  label: string;
  /** Throws (409) with a clear reason when the item must not be deleted. */
  check?: (p: PrismaService, id: string, u: AuthenticatedUser) => Promise<void>;
  remove: (p: PrismaService, id: string) => Promise<{ name: string } | null>;
};

const refuse = (message: string, code = 'IN_USE') => {
  throw new ConflictException({ message, code });
};
const isSuper = (u: AuthenticatedUser) => u.permissions.has('roles.manage');

/**
 * One delete for everything the newsroom creates that had none yet. Each type keeps its own safety
 * rule (things in use, published records, other people's work) and says why when it cannot delete;
 * the database's own constraints are the last line (an item still referenced is never removed).
 */
const RULES: Record<string, Rule> = {
  edition: {
    permissions: ['editions.delete'],
    label: 'Edition',
    check: async (p, id) => {
      const [issues, archives, bookings] = await Promise.all([p.newspaper.count({ where: { editionId: id } }), p.epaperArchive.count({ where: { editionId: id } }), p.adBooking.count({ where: { editionId: id } })]);
      if (issues || archives || bookings) refuse(`This edition has ${[issues && `${issues} newspaper issue(s)`, archives && `${archives} e-paper(s)`, bookings && `${bookings} ad booking(s)`].filter(Boolean).join(', ')}. Delete those first, or switch the edition off instead.`);
    },
    remove: async (p, id) => p.edition.delete({ where: { id }, select: { name: true } }),
  },
  issue: {
    permissions: ['issues.archive', 'issues.approve'],
    label: 'Newspaper issue',
    check: async (p, id, u) => {
      const n = await p.newspaper.findUnique({ where: { id }, select: { status: true } });
      if (!n) throw new NotFoundException();
      if (n.status === 'PUBLISHED' && !isSuper(u)) refuse('A published newspaper can only be deleted by the Super Admin. Its e-paper copy stays on the website until removed separately.', 'PUBLISHED');
    },
    remove: async (p, id) => {
      const n = await p.newspaper.delete({ where: { id }, select: { issueDate: true, issueNumber: true } });
      return { name: `${n.issueDate.toISOString().slice(0, 10)} no. ${n.issueNumber}` };
    },
  },
  schedule: {
    permissions: ['schedules.manage'],
    label: 'Publication schedule',
    remove: async (p, id) => {
      const s = await p.publicationSchedule.delete({ where: { id } });
      return { name: s.id };
    },
  },
  reporter: {
    permissions: ['reporters.delete'],
    label: 'Reporter',
    check: async (p, id) => {
      const [a, v] = await Promise.all([p.article.count({ where: { reporterId: id } }), p.video.count({ where: { reporterId: id } })]);
      if (a || v) refuse(`This reporter is the byline on ${a} stor${a === 1 ? 'y' : 'ies'} and ${v} video(s); deleting would remove those bylines. Switch the reporter off instead.`);
    },
    remove: async (p, id) => p.reporter.delete({ where: { id }, select: { displayNameEn: true } }).then((r) => ({ name: r.displayNameEn })),
  },
  liveblog: {
    permissions: ['liveblogs.update', 'liveblogs.publish'],
    label: 'Live blog',
    remove: async (p, id) => p.liveBlog.delete({ where: { id }, select: { title: true } }).then((r) => ({ name: r.title })),
  },
  podcast: {
    permissions: ['podcasts.update', 'podcasts.publish'],
    label: 'Podcast episode',
    remove: async (p, id) => p.podcastEpisode.delete({ where: { id }, select: { title: true } }).then((r) => ({ name: r.title })),
  },
  poll: {
    permissions: ['engagement.manage'],
    label: 'Poll',
    remove: async (p, id) => p.poll.delete({ where: { id }, select: { question: true } }).then((r) => ({ name: r.question })),
  },
  'rate-card': {
    permissions: ['ad_bookings.update'],
    label: 'Rate card',
    remove: async (p, id) => p.adRateCard.delete({ where: { id }, select: { name: true } }),
  },
  booking: {
    permissions: ['ad_bookings.cancel'],
    label: 'Ad booking',
    check: async (p, id) => {
      const [lines, placed] = await Promise.all([p.adInvoiceLine.count({ where: { bookingId: id } }), p.adPlacement.count({ where: { bookingId: id } })]);
      if (lines) refuse('This booking is on an invoice. Void the invoice first, or cancel the booking instead (it stays in the records).');
      if (placed) refuse('This booking is placed on a newspaper page. Remove it from the page first.');
    },
    remove: async (p, id) => p.adBooking.delete({ where: { id }, select: { bookingNumber: true } }).then((r) => ({ name: r.bookingNumber })),
  },
  job: {
    permissions: ['careers.close', 'careers.update'],
    label: 'Job post',
    check: async (p, id) => {
      const n = await p.jobApplication.count({ where: { jobPostId: id } });
      if (n) refuse(`This job has ${n} application(s). Close the job instead; applications are deleted automatically when their keeping period ends (or delete them under Applications).`);
    },
    remove: async (p, id) => p.jobPost.delete({ where: { id }, select: { title: true } }).then((r) => ({ name: r.title })),
  },
  design: {
    permissions: ['templates.archive'],
    label: 'Newspaper design',
    check: async (p, id) => {
      const t = await p.newspaperTemplate.findUnique({ where: { id }, select: { isSystem: true, versions: { select: { id: true } } } });
      if (!t) throw new NotFoundException();
      if (t.isSystem) refuse('Built-in designs cannot be deleted (they can be hidden).', 'SYSTEM_DESIGN');
      const used = await p.newspaper.count({ where: { templateVersionId: { in: t.versions.map((v) => v.id) } } });
      if (used) refuse(`${used} newspaper issue(s) use this design. Delete or re-design those issues first.`);
    },
    remove: async (p, id) => p.newspaperTemplate.delete({ where: { id }, select: { name: true } }),
  },
  'design-upload': {
    permissions: ['templates.archive', 'templates.create'],
    label: 'Design upload',
    remove: async (p, id) => {
      const d = await p.designUpload.delete({ where: { id } });
      return { name: d.id };
    },
  },
};

@ApiTags('admin')
@ApiBearerAuth()
@Controller('delete')
export class DeletionController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // Anyone who may delete at least one kind of item reaches the route; the rule for the kind decides.
  @Delete(':type/:id') @HttpCode(200)
  @RequireAnyPermission('editions.delete', 'issues.archive', 'issues.approve', 'schedules.manage', 'reporters.delete', 'liveblogs.update', 'liveblogs.publish', 'podcasts.update', 'podcasts.publish', 'engagement.manage', 'ad_bookings.update', 'ad_bookings.cancel', 'careers.close', 'careers.update', 'templates.archive', 'templates.create', 'roles.manage')
  async remove(@Param('type') type: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    const rule = RULES[type];
    if (!rule) throw new BadRequestException({ message: 'Unknown kind of item', code: 'UNKNOWN_TYPE' });
    if (!rule.permissions.some((x) => u.permissions.has(x as never)) && !isSuper(u)) throw new ForbiddenException({ message: `You are not allowed to delete this ${rule.label.toLowerCase()}.`, code: 'FORBIDDEN' });
    await rule.check?.(this.prisma, id, u);
    let removed: { name: string } | null;
    try {
      removed = await rule.remove(this.prisma, id);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') throw new NotFoundException();
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003') refuse(`This ${rule.label.toLowerCase()} is still used elsewhere, so it was not deleted.`);
      throw e;
    }
    publicCache.bump();
    await this.audit.log({ action: `${type}.delete`, actorId: u.id, entityType: rule.label, entityId: id, metadata: { name: removed?.name ?? null } });
    return { ok: true, deleted: rule.label, name: removed?.name ?? null };
  }
}
