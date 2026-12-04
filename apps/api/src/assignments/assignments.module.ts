import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDate, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import type { Prisma } from '@trieagle/database';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

const trimNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);
const PRIORITY = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
const STATUS = ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'FILED', 'RETURNED', 'COMPLETED', 'CANCELLED'] as const;

class AssignmentDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(3, 200) title!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(4000) brief?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) beat?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsIn(['en', 'hi']) language?: 'en' | 'hi';
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') editionId?: string | null;
  @ApiProperty() @IsUUID('4') reporterId!: string;
  @ApiPropertyOptional({ enum: PRIORITY }) @IsOptional() @IsIn(PRIORITY as unknown as string[]) priority?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() deadline?: Date | null;
}
class AssignmentUpdateDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(3, 200) title?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(4000) brief?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(80) beat?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') editionId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') reporterId?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(PRIORITY as unknown as string[]) priority?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() deadline?: Date | null;
}
class StatusDto {
  @ApiProperty({ enum: STATUS }) @IsIn(STATUS as unknown as string[]) status!: (typeof STATUS)[number];
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') articleId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trimNull) @IsString() @MaxLength(4000) feedback?: string | null;
}

/** Moves a reporter may make on their own assignment; everything else is the desk's. */
const REPORTER_MOVES: Record<string, string[]> = { ASSIGNED: ['ACCEPTED'], ACCEPTED: ['IN_PROGRESS', 'FILED'], IN_PROGRESS: ['FILED'], RETURNED: ['IN_PROGRESS', 'FILED'] };
const DESK_MOVES: Record<string, string[]> = { FILED: ['COMPLETED', 'RETURNED'], ASSIGNED: ['CANCELLED'], ACCEPTED: ['CANCELLED'], IN_PROGRESS: ['CANCELLED'], RETURNED: ['CANCELLED'], CANCELLED: ['ASSIGNED'] };

/**
 * Story assignments: the desk briefs a reporter with a deadline; the reporter accepts, works on and
 * files it (linking the story); the desk completes it or returns it with feedback. Reporters see and
 * move only their own assignments; editors with `assignments.*` manage all of them.
 */
@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private desk(u: AuthenticatedUser) {
    return u.permissions.has('assignments.read' as never);
  }
  private async myReporterId(u: AuthenticatedUser) {
    return (await this.prisma.reporter.findUnique({ where: { userId: u.id }, select: { id: true } }))?.id ?? null;
  }

  async list(q: { status?: string; reporterId?: string; mine?: string; open?: string }, u: AuthenticatedUser) {
    const mineOnly = !this.desk(u) || q.mine === 'true';
    const me = await this.myReporterId(u);
    if (mineOnly && !me) return { items: [], counts: {} };
    const where: Prisma.StoryAssignmentWhereInput = {
      ...(mineOnly ? { reporterId: me! } : q.reporterId ? { reporterId: q.reporterId } : {}),
      ...(q.status && (STATUS as readonly string[]).includes(q.status) ? { status: q.status } : q.open === 'true' ? { status: { notIn: ['COMPLETED', 'CANCELLED'] } } : {}),
    };
    const [items, counts] = await Promise.all([
      this.prisma.storyAssignment.findMany({ where, orderBy: [{ deadline: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }], take: 200, include: { reporter: { select: { id: true, displayNameEn: true, displayNameHi: true, beat: true } } } }),
      this.prisma.storyAssignment.groupBy({ by: ['status'], where: mineOnly ? { reporterId: me! } : {}, _count: { _all: true } }),
    ]);
    const now = Date.now();
    return {
      items: items.map((a) => ({ ...a, overdue: Boolean(a.deadline && a.deadline.getTime() < now && !['FILED', 'COMPLETED', 'CANCELLED'].includes(a.status)) })),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
    };
  }

  async create(dto: AssignmentDto, u: AuthenticatedUser) {
    const r = await this.prisma.reporter.findUnique({ where: { id: dto.reporterId } });
    if (!r?.isActive) throw new BadRequestException({ message: 'Choose an active reporter', code: 'INVALID_REPORTER' });
    if (dto.deadline && dto.deadline.getTime() < Date.now() - 60_000) throw new BadRequestException({ message: 'The deadline is in the past', code: 'INVALID_DEADLINE' });
    const a = await this.prisma.storyAssignment.create({ data: { ...dto, assignedById: u.id, beat: dto.beat ?? r.beat } });
    await this.audit.log({ action: 'assignment.create', actorId: u.id, entityType: 'StoryAssignment', entityId: a.id, metadata: { reporterId: r.id, deadline: dto.deadline?.toISOString() } });
    return a;
  }

  async update(id: string, dto: AssignmentUpdateDto, u: AuthenticatedUser) {
    const a = await this.prisma.storyAssignment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    const data = Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));
    const r = await this.prisma.storyAssignment.update({ where: { id }, data });
    await this.audit.log({ action: 'assignment.update', actorId: u.id, entityType: 'StoryAssignment', entityId: id, metadata: { fields: Object.keys(data) } });
    return r;
  }

  async move(id: string, dto: StatusDto, u: AuthenticatedUser) {
    const a = await this.prisma.storyAssignment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    const me = await this.myReporterId(u);
    const own = me === a.reporterId;
    const deskOk = u.permissions.has('assignments.update' as never) && (DESK_MOVES[a.status] ?? []).includes(dto.status);
    const ownOk = own && (REPORTER_MOVES[a.status] ?? []).includes(dto.status);
    if (!deskOk && !ownOk) {
      if (!own && !u.permissions.has('assignments.update' as never)) throw new ForbiddenException({ message: 'This assignment belongs to another reporter', code: 'NOT_YOURS' });
      throw new ConflictException({ message: `An assignment that is ${a.status.toLowerCase().replace('_', ' ')} cannot move to ${dto.status.toLowerCase().replace('_', ' ')}`, code: 'INVALID_TRANSITION' });
    }
    if (dto.status === 'FILED') {
      if (!dto.articleId) throw new BadRequestException({ message: 'Choose the story you filed', code: 'ARTICLE_REQUIRED' });
      const art = await this.prisma.article.findUnique({ where: { id: dto.articleId }, select: { id: true } });
      if (!art) throw new BadRequestException({ message: 'Story not found', code: 'ARTICLE_NOT_FOUND' });
    }
    if (dto.status === 'RETURNED' && !dto.feedback?.trim()) throw new BadRequestException({ message: 'Write the feedback for the reporter', code: 'COMMENT_REQUIRED' });
    const r = await this.prisma.storyAssignment.update({
      where: { id },
      data: {
        status: dto.status,
        ...(dto.status === 'FILED' ? { articleId: dto.articleId, filedAt: new Date() } : {}),
        ...(dto.status === 'COMPLETED' ? { completedAt: new Date() } : {}),
        ...(dto.feedback !== undefined ? { feedback: dto.feedback } : {}),
      },
    });
    await this.audit.log({ action: `assignment.${dto.status.toLowerCase()}`, actorId: u.id, entityType: 'StoryAssignment', entityId: id, metadata: { from: a.status, articleId: dto.articleId } });
    return r;
  }

  async remove(id: string, u: AuthenticatedUser) {
    await this.prisma.storyAssignment.delete({ where: { id } }).catch(() => {
      throw new NotFoundException();
    });
    await this.audit.log({ action: 'assignment.delete', actorId: u.id, entityType: 'StoryAssignment', entityId: id });
  }

  /** A reporter's record: assignments and stories by status, with the latest stories. */
  async history(reporterId: string) {
    const r = await this.prisma.reporter.findUnique({ where: { id: reporterId } });
    if (!r) throw new NotFoundException();
    const [byStatus, recent, assignments, onTime] = await Promise.all([
      this.prisma.article.groupBy({ by: ['status'], where: { reporterId }, _count: { _all: true } }),
      this.prisma.article.findMany({ where: { reporterId }, orderBy: { updatedAt: 'desc' }, take: 25, select: { id: true, headline: true, status: true, language: true, updatedAt: true, publishedAt: true } }),
      this.prisma.storyAssignment.groupBy({ by: ['status'], where: { reporterId }, _count: { _all: true } }),
      this.prisma.storyAssignment.findMany({ where: { reporterId, filedAt: { not: null }, deadline: { not: null } }, select: { filedAt: true, deadline: true } }),
    ]);
    return {
      reporter: { id: r.id, name: r.displayNameEn, beat: r.beat, profileType: r.profileType, regions: r.regions },
      stories: Object.fromEntries(byStatus.map((x) => [x.status, x._count._all])),
      assignments: Object.fromEntries(assignments.map((x) => [x.status, x._count._all])),
      filedOnTime: onTime.length ? { onTime: onTime.filter((x) => x.filedAt! <= x.deadline!).length, total: onTime.length } : null,
      recent,
    };
  }
}

@ApiTags('assignments')
@ApiBearerAuth()
@Controller()
export class AssignmentsController {
  constructor(private readonly svc: AssignmentsService) {}

  @Get('assignments') @RequireAnyPermission('assignments.read', 'articles.create')
  list(@Query() q: Record<string, string>, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.list(q, u);
  }
  @Post('assignments') @RequirePermissions('assignments.create')
  create(@Body() dto: AssignmentDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.create(dto, u);
  }
  @Patch('assignments/:id') @RequirePermissions('assignments.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignmentUpdateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.update(id, dto, u);
  }
  @Post('assignments/:id/status') @HttpCode(200) @RequireAnyPermission('assignments.update', 'articles.create')
  move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.move(id, dto, u);
  }
  @Delete('assignments/:id') @HttpCode(204) @RequirePermissions('assignments.delete')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    await this.svc.remove(id, u);
  }
  @Get('reporters/:id/history') @RequirePermissions('reporters.read')
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.history(id);
  }
}

@Module({ controllers: [AssignmentsController], providers: [AssignmentsService] })
export class AssignmentsModule {}
