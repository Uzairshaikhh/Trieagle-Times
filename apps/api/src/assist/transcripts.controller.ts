import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { publicCache } from '../public-site/public-cache.js';
import { AssistService } from './assist.service.js';

class RequestDto {
  @IsIn(['en', 'hi']) language!: 'en' | 'hi';
}
class EditDto {
  @IsString() @MinLength(1) @MaxLength(400_000) text!: string;
}
type Kind = 'VIDEO' | 'PODCAST';

/**
 * Transcripts of uploaded videos and podcast episodes. Requesting one queues it for the media
 * worker (local Whisper server; off by default). Editors correct the draft; an approver publishes it.
 */
@ApiTags('assist')
@ApiBearerAuth()
@Controller()
export class TranscriptsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly assist: AssistService,
  ) {}

  private async exists(kind: Kind, id: string) {
    if (kind === 'VIDEO') {
      const v = await this.prisma.video.findUnique({ where: { id }, select: { mediaId: true } });
      if (!v) throw new NotFoundException();
      if (!v.mediaId) throw new BadRequestException({ message: 'Only uploaded videos can be transcribed (YouTube/Vimeo links have no file here)', code: 'NO_FILE' });
    } else if (!(await this.prisma.podcastEpisode.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException();
  }
  private get(kind: Kind, id: string) {
    return this.prisma.transcript.findUnique({ where: { subjectType_subjectId: { subjectType: kind, subjectId: id } } });
  }
  private async request(kind: Kind, id: string, language: 'en' | 'hi', u: AuthenticatedUser) {
    await this.exists(kind, id);
    const p = await this.assist.policy();
    if (!p.transcription.enabled) throw new ConflictException({ message: 'Transcription is switched off. A Super Admin can turn it on under Settings → AI assistance once a local Whisper server is running.', code: 'TRANSCRIPTION_DISABLED' });
    const data = { language, status: 'QUEUED' as const, text: null, segments: undefined, error: null, attempts: 0, edited: false, approvedById: null, approvedAt: null, requestedById: u.id };
    const t = await this.prisma.transcript.upsert({ where: { subjectType_subjectId: { subjectType: kind, subjectId: id } }, create: { subjectType: kind, subjectId: id, ...data }, update: data });
    publicCache.bump();
    await this.audit.log({ action: 'transcript.request', actorId: u.id, entityType: kind === 'VIDEO' ? 'Video' : 'PodcastEpisode', entityId: id, metadata: { language } });
    return t;
  }
  private async edit(kind: Kind, id: string, text: string, u: AuthenticatedUser) {
    const t = await this.get(kind, id);
    if (!t || !['READY', 'APPROVED'].includes(t.status)) throw new ConflictException({ message: 'There is no finished transcript to edit yet', code: 'NOT_READY' });
    // Any change needs approving again before readers see it.
    const r = await this.prisma.transcript.update({ where: { id: t.id }, data: { text: text.trim(), edited: true, status: 'READY', approvedById: null, approvedAt: null } });
    publicCache.bump();
    await this.audit.log({ action: 'transcript.edit', actorId: u.id, entityType: 'Transcript', entityId: t.id });
    return r;
  }
  private async approve(kind: Kind, id: string, u: AuthenticatedUser) {
    const t = await this.get(kind, id);
    if (!t || t.status !== 'READY' || !t.text) throw new ConflictException({ message: 'Only a finished transcript can be approved', code: 'NOT_READY' });
    const r = await this.prisma.transcript.update({ where: { id: t.id }, data: { status: 'APPROVED', approvedById: u.id, approvedAt: new Date() } });
    publicCache.bump();
    await this.audit.log({ action: 'transcript.approve', actorId: u.id, entityType: 'Transcript', entityId: t.id });
    return r;
  }

  @Get('videos/:id/transcript') @RequirePermissions('videos.read')
  async videoGet(@Param('id', ParseUUIDPipe) id: string) {
    return (await this.get('VIDEO', id)) ?? { status: 'NONE' };
  }
  @Post('videos/:id/transcript') @HttpCode(200) @RequirePermissions('videos.update')
  videoRequest(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequestDto, @CurrentUser() u: AuthenticatedUser) {
    return this.request('VIDEO', id, dto.language, u);
  }
  @Patch('videos/:id/transcript') @RequirePermissions('videos.update')
  videoEdit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditDto, @CurrentUser() u: AuthenticatedUser) {
    return this.edit('VIDEO', id, dto.text, u);
  }
  @Post('videos/:id/transcript/approve') @HttpCode(200) @RequirePermissions('videos.publish')
  videoApprove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.approve('VIDEO', id, u);
  }

  @Get('podcasts/:id/transcript') @RequirePermissions('podcasts.read')
  async podcastGet(@Param('id', ParseUUIDPipe) id: string) {
    return (await this.get('PODCAST', id)) ?? { status: 'NONE' };
  }
  @Post('podcasts/:id/transcript') @HttpCode(200) @RequirePermissions('podcasts.update')
  podcastRequest(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequestDto, @CurrentUser() u: AuthenticatedUser) {
    return this.request('PODCAST', id, dto.language, u);
  }
  @Patch('podcasts/:id/transcript') @RequirePermissions('podcasts.update')
  podcastEdit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditDto, @CurrentUser() u: AuthenticatedUser) {
    return this.edit('PODCAST', id, dto.text, u);
  }
  @Post('podcasts/:id/transcript/approve') @HttpCode(200) @RequirePermissions('podcasts.publish')
  podcastApprove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.approve('PODCAST', id, u);
  }
}
