import { Body, Controller, ConflictException, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CreateEditionDto, UpdateEditionDto } from './dto/edition.dto.js';

/**
 * Publications (language × frequency) and their city/regional editions. Used by
 * advertising bookings now and by the issue builder (Phase 8).
 */
@ApiTags('editions')
@ApiBearerAuth()
@Controller()
export class EditionsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get('publications')
  @RequireAnyPermission('editions.read', 'ad_bookings.read', 'articles.create', 'issues.read')
  publications() {
    return this.prisma.publication.findMany({
      where: { isActive: true },
      orderBy: [{ language: 'asc' }, { frequency: 'asc' }],
      select: { id: true, slug: true, name: true, language: true, frequency: true, editions: { orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] } },
    });
  }

  @Post('editions')
  @RequirePermissions('editions.create')
  async create(@Body() dto: CreateEditionDto, @CurrentUser() u: AuthenticatedUser) {
    if (!(await this.prisma.publication.findUnique({ where: { id: dto.publicationId } }))) throw new NotFoundException();
    const e = await this.prisma.edition.create({ data: { ...dto, sortOrder: dto.sortOrder ?? 0 } });
    await this.audit.log({ action: 'edition.create', actorId: u.id, entityType: 'Edition', entityId: e.id, metadata: { name: e.name } });
    return e;
  }

  @Patch('editions/:id')
  @RequirePermissions('editions.update')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEditionDto, @CurrentUser() u: AuthenticatedUser) {
    if (dto.isActive === false) {
      const future = await this.prisma.adBooking.count({ where: { editionId: id, status: { notIn: ['CANCELLED', 'PUBLISHED'] }, publishDate: { gte: new Date() } } });
      if (future) throw new ConflictException({ message: `${future} upcoming ad bookings use this edition. Move or cancel them first.`, code: 'EDITION_IN_USE' });
    }
    const e = await this.prisma.edition.update({ where: { id }, data: Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) });
    await this.audit.log({ action: 'edition.update', actorId: u.id, entityType: 'Edition', entityId: id, metadata: { fields: Object.keys(dto) } });
    return e;
  }
}
