import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, Logger, Module, NotFoundException, Param, ParseUUIDPipe, Post, ServiceUnavailableException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsIn, IsString, IsUrl, MaxLength, ValidateNested } from 'class-validator';
import webpush from 'web-push';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

class PushKeysDto {
  @IsString() @MaxLength(200) p256dh!: string;
  @IsString() @MaxLength(100) auth!: string;
}
class SubscribeDto {
  @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(1000) endpoint!: string;
  @ValidateNested() @Type(() => PushKeysDto) keys!: PushKeysDto;
  @IsIn(['en', 'hi']) language!: 'en' | 'hi';
}
class UnsubscribeDto {
  @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(1000) endpoint!: string;
}

const SITE = (process.env.SITE_DOMAIN ? `https://${process.env.SITE_DOMAIN}` : process.env.PUBLIC_SITE_URL) ?? 'http://localhost:3000';

/**
 * Breaking-news browser alerts (Web Push with the publisher's own VAPID keys — free, no outside
 * account). Readers opt in on the website; an editor sends an alert for a published story.
 * Nothing is sent automatically.
 */
@Injectable()
export class PushService {
  private readonly log = new Logger('push');
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private configured() {
    const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) return null;
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:trieagletimes@gmail.com', pub, priv);
    return pub;
  }

  publicKey() {
    const k = this.configured();
    if (!k) throw new NotFoundException({ message: 'Alerts are not set up', code: 'PUSH_OFF' });
    return { publicKey: k };
  }

  async subscribe(dto: SubscribeDto) {
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      create: { endpoint: dto.endpoint, p256dh: dto.keys.p256dh, auth: dto.keys.auth, language: dto.language },
      update: { p256dh: dto.keys.p256dh, auth: dto.keys.auth, language: dto.language },
    });
    return { ok: true };
  }

  async unsubscribe(dto: UnsubscribeDto) {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint: dto.endpoint } });
    return { ok: true };
  }

  async stats() {
    const [en, hi, recent] = await Promise.all([
      this.prisma.pushSubscription.count({ where: { language: 'en' } }),
      this.prisma.pushSubscription.count({ where: { language: 'hi' } }),
      this.prisma.pushAlert.findMany({ orderBy: { createdAt: 'desc' }, take: 10 }),
    ]);
    return { configured: Boolean(this.configured()), readers: { en, hi }, recent };
  }

  async alertsFor(articleId: string) {
    return this.prisma.pushAlert.findMany({ where: { articleId }, orderBy: { createdAt: 'desc' } });
  }

  /** Sends one alert for a published story to every reader of its language. */
  async send(articleId: string, user: AuthenticatedUser) {
    if (!this.configured()) throw new ServiceUnavailableException({ message: 'Alerts are not set up on the server yet', code: 'PUSH_OFF' });
    const a = await this.prisma.article.findUnique({ where: { id: articleId }, select: { id: true, headline: true, slug: true, language: true, status: true, category: { select: { slug: true } } } });
    if (!a) throw new NotFoundException();
    if (a.status !== 'PUBLISHED') throw new BadRequestException({ message: 'Only a published story can be sent as an alert', code: 'NOT_PUBLISHED' });
    const recent = await this.prisma.pushAlert.findFirst({ where: { articleId, createdAt: { gt: new Date(Date.now() - 6 * 3600_000) } } });
    if (recent) throw new ForbiddenException({ message: 'An alert for this story was already sent in the last 6 hours', code: 'ALREADY_SENT' });
    const url = `/${a.language}/${a.category.slug}/${encodeURIComponent(a.slug)}`;
    const payload = JSON.stringify({
      title: a.language === 'hi' ? 'Trieagle Times · ब्रेकिंग न्यूज़' : 'Trieagle Times · Breaking news',
      body: a.headline.slice(0, 180),
      url,
      tag: `tt-${a.id}`,
    });
    const subs = await this.prisma.pushSubscription.findMany({ where: { language: a.language } });
    let delivered = 0;
    const gone: string[] = [];
    for (let i = 0; i < subs.length; i += 25) {
      await Promise.all(
        subs.slice(i, i + 25).map((s) =>
          webpush
            .sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600, timeout: 10_000, urgency: 'high' })
            .then(() => delivered++)
            .catch((e: { statusCode?: number }) => {
              if (e.statusCode === 404 || e.statusCode === 410) gone.push(s.id); // reader removed the permission
            }),
        ),
      );
    }
    if (gone.length) await this.prisma.pushSubscription.deleteMany({ where: { id: { in: gone } } });
    if (delivered) await this.prisma.pushSubscription.updateMany({ where: { language: a.language, id: { notIn: gone } }, data: { lastSentAt: new Date() } });
    const alert = await this.prisma.pushAlert.create({ data: { articleId: a.id, language: a.language, title: a.headline.slice(0, 300), url, sentById: user.id, recipients: subs.length, delivered } });
    await this.audit.log({ action: 'push.send', actorId: user.id, entityType: 'Article', entityId: a.id, metadata: { recipients: subs.length, delivered, removed: gone.length } });
    this.log.log(`alert ${a.id}: ${delivered}/${subs.length} delivered, ${gone.length} removed`);
    return { recipients: subs.length, delivered, removed: gone.length, alertId: alert.id, site: SITE };
  }
}

@ApiTags('push')
@Controller()
export class PushController {
  constructor(private readonly svc: PushService) {}

  @Public() @SkipThrottle() @Get('public/push/key')
  key() {
    return this.svc.publicKey();
  }
  @Public() @Throttle({ default: { limit: 20, ttl: 3_600_000 } }) @Post('public/push/subscribe') @HttpCode(200)
  subscribe(@Body() dto: SubscribeDto) {
    return this.svc.subscribe(dto);
  }
  @Public() @Throttle({ default: { limit: 20, ttl: 3_600_000 } }) @Post('public/push/unsubscribe') @HttpCode(200)
  unsubscribe(@Body() dto: UnsubscribeDto) {
    return this.svc.unsubscribe(dto);
  }
  @ApiBearerAuth() @Get('push/stats') @RequirePermissions('articles.publish')
  stats() {
    return this.svc.stats();
  }
  @ApiBearerAuth() @Get('articles/:id/alerts') @RequirePermissions('articles.publish')
  alerts(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.alertsFor(id);
  }
  @ApiBearerAuth() @Post('articles/:id/alert') @HttpCode(200) @RequirePermissions('articles.publish')
  send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.send(id, u);
  }
}

@Module({ controllers: [PushController], providers: [PushService] })
export class PushModule {}
