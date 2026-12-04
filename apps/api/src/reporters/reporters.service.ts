import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { slugify } from '@trieagle/validation';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { CreateReporterDto, UpdateReporterDto } from './dto/reporter.dto.js';

/** Bylines. A reporter may be linked to a staff login or be an external contributor. */
@Injectable()
export class ReportersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Full records (with linked staff login) for reporter managers; byline pickers used by
   * every writer get public byline fields only — never staff email addresses.
   */
  list(includeInactive: boolean, full: boolean) {
    if (!full)
      return this.prisma.reporter.findMany({
        where: { isActive: true },
        orderBy: { displayNameEn: 'asc' },
        select: { id: true, slug: true, displayNameEn: true, displayNameHi: true, designation: true, beat: true },
      });
    return this.prisma.reporter.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: { displayNameEn: 'asc' },
      include: { user: { select: { id: true, email: true, displayName: true } }, _count: { select: { articles: true } } },
    });
  }

  private async uniqueSlug(name: string, excludeId?: string) {
    const base = slugify(name, 60) || 'reporter';
    for (let i = 1; ; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      const hit = await this.prisma.reporter.findUnique({ where: { slug } });
      if (!hit || hit.id === excludeId) return slug;
    }
  }

  async create(dto: CreateReporterDto, actor: AuthenticatedUser) {
    if (dto.userId && (await this.prisma.reporter.findUnique({ where: { userId: dto.userId } })))
      throw new BadRequestException({ message: 'This user already has a reporter profile', code: 'REPORTER_EXISTS' });
    const r = await this.prisma.reporter.create({ data: { ...dto, slug: await this.uniqueSlug(dto.displayNameEn) } });
    await this.audit.log({ action: 'reporter.create', actorId: actor.id, entityType: 'Reporter', entityId: r.id, metadata: { name: r.displayNameEn } });
    return r;
  }

  async update(id: string, dto: UpdateReporterDto, actor: AuthenticatedUser) {
    const r = await this.prisma.reporter.findUnique({ where: { id } });
    if (!r) throw new NotFoundException();
    const updated = await this.prisma.reporter.update({
      where: { id },
      data: { ...dto, slug: dto.displayNameEn && dto.displayNameEn !== r.displayNameEn ? await this.uniqueSlug(dto.displayNameEn, id) : undefined },
    });
    await this.audit.log({ action: 'reporter.update', actorId: actor.id, entityType: 'Reporter', entityId: id });
    return updated;
  }
}
