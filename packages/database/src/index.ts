import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';

const globalForPrisma = globalThis as unknown as { __trieaglePrisma?: PrismaClient };

/**
 * Process-wide Prisma client. In development, Next.js/Nest hot reload would otherwise
 * create a new connection pool on every reload.
 */
export function getPrisma(): PrismaClient {
  if (!globalForPrisma.__trieaglePrisma) {
    globalForPrisma.__trieaglePrisma = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return globalForPrisma.__trieaglePrisma;
}

export { ARGON2_OPTIONS } from './password.js';
export { publishDueArticles, type PublishDueResult } from './jobs/publish-due.js';
export { purgeExpiredApplications, purgeVisitorHashes, type PurgeResult } from './jobs/purge-applications.js';
export { syncTemplateLibrary, type TemplateSyncResult } from './jobs/sync-templates.js';
export { writeIssuePages, generateScheduledIssues } from './jobs/issues.js';
export * from './jobs/translate.js';
export { placesTick } from './jobs/places.js';
export { sitePageDraft, draftToDoc, SITE_PAGE_DRAFTS } from './seed/site-page-drafts.js';
