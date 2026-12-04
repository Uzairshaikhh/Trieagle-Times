import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@trieagle/database';
import { sameJson } from '@trieagle/shared';
import { TEMPLATE_CATEGORIES, TEMPLATE_SCHEMA_VERSION, validateFamily, variantFingerprint, variantSpecSchema, type FamilySpecInput, type TemplateCategory } from '@trieagle/template-schema';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';

export interface LibraryQuery {
  status?: string;
  category?: string;
  language?: 'en' | 'hi';
  q?: string;
  editionId?: string;
  origin?: 'system' | 'custom';
}

const STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'ARCHIVED'] as const;

/**
 * Template & design library. Shipped families (the 100-family library and the official
 * design) are synced from code; custom designs (duplicates, issues saved as designs, and
 * layouts reconstructed from uploads) are created here. A custom design — or a new
 * version of an active one — only becomes usable when the Super Admin approves it
 * (`templates.approve`); nothing silently replaces an approved master.
 */
@Injectable()
export class TemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  async list(q: LibraryQuery) {
    const term = q.q?.trim().slice(0, 80);
    const rows = await this.prisma.newspaperTemplate.findMany({
      where: {
        ...(q.status && (STATUSES as readonly string[]).includes(q.status) ? { status: q.status as never } : {}),
        ...(q.category && (TEMPLATE_CATEGORIES as readonly string[]).includes(q.category) ? { category: q.category as never } : {}),
        ...(q.origin === 'system' ? { isSystem: true } : q.origin === 'custom' ? { isSystem: false } : {}),
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { familyKey: { contains: term, mode: 'insensitive' } }, { description: { contains: term, mode: 'insensitive' } }, { styleTags: { has: term.toLowerCase() } }] } : {}),
        ...(q.editionId ? { OR: [{ editionAssignments: { none: {} } }, { editionAssignments: { some: { editionId: q.editionId } } }] } : {}),
        ...(q.language ? { versions: { some: { language: q.language, isCurrent: true } } } : {}),
      },
      orderBy: [{ category: 'asc' }, { familyKey: 'asc' }],
      include: {
        versions: { orderBy: { version: 'desc' }, select: { id: true, language: true, version: true, isCurrent: true, reviewStatus: true, spec: true, createdAt: true } },
        editionAssignments: { select: { edition: { select: { id: true, name: true } } } },
        designUploads: { select: { id: true, name: true }, take: 1 },
      },
    });
    const creators = await this.users(rows.map((r) => r.createdById));
    return rows.map((t) => {
      const cur = t.versions.find((v) => v.isCurrent && v.language === (q.language ?? 'en')) ?? t.versions.find((v) => v.isCurrent);
      const spec = cur ? variantSpecSchema.safeParse(cur.spec).data : undefined;
      return {
        id: t.id,
        familyKey: t.familyKey,
        name: t.name,
        category: t.category,
        description: t.description,
        styleTags: t.styleTags,
        status: t.status,
        isSystem: t.isSystem,
        createdAt: t.createdAt,
        createdBy: t.createdById ? (creators.get(t.createdById) ?? null) : t.isSystem ? 'Template library' : null,
        version: cur?.version ?? null,
        languages: [...new Set(t.versions.filter((v) => v.isCurrent).map((v) => v.language))],
        pendingVersions: t.versions.filter((v) => v.reviewStatus === 'PENDING').length,
        pageCount: spec?.pages.length ?? 0,
        page: spec ? { widthMm: spec.page.trimWidthMm, heightMm: spec.page.trimHeightMm } : null,
        editions: t.editionAssignments.map((a) => a.edition),
        designUpload: t.designUploads[0] ?? null,
        preview: spec ? { language: spec.language, page: spec.page, palette: spec.palette, pages: spec.pages.map((p) => ({ role: p.role, language: p.language ?? null, grid: p.grid, blocks: p.blocks.map((b) => ({ type: b.type, frame: b.frame, mm: b.mm, layer: b.layer })) })) } : null,
      };
    });
  }

  private async users(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    const rows = list.length ? await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, displayName: true } }) : [];
    return new Map(rows.map((r) => [r.id, r.displayName]));
  }

  async detail(id: string) {
    const t = await this.prisma.newspaperTemplate.findUnique({
      where: { id },
      include: {
        versions: { orderBy: [{ language: 'asc' }, { version: 'desc' }], select: { id: true, language: true, version: true, isCurrent: true, reviewStatus: true, changeNote: true, createdAt: true, createdById: true, spec: true } },
        references: { include: { media: true }, orderBy: [{ pageIndex: 'asc' }, { createdAt: 'asc' }] },
        editionAssignments: { select: { edition: { select: { id: true, name: true, publication: { select: { language: true } } } } } },
        designUploads: { select: { id: true, name: true, status: true, version: true } },
        clonedFrom: { select: { id: true, name: true, familyKey: true } },
      },
    });
    if (!t) throw new NotFoundException();
    const usedBy = await this.prisma.newspaper.count({ where: { templateVersion: { templateId: id } } });
    const people = await this.users([t.createdById, t.reviewedById, ...t.versions.map((v) => v.createdById)]);
    return {
      ...t,
      usedBy,
      createdBy: t.createdById ? people.get(t.createdById) : t.isSystem ? 'Template library' : null,
      reviewedBy: t.reviewedById ? people.get(t.reviewedById) : null,
      versions: t.versions.map((v) => ({ ...v, createdBy: v.createdById ? people.get(v.createdById) : null })),
      references: t.references.map((r) => ({ id: r.id, title: r.title, notes: r.notes, pageIndex: r.pageIndex, language: r.language, url: r.media ? this.storage.signFilePath(r.media.id, 'web', 6 * 3600) : null, widthPx: r.media?.widthPx ?? null, heightPx: r.media?.heightPx ?? null })),
      editions: t.editionAssignments.map((a) => a.edition),
    };
  }

  /** Next free key for custom designs: TT-CUS-0001, TT-CUS-0002, … */
  private async nextCustomKey(tx: Prisma.TransactionClient | PrismaService = this.prisma) {
    const rows = await tx.newspaperTemplate.findMany({ where: { familyKey: { startsWith: 'TT-CUS-' } }, select: { familyKey: true } });
    const max = rows.reduce((m, r) => Math.max(m, Number(r.familyKey.slice(7)) || 0), 0);
    return `TT-CUS-${String(max + 1).padStart(4, '0')}`;
  }

  /**
   * Installs a custom family as a DRAFT template (both language variants, current, not yet
   * usable for issues). Throws with the validation problems if the family is invalid.
   */
  async installCustom(family: FamilySpecInput, u: AuthenticatedUser, opts: { clonedFromId?: string; changeNote: string; references?: { mediaId: string; title: string; pageIndex: number | null; language: 'en' | 'hi' | null }[] }) {
    const key = await this.nextCustomKey();
    const r = validateFamily({ ...family, familyKey: key });
    if (!r.ok || !r.spec) throw new BadRequestException({ message: 'This design is not a valid newspaper template yet', code: 'INVALID_DESIGN', details: r.issues.filter((i) => i.level === 'error').slice(0, 30) });
    const f = r.spec;
    const t = await this.prisma.$transaction(async (tx) => {
      const t = await tx.newspaperTemplate.create({ data: { familyKey: key, name: f.name, category: f.category, description: f.description, styleTags: f.styleTags, status: 'DRAFT', isSystem: false, createdById: u.id, clonedFromId: opts.clonedFromId ?? null } });
      for (const language of ['en', 'hi'] as const) {
        const variant = f.variants[language];
        await tx.templateVersion.create({
          data: {
            templateId: t.id,
            language,
            version: 1,
            isCurrent: true,
            reviewStatus: 'APPROVED',
            schemaVersion: TEMPLATE_SCHEMA_VERSION,
            spec: { familyKey: key, name: f.name, identity: f.identity, ...variant } as unknown as Prisma.InputJsonValue,
            fingerprint: variantFingerprint(variant),
            changeNote: opts.changeNote,
            createdById: u.id,
            pages: { create: variant.pages.map((p, pageIndex) => ({ pageIndex, role: p.role, layout: p as unknown as Prisma.InputJsonValue })) },
          },
        });
      }
      for (const ref of opts.references ?? []) await tx.templateDesignReference.create({ data: { templateId: t.id, title: ref.title, mediaId: ref.mediaId, pageIndex: ref.pageIndex, language: ref.language } });
      return t;
    });
    await this.audit.log({ action: 'template.create', actorId: u.id, entityType: 'NewspaperTemplate', entityId: t.id, metadata: { familyKey: key, note: opts.changeNote } });
    return { id: t.id, familyKey: key, warnings: r.issues.filter((i) => i.level === 'warning').slice(0, 30) };
  }

  /** Full family spec of a template's current versions (both languages). */
  async familyOf(id: string): Promise<FamilySpecInput> {
    const t = await this.prisma.newspaperTemplate.findUnique({ where: { id }, include: { versions: { where: { isCurrent: true } } } });
    if (!t) throw new NotFoundException();
    const en = t.versions.find((v) => v.language === 'en');
    const hi = t.versions.find((v) => v.language === 'hi');
    if (!en || !hi) throw new ConflictException({ message: 'This template is missing a language version', code: 'INCOMPLETE_TEMPLATE' });
    const strip = (spec: unknown) => {
      const { familyKey: _k, name: _n, identity: _i, ...variant } = spec as Record<string, unknown>;
      return variant;
    };
    const identity = (en.spec as { identity?: FamilySpecInput['identity'] }).identity ?? { mastheadComposition: 'As designed.', headlineHierarchy: 'As designed.', gridStrategy: 'As designed.', imageStrategy: 'As designed.', whitespaceStrategy: 'As designed.', adStrategy: 'As designed.' };
    return { schemaVersion: TEMPLATE_SCHEMA_VERSION, familyKey: t.familyKey, name: t.name, category: t.category as TemplateCategory, description: t.description, styleTags: t.styleTags, identity, version: en.version, variants: { en: strip(en.spec), hi: strip(hi.spec) } as never };
  }

  async duplicate(id: string, name: string | undefined, u: AuthenticatedUser) {
    const src = await this.prisma.newspaperTemplate.findUnique({ where: { id }, include: { references: true } });
    if (!src) throw new NotFoundException();
    const family = await this.familyOf(id);
    const res = await this.installCustom(
      { ...family, name: name?.trim() || `${src.name} (copy)`, category: src.category === 'OFFICIAL_REFERENCE' ? 'CUSTOM' : (src.category as TemplateCategory) },
      u,
      { clonedFromId: id, changeNote: `Duplicated from ${src.familyKey}`, references: src.references.filter((r) => r.mediaId).map((r) => ({ mediaId: r.mediaId!, title: r.title, pageIndex: r.pageIndex, language: r.language })) },
    );
    await this.audit.log({ action: 'template.duplicate', actorId: u.id, entityType: 'NewspaperTemplate', entityId: res.id, metadata: { from: src.familyKey } });
    return res;
  }

  async update(id: string, dto: { name?: string; description?: string; category?: string; styleTags?: string[] }, u: AuthenticatedUser) {
    const t = await this.prisma.newspaperTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    if (t.isSystem) throw new ForbiddenException({ message: 'Library templates are maintained in code. Duplicate it to make your own version.', code: 'SYSTEM_TEMPLATE' });
    if (dto.category && !(TEMPLATE_CATEGORIES as readonly string[]).includes(dto.category)) throw new BadRequestException({ message: 'Unknown category', code: 'INVALID_CATEGORY' });
    if (dto.category === 'OFFICIAL_REFERENCE' && !u.permissions.has('templates.approve')) throw new ForbiddenException({ message: 'Only the Super Admin can mark a design as official', code: 'FORBIDDEN' });
    await this.prisma.newspaperTemplate.update({ where: { id }, data: { ...(dto.name?.trim() ? { name: dto.name.trim().slice(0, 120) } : {}), ...(dto.description?.trim() ? { description: dto.description.trim().slice(0, 1000) } : {}), ...(dto.category ? { category: dto.category as never } : {}), ...(dto.styleTags ? { styleTags: dto.styleTags.map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 12) } : {}) } });
    await this.audit.log({ action: 'template.update', actorId: u.id, entityType: 'NewspaperTemplate', entityId: id, metadata: dto });
    return this.detail(id);
  }

  /**
   * Saves an edited family as a new version. Drafts are updated in place (new current
   * version); for an ACTIVE template the new version is PENDING and the approved one stays
   * current until the Super Admin approves the change.
   */
  async saveVersion(id: string, family: FamilySpecInput, note: string, u: AuthenticatedUser) {
    const t = await this.prisma.newspaperTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    if (t.isSystem) throw new ForbiddenException({ message: 'Library templates are maintained in code. Duplicate it to make your own version.', code: 'SYSTEM_TEMPLATE' });
    if (t.status === 'ARCHIVED') throw new ConflictException({ message: 'Reactivate this design before editing it', code: 'ARCHIVED' });
    if (t.status === 'PENDING_APPROVAL') throw new ConflictException({ message: 'This design is with the Super Admin for approval', code: 'PENDING' });
    const r = validateFamily({ ...family, familyKey: t.familyKey, name: t.name, category: t.category });
    if (!r.ok || !r.spec) throw new BadRequestException({ message: 'This design is not a valid newspaper template', code: 'INVALID_DESIGN', details: r.issues.filter((i) => i.level === 'error').slice(0, 30) });
    const live = t.status === 'ACTIVE';
    let changed = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const language of ['en', 'hi'] as const) {
        const variant = r.spec!.variants[language];
        const spec = { familyKey: t.familyKey, name: t.name, identity: r.spec!.identity, ...variant } as unknown as Prisma.InputJsonValue;
        const current = await tx.templateVersion.findFirst({ where: { templateId: id, language, isCurrent: true } });
        if (current && sameJson(current.spec, spec)) continue;
        const last = await tx.templateVersion.findFirst({ where: { templateId: id, language }, orderBy: { version: 'desc' } });
        if (live) await tx.templateVersion.updateMany({ where: { templateId: id, language, reviewStatus: 'PENDING' }, data: { reviewStatus: 'REJECTED', changeNote: 'Superseded by a newer change' } });
        else await tx.templateVersion.updateMany({ where: { templateId: id, language }, data: { isCurrent: false } });
        await tx.templateVersion.create({
          data: { templateId: id, language, version: (last?.version ?? 0) + 1, isCurrent: !live, reviewStatus: live ? 'PENDING' : 'APPROVED', schemaVersion: TEMPLATE_SCHEMA_VERSION, spec, fingerprint: variantFingerprint(variant), changeNote: note.slice(0, 500), createdById: u.id, pages: { create: variant.pages.map((p, pageIndex) => ({ pageIndex, role: p.role, layout: p as unknown as Prisma.InputJsonValue })) } },
        });
        changed++;
      }
    });
    await this.audit.log({ action: 'template.version', actorId: u.id, entityType: 'NewspaperTemplate', entityId: id, metadata: { changed, pendingApproval: live } });
    if (live && changed) await this.notifications.toPermission('templates.approve', { type: 'template-change', title: `Design change for approval: ${t.name}`, body: note.slice(0, 200), link: `/templates/${id}` }, u.id);
    return { changed, pendingApproval: live && changed > 0 };
  }

  async submit(id: string, u: AuthenticatedUser) {
    const t = await this.prisma.newspaperTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    if (t.isSystem) throw new ConflictException({ message: 'Library templates are already approved', code: 'SYSTEM_TEMPLATE' });
    if (!['DRAFT', 'REJECTED'].includes(t.status)) throw new ConflictException({ message: 'Only a draft or rejected design can be submitted', code: 'INVALID_STATUS' });
    await this.prisma.newspaperTemplate.update({ where: { id }, data: { status: 'PENDING_APPROVAL', submittedAt: new Date() } });
    await this.audit.log({ action: 'template.submit', actorId: u.id, entityType: 'NewspaperTemplate', entityId: id });
    await this.notifications.toPermission('templates.approve', { type: 'template-submitted', title: `New design for approval: ${t.name}`, body: t.familyKey, link: `/templates/${id}` }, u.id);
    return this.detail(id);
  }

  /** Super Admin decision on a submitted design or on pending changes to an active one. */
  async review(id: string, decision: 'APPROVE' | 'REJECT', note: string | undefined, u: AuthenticatedUser) {
    const t = await this.prisma.newspaperTemplate.findUnique({ where: { id }, include: { versions: { where: { reviewStatus: 'PENDING' } } } });
    if (!t) throw new NotFoundException();
    if (decision === 'REJECT' && !note?.trim()) throw new BadRequestException({ message: 'Please give a reason', code: 'COMMENT_REQUIRED' });
    const pendingDesign = t.status === 'PENDING_APPROVAL';
    const pendingVersions = t.versions.length > 0;
    if (!pendingDesign && !pendingVersions) throw new ConflictException({ message: 'Nothing is waiting for approval on this design', code: 'NOTHING_PENDING' });
    await this.prisma.$transaction(async (tx) => {
      if (pendingVersions) {
        for (const v of t.versions) {
          if (decision === 'APPROVE') {
            await tx.templateVersion.updateMany({ where: { templateId: id, language: v.language, isCurrent: true }, data: { isCurrent: false } });
            await tx.templateVersion.update({ where: { id: v.id }, data: { isCurrent: true, reviewStatus: 'APPROVED' } });
          } else await tx.templateVersion.update({ where: { id: v.id }, data: { reviewStatus: 'REJECTED' } });
        }
      }
      await tx.newspaperTemplate.update({ where: { id }, data: { ...(pendingDesign ? { status: decision === 'APPROVE' ? 'ACTIVE' : 'REJECTED' } : {}), reviewedById: u.id, reviewedAt: new Date(), reviewNote: note?.trim() || null } });
      await tx.designUpload.updateMany({ where: { templateId: id, status: 'SUBMITTED' }, data: { status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', reviewedById: u.id, reviewedAt: new Date(), reviewNote: note?.trim() || null } });
    });
    await this.audit.log({ action: decision === 'APPROVE' ? 'template.approve' : 'template.reject', actorId: u.id, entityType: 'NewspaperTemplate', entityId: id, metadata: { note, versions: t.versions.map((v) => v.id) } });
    if (t.createdById && t.createdById !== u.id) await this.notifications.toUsers([t.createdById], { type: 'template-review', title: `${decision === 'APPROVE' ? 'Design approved' : 'Design not approved'}: ${t.name}`, body: note?.trim() || undefined, link: `/templates/${id}` });
    return this.detail(id);
  }

  async setStatus(id: string, status: 'ACTIVE' | 'ARCHIVED', u: AuthenticatedUser) {
    const t = await this.prisma.newspaperTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    if (status === 'ARCHIVED' && !u.permissions.has('templates.archive')) throw new ForbiddenException({ message: 'You cannot archive designs', code: 'FORBIDDEN' });
    if (status === 'ACTIVE') {
      if (!u.permissions.has('templates.approve')) throw new ForbiddenException({ message: 'Only the Super Admin can make a design available again', code: 'FORBIDDEN' });
      if (t.status !== 'ARCHIVED') throw new ConflictException({ message: 'Only archived designs can be reactivated; others go through approval', code: 'INVALID_STATUS' });
    }
    await this.prisma.newspaperTemplate.update({ where: { id }, data: { status } });
    await this.audit.log({ action: status === 'ARCHIVED' ? 'template.archive' : 'template.reactivate', actorId: u.id, entityType: 'NewspaperTemplate', entityId: id });
    return this.detail(id);
  }

  async assignEditions(id: string, editionIds: string[], u: AuthenticatedUser) {
    const t = await this.prisma.newspaperTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    const eds = await this.prisma.edition.findMany({ where: { id: { in: editionIds } }, select: { id: true } });
    if (eds.length !== new Set(editionIds).size) throw new BadRequestException({ message: 'Unknown edition', code: 'INVALID_EDITION' });
    await this.prisma.$transaction([this.prisma.templateEditionAssignment.deleteMany({ where: { templateId: id } }), this.prisma.templateEditionAssignment.createMany({ data: eds.map((e) => ({ templateId: id, editionId: e.id })) })]);
    await this.audit.log({ action: 'template.assign', actorId: u.id, entityType: 'NewspaperTemplate', entityId: id, metadata: { editions: eds.length } });
    return this.detail(id);
  }

  /** Approval queue for the Super Admin: submitted designs and pending changes. */
  async pending() {
    const rows = await this.prisma.newspaperTemplate.findMany({ where: { OR: [{ status: 'PENDING_APPROVAL' }, { versions: { some: { reviewStatus: 'PENDING' } } }] }, orderBy: { updatedAt: 'desc' }, select: { id: true, name: true, familyKey: true, status: true, submittedAt: true, createdById: true, category: true } });
    const people = await this.users(rows.map((r) => r.createdById));
    return rows.map((r) => ({ ...r, createdBy: r.createdById ? people.get(r.createdById) : null, kind: r.status === 'PENDING_APPROVAL' ? 'new design' : 'changes to an approved design' }));
  }
}
