import { BadRequestException, ConflictException, ForbiddenException, GoneException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { CAREERS_NOTICE_VERSION, DEFAULT_APPLICATION_RETENTION_MONTHS, RESUME_MAX_BYTES } from '@trieagle/shared';
import { slugify } from '@trieagle/validation';
import type { JobPost, Prisma } from '@trieagle/database';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { VirusScanService } from '../common/virus-scan.service.js';
import { StorageService } from '../storage/storage.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { paginate } from '../common/dto/pagination.dto.js';
import { sniffResume } from './resume-sniff.js';
import type { ApplicationQueryDto, ApplyDto, JobPostDto, JobQueryDto, UpdateJobPostDto } from './dto/careers.dto.js';

/** Fields shown on the public site — never internal counts or authorship. */
const PUBLIC_JOB_SELECT = {
  slug: true,
  title: true,
  language: true,
  department: true,
  location: true,
  employmentType: true,
  experienceMinYears: true,
  experienceMaxYears: true,
  positions: true,
  salaryRange: true,
  description: true,
  requirements: true,
  applicationDeadline: true,
  publishedAt: true,
  status: true,
} satisfies Prisma.JobPostSelect;

const DUPLICATE_WINDOW_DAYS = 30;

@Injectable()
export class CareersService {
  private readonly ipKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) env: Env,
    private readonly scanner: VirusScanService,
  ) {
    this.ipKey = createHmac('sha256', Buffer.from(env.FIELD_ENCRYPTION_KEY, 'base64')).update('tt-consent-ip-v1').digest();
  }

  // ── Settings ────────────────────────────────────────────────
  async retentionMonths(): Promise<number> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: 'careers.retentionMonths' } });
    const v = Number(row?.value);
    return Number.isInteger(v) && v > 0 ? v : DEFAULT_APPLICATION_RETENTION_MONTHS;
  }

  async setRetentionMonths(months: number, actor: AuthenticatedUser) {
    const before = await this.retentionMonths();
    await this.prisma.systemSetting.upsert({
      where: { key: 'careers.retentionMonths' },
      update: { value: months, updatedById: actor.id },
      create: { key: 'careers.retentionMonths', value: months, updatedById: actor.id },
    });
    await this.audit.log({ action: 'settings.careers.retention', actorId: actor.id, entityType: 'SystemSetting', entityId: 'careers.retentionMonths', metadata: { before, after: months } });
    return { retentionMonths: months };
  }

  // ── Job posts (admin) ───────────────────────────────────────
  private isOpen(j: Pick<JobPost, 'status' | 'applicationDeadline'>, now = new Date()) {
    return j.status === 'OPEN' && (!j.applicationDeadline || j.applicationDeadline > now);
  }

  private async uniqueSlug(title: string, excludeId?: string) {
    const base = slugify(title, 70) || 'job';
    for (let i = 1; ; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      const hit = await this.prisma.jobPost.findUnique({ where: { slug }, select: { id: true } });
      if (!hit || hit.id === excludeId) return slug;
    }
  }

  private checkExperience(min?: number | null, max?: number | null) {
    if (min != null && max != null && min > max) throw new BadRequestException({ message: 'Minimum experience cannot exceed maximum', code: 'INVALID_EXPERIENCE' });
  }

  async listJobs(q: JobQueryDto) {
    const where: Prisma.JobPostWhereInput = { status: q.status, ...(q.q ? { OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { location: { contains: q.q, mode: 'insensitive' } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.jobPost.findMany({ where, orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }], include: { _count: { select: { applications: true } } }, ...paginate(q) }),
      this.prisma.jobPost.count({ where }),
    ]);
    const now = new Date();
    return {
      items: items.map(({ _count, ...j }) => ({ ...j, applicationCount: _count.applications, acceptingApplications: this.isOpen(j, now) })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async getJob(id: string) {
    const j = await this.prisma.jobPost.findUnique({ where: { id }, include: { _count: { select: { applications: true } } } });
    if (!j) throw new NotFoundException();
    const { _count, ...rest } = j;
    return { ...rest, applicationCount: _count.applications, acceptingApplications: this.isOpen(j) };
  }

  async createJob(dto: JobPostDto, actor: AuthenticatedUser) {
    this.checkExperience(dto.experienceMinYears, dto.experienceMaxYears);
    const j = await this.prisma.jobPost.create({ data: { ...dto, language: dto.language ?? 'en', slug: await this.uniqueSlug(dto.title), createdById: actor.id } });
    await this.audit.log({ action: 'careers.job.create', actorId: actor.id, entityType: 'JobPost', entityId: j.id, metadata: { title: j.title } });
    return this.getJob(j.id);
  }

  async updateJob(id: string, dto: UpdateJobPostDto, actor: AuthenticatedUser) {
    const j = await this.prisma.jobPost.findUnique({ where: { id } });
    if (!j) throw new NotFoundException();
    const data = Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) as Prisma.JobPostUpdateInput;
    this.checkExperience(dto.experienceMinYears !== undefined ? dto.experienceMinYears : j.experienceMinYears, dto.experienceMaxYears !== undefined ? dto.experienceMaxYears : j.experienceMaxYears);
    // The public URL of a vacancy that has been advertised never changes.
    if (dto.title && dto.title !== j.title && !j.publishedAt) data.slug = await this.uniqueSlug(dto.title, id);
    await this.prisma.jobPost.update({ where: { id }, data });
    await this.audit.log({ action: 'careers.job.update', actorId: actor.id, entityType: 'JobPost', entityId: id, metadata: { fields: Object.keys(data) } });
    return this.getJob(id);
  }

  async publishJob(id: string, actor: AuthenticatedUser) {
    const j = await this.prisma.jobPost.findUnique({ where: { id } });
    if (!j) throw new NotFoundException();
    if (j.applicationDeadline && j.applicationDeadline <= new Date())
      throw new BadRequestException({ message: 'Set a future application deadline (or none) before publishing', code: 'DEADLINE_PASSED' });
    await this.prisma.jobPost.update({ where: { id }, data: { status: 'OPEN', publishedAt: j.publishedAt ?? new Date(), closedAt: null } });
    await this.audit.log({ action: 'careers.job.publish', actorId: actor.id, entityType: 'JobPost', entityId: id });
    return this.getJob(id);
  }

  async closeJob(id: string, actor: AuthenticatedUser) {
    const j = await this.prisma.jobPost.findUnique({ where: { id } });
    if (!j) throw new NotFoundException();
    if (j.status !== 'OPEN') throw new ConflictException({ message: 'Only open vacancies can be closed', code: 'NOT_OPEN' });
    await this.prisma.jobPost.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date() } });
    await this.audit.log({ action: 'careers.job.close', actorId: actor.id, entityType: 'JobPost', entityId: id });
    return this.getJob(id);
  }

  // ── Public ──────────────────────────────────────────────────
  async publicJobs(language?: 'en' | 'hi') {
    const now = new Date();
    return this.prisma.jobPost.findMany({
      where: { status: 'OPEN', language, OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] },
      select: PUBLIC_JOB_SELECT,
      orderBy: { publishedAt: 'desc' },
    });
  }

  async publicJob(slug: string) {
    const j = await this.prisma.jobPost.findUnique({ where: { slug }, select: PUBLIC_JOB_SELECT });
    if (!j || !j.publishedAt || j.status === 'DRAFT' || j.status === 'ARCHIVED') throw new NotFoundException();
    const { status, ...rest } = j;
    return { ...rest, acceptingApplications: this.isOpen({ status, applicationDeadline: j.applicationDeadline }), noticeVersion: CAREERS_NOTICE_VERSION };
  }

  /**
   * Public application. Bots that fill the honeypot get an identical success response but
   * nothing is stored. The resume goes to the private bucket under RESUME scope, so it
   * never appears in the media library.
   */
  async apply(slug: string, dto: ApplyDto, file: Express.Multer.File | undefined, meta: Partial<RequestMeta>) {
    const fakeReference = () => randomUUID().slice(0, 8).toUpperCase();
    if (dto.website?.trim()) {
      await this.audit.log({ action: 'careers.application.honeypot', metadata: { slug }, meta: { ip: null, userAgent: meta.userAgent } });
      return { reference: fakeReference() };
    }
    const job = await this.prisma.jobPost.findUnique({ where: { slug } });
    if (!job || !job.publishedAt || job.status === 'DRAFT' || job.status === 'ARCHIVED') throw new NotFoundException();
    if (!this.isOpen(job)) throw new GoneException({ message: 'This vacancy is no longer accepting applications.', code: 'JOB_CLOSED' });
    if (dto.noticeVersion !== CAREERS_NOTICE_VERSION)
      throw new BadRequestException({ message: 'The privacy notice has been updated. Please reload the page and review it before applying.', code: 'NOTICE_OUTDATED' });
    if (!file?.buffer?.length) throw new BadRequestException({ message: 'Please attach your resume (PDF or Word .docx).', code: 'RESUME_REQUIRED' });
    if (file.size > RESUME_MAX_BYTES) throw new PayloadTooLargeException({ message: 'Resumes must be 5 MB or smaller.', code: 'RESUME_TOO_LARGE' });
    const type = sniffResume(file.buffer);
    if ('error' in type) throw new BadRequestException({ message: type.error, code: 'RESUME_TYPE' });

    const since = new Date(Date.now() - DUPLICATE_WINDOW_DAYS * 86_400_000);
    const dup = await this.prisma.jobApplication.findFirst({ where: { jobPostId: job.id, email: dto.email, createdAt: { gte: since }, status: { not: 'WITHDRAWN' } } });
    if (dup) throw new ConflictException({ message: 'You have already applied for this vacancy. We will be in touch.', code: 'DUPLICATE_APPLICATION' });

    const id = randomUUID();
    const key = `resumes/${new Date().toISOString().slice(0, 7).replace('-', '/')}/${id}.${type.ext}`;
    // CVs come from the public: scanned before they are stored; malware is refused.
    const scanStatus = await this.scanner.checkUpload(file.buffer, 'job application CV');
    await this.storage.put('private', key, file.buffer, type.mime);
    const retainUntil = new Date();
    retainUntil.setMonth(retainUntil.getMonth() + (await this.retentionMonths()));
    try {
      await this.prisma.$transaction(async (tx) => {
        const media = await tx.media.create({
          data: {
            kind: type.kind,
            scope: 'RESUME',
            bucket: this.storage.bucketName('private'),
            storageKey: key,
            originalName: `resume-${id.slice(0, 8)}.${type.ext}`, // the applicant's own file name is not kept
            mimeType: type.mime,
            sizeBytes: BigInt(file.size),
            checksumSha256: createHash('sha256').update(file.buffer).digest('hex'),
            isPrivate: true,
            scanStatus,
          },
        });
        const consent = await tx.consentRecord.create({
          data: {
            purpose: 'JOB_APPLICATION',
            noticeVersion: dto.noticeVersion,
            subjectEmail: dto.email,
            granted: true,
            ipHash: meta.ip ? createHmac('sha256', this.ipKey).update(meta.ip).digest('hex') : null,
          },
        });
        await tx.jobApplication.create({
          data: {
            id,
            jobPostId: job.id,
            fullName: dto.fullName,
            email: dto.email,
            phone: dto.phone ?? null,
            city: dto.city ?? null,
            experienceYears: dto.experienceYears ?? null,
            currentRole: dto.currentRole ?? null,
            portfolioUrl: dto.portfolioUrl ?? null,
            coverLetter: dto.coverLetter ?? null,
            resumeMediaId: media.id,
            consentRecordId: consent.id,
            retainUntil,
            events: { create: { fromStatus: null, toStatus: 'RECEIVED', note: 'Submitted on the website' } },
          },
        });
      });
    } catch (e) {
      await this.storage.delete('private', key);
      throw e;
    }
    // Audit without personal data: only the job and the application id.
    await this.audit.log({ action: 'careers.application.received', entityType: 'JobApplication', entityId: id, metadata: { jobPostId: job.id } });
    await this.notifications.toPermission('applications.read', { type: 'careers.application', title: `New application: ${job.title}`, link: `/applications?id=${id}` });
    return { reference: id.slice(0, 8).toUpperCase() };
  }

  // ── Applications (HR) ───────────────────────────────────────
  async listApplications(q: ApplicationQueryDto) {
    const where: Prisma.JobApplicationWhereInput = {
      jobPostId: q.jobPostId,
      status: q.status,
      ...(q.q ? { OR: [{ fullName: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }, { city: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [items, total, counts] = await Promise.all([
      this.prisma.jobApplication.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: { id: true, fullName: true, email: true, city: true, experienceYears: true, currentRole: true, status: true, createdAt: true, retainUntil: true, jobPost: { select: { id: true, title: true } } },
        ...paginate(q),
      }),
      this.prisma.jobApplication.count({ where }),
      this.prisma.jobApplication.groupBy({ by: ['status'], where: { ...where, status: undefined }, _count: { _all: true } }),
    ]);
    return { items, total, page: q.page, pageSize: q.pageSize, statusCounts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) };
  }

  async getApplication(id: string, actor: AuthenticatedUser) {
    const a = await this.prisma.jobApplication.findUnique({
      where: { id },
      include: {
        jobPost: { select: { id: true, title: true, slug: true } },
        resume: { select: { mimeType: true, sizeBytes: true } },
        consent: { select: { noticeVersion: true, grantedAt: true } },
        events: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!a) throw new NotFoundException();
    // Access to applicant personal data is itself audited (DPDP accountability).
    await this.audit.log({ action: 'careers.application.view', actorId: actor.id, entityType: 'JobApplication', entityId: id });
    const actors = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: a.events.map((e) => e.actorId).filter((x): x is string => Boolean(x)) } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]),
    );
    return {
      ...a,
      resume: a.resume ? { mimeType: a.resume.mimeType, sizeBytes: Number(a.resume.sizeBytes) } : null,
      events: a.events.map((e) => ({ ...e, actor: e.actorId ? (actors.get(e.actorId) ?? 'Staff') : 'Applicant' })),
    };
  }

  async setStatus(id: string, status: Prisma.JobApplicationUpdateInput['status'] & string, note: string | null | undefined, actor: AuthenticatedUser) {
    const a = await this.prisma.jobApplication.findUnique({ where: { id }, select: { status: true } });
    if (!a) throw new NotFoundException();
    if (a.status === status) throw new ConflictException({ message: 'The application already has this status', code: 'SAME_STATUS' });
    await this.prisma.$transaction([
      this.prisma.jobApplication.update({ where: { id }, data: { status: status as never } }),
      this.prisma.jobApplicationEvent.create({ data: { applicationId: id, fromStatus: a.status, toStatus: status as never, actorId: actor.id, note: note ?? null } }),
    ]);
    await this.audit.log({ action: 'careers.application.status', actorId: actor.id, entityType: 'JobApplication', entityId: id, metadata: { from: a.status, to: status } });
    return this.getApplication(id, actor);
  }

  async setNotes(id: string, internalNotes: string | null, actor: AuthenticatedUser) {
    await this.prisma.jobApplication.update({ where: { id }, data: { internalNotes } });
    await this.audit.log({ action: 'careers.application.notes', actorId: actor.id, entityType: 'JobApplication', entityId: id });
    return { ok: true };
  }

  async resume(id: string, actor: AuthenticatedUser) {
    const a = await this.prisma.jobApplication.findUnique({ where: { id }, include: { resume: true } });
    if (!a?.resume) throw new NotFoundException();
    await this.audit.log({ action: 'careers.application.resume_download', actorId: actor.id, entityType: 'JobApplication', entityId: id });
    const safeName = `${slugify(a.fullName, 40) || 'applicant'}-resume.${a.resume.mimeType === 'application/pdf' ? 'pdf' : 'docx'}`;
    return { stream: await this.storage.get('private', a.resume.storageKey), mime: a.resume.mimeType, filename: safeName };
  }

  /** Erasure: removes the application, its resume and its history; keeps a consent record without the email. */
  async erase(id: string, reason: string | undefined, actor: AuthenticatedUser) {
    if (!actor.permissions.has('applications.delete')) throw new ForbiddenException();
    const a = await this.prisma.jobApplication.findUnique({ where: { id }, include: { resume: true } });
    if (!a) throw new NotFoundException();
    await this.prisma.$transaction(async (tx) => {
      await tx.jobApplication.delete({ where: { id } });
      if (a.resumeMediaId) await tx.media.delete({ where: { id: a.resumeMediaId } });
      if (a.consentRecordId) await tx.consentRecord.update({ where: { id: a.consentRecordId }, data: { subjectEmail: null, withdrawnAt: new Date() } });
    });
    if (a.resume) await this.storage.delete('private', a.resume.storageKey);
    await this.audit.log({ action: 'careers.application.erased', actorId: actor.id, entityType: 'JobApplication', entityId: id, metadata: { jobPostId: a.jobPostId, reason: reason ?? null } });
  }
}
