import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { ANON_LIMIT_PER_MIN, DEFAULT_TTL_MS, StaffAwareThrottlerGuard } from './common/throttle/staff-aware-throttler.guard.js';
import { ConfigModule } from './config/config.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuditModule } from './audit/audit.module.js';
import { RbacModule } from './rbac/rbac.module.js';
import { AuthModule } from './auth/auth.module.js';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { PermissionsGuard } from './rbac/permissions.guard.js';
import { AllExceptionsFilter } from './common/filters/http-exception.filter.js';
import { HealthController } from './health/health.controller.js';
import { DeletionController } from './common/deletion.controller.js';
import { PublicationController } from './publication/publication.controller.js';
import { OverviewController } from './admin/overview.controller.js';
import { StorageModule } from './storage/storage.module.js';
import { MediaModule } from './media/media.module.js';
import { UsersModule } from './users/users.module.js';
import { TaxonomyModule } from './taxonomy/taxonomy.module.js';
import { ReportersModule } from './reporters/reporters.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { AssistModule } from './assist/assist.module.js';
import { ComplianceModule } from './compliance/compliance.module.js';
import { ArticlesModule } from './articles/articles.module.js';
import { CareersModule } from './careers/careers.module.js';
import { EditionsModule } from './editions/editions.module.js';
import { AdvertisingModule } from './advertising/advertising.module.js';
import { SiteModule } from './site-cms/site-cms.module.js';
import { VideosModule } from './videos/videos.module.js';
import { AssignmentsModule } from './assignments/assignments.module.js';
import { LiveBlogsModule } from './liveblogs/liveblogs.module.js';
import { EngagementModule } from './engagement/engagement.module.js';
import { AdEnquiriesModule } from './advertising/enquiries.module.js';
import { TranslationModule } from './translation/translation.module.js';
import { NewspapersModule } from './newspapers/newspapers.module.js';
import { PrintModule } from './print/print.module.js';
import { PublicCacheInvalidator } from './public-site/public-cache.js';

import { PushModule } from './push/push.module.js';
import { NoticesModule } from './notices/notices.module.js';
@Module({
  imports: [
    ConfigModule,
    // In-memory limiter for a single instance; move to Redis storage before horizontal scaling.
    ThrottlerModule.forRoot([{ name: 'default', ttl: DEFAULT_TTL_MS, limit: ANON_LIMIT_PER_MIN }]),
    PrismaModule,
    AuditModule,
    RbacModule,
    AuthModule,
    StorageModule,
    NotificationsModule,
    SettingsModule,
    AssistModule,
    ComplianceModule,
    MediaModule,
    UsersModule,
    TaxonomyModule,
    ReportersModule,
    ArticlesModule,
    CareersModule,
    EditionsModule,
    AdvertisingModule,
    SiteModule, VideosModule, AssignmentsModule, LiveBlogsModule, EngagementModule, AdEnquiriesModule, TranslationModule,
    NewspapersModule,
    PrintModule,
    PushModule,
    NoticesModule,
  ],
  controllers: [HealthController, PublicationController, OverviewController, DeletionController],
  providers: [
    // Guards run in this order: rate limit → authenticate → authorise.
    { provide: APP_GUARD, useClass: StaffAwareThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: PublicCacheInvalidator },
  ],
})
export class AppModule {}
