import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@trieagle/database';
import type { WorkflowPolicy } from '@trieagle/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { SOCIAL_NETWORKS, type EditorialPolicyDto, type SocialKey, type SocialLinksDto, type UpdateProfileDto } from './dto/settings.dto.js';

const REGISTRATION_FIELDS = ['registrationNumber', 'registrationStatement'] as const;
const DEFAULT_POLICY: WorkflowPolicy = { allowSelfApproval: false };

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  publications() {
    return this.prisma.publication.findMany({ orderBy: [{ language: 'asc' }, { frequency: 'asc' }], include: { profile: true } });
  }

  async updateProfile(publicationId: string, dto: UpdateProfileDto, actor: AuthenticatedUser) {
    const before = await this.prisma.publicationProfile.findUnique({ where: { publicationId } });
    if (!before) throw new NotFoundException();
    // Any change to registration details invalidates a previous verification.
    const regChanged = REGISTRATION_FIELDS.some((f) => dto[f] !== undefined && dto[f] !== before[f]);
    const after = await this.prisma.publicationProfile.update({
      where: { publicationId },
      data: {
        ...dto,
        updatedById: actor.id,
        ...(regChanged ? { registrationVerified: false, registrationVerifiedById: null, registrationVerifiedAt: null } : {}),
      },
    });
    const changed = Object.keys(dto).filter((k) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((after as Record<string, unknown>)[k]));
    await this.audit.log({
      action: 'publication.profile.update',
      actorId: actor.id,
      entityType: 'PublicationProfile',
      entityId: after.id,
      metadata: { changed, registrationVerificationReset: regChanged } as Prisma.InputJsonValue,
    });
    return after;
  }

  async verifyRegistration(publicationId: string, evidence: string, actor: AuthenticatedUser) {
    const p = await this.prisma.publicationProfile.update({
      where: { publicationId },
      data: { registrationVerified: true, registrationVerifiedById: actor.id, registrationVerifiedAt: new Date() },
    });
    await this.audit.log({
      action: 'publication.registration.verified',
      actorId: actor.id,
      entityType: 'PublicationProfile',
      entityId: p.id,
      metadata: { registrationNumber: p.registrationNumber, evidence },
    });
    return p;
  }

  async editorialPolicy(): Promise<WorkflowPolicy> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: 'editorial.policy' } });
    return { ...DEFAULT_POLICY, ...((row?.value as Partial<WorkflowPolicy>) ?? {}) };
  }

  async setEditorialPolicy(dto: EditorialPolicyDto, actor: AuthenticatedUser) {
    const before = await this.editorialPolicy();
    const value = { ...before, ...dto };
    await this.prisma.systemSetting.upsert({
      where: { key: 'editorial.policy' },
      update: { value, updatedById: actor.id },
      create: { key: 'editorial.policy', value, updatedById: actor.id },
    });
    await this.audit.log({ action: 'settings.editorial_policy.update', actorId: actor.id, entityType: 'SystemSetting', entityId: 'editorial.policy', metadata: { before, after: value } as unknown as Prisma.InputJsonValue });
    return value;
  }

  /** Official social media links (footer). Only https links on the matching network are accepted. */
  async socialLinks(): Promise<Partial<Record<SocialKey, string>>> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: 'site.social' } });
    return (row?.value ?? {}) as Partial<Record<SocialKey, string>>;
  }

  async setSocialLinks(dto: SocialLinksDto, actor: AuthenticatedUser) {
    const value: Partial<Record<SocialKey, string>> = {};
    for (const key of Object.keys(SOCIAL_NETWORKS) as SocialKey[]) {
      const raw = dto[key];
      if (!raw) continue;
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        throw new BadRequestException({ message: `${key}: enter the full link, starting with https://`, code: 'INVALID_URL', field: key });
      }
      const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');
      if (url.protocol !== 'https:' || !SOCIAL_NETWORKS[key].some((h) => host === h || host.endsWith(`.${h}`)))
        throw new BadRequestException({ message: `${key}: this must be an https link on ${SOCIAL_NETWORKS[key].join(' or ')}`, code: 'INVALID_URL', field: key });
      value[key] = url.toString();
    }
    await this.prisma.systemSetting.upsert({ where: { key: 'site.social' }, update: { value, updatedById: actor.id }, create: { key: 'site.social', value, updatedById: actor.id } });
    await this.audit.log({ action: 'settings.social.update', actorId: actor.id, entityType: 'SystemSetting', entityId: 'site.social', metadata: value as unknown as Prisma.InputJsonValue });
    return value;
  }
}
