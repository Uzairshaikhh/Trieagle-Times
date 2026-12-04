import type { PrismaClient } from '@prisma/client';

export interface PublishDueResult {
  published: { id: string; headline: string }[];
}

/**
 * Publishes SCHEDULED articles whose time has come. Runs every minute in the worker.
 * Each article is claimed with a conditional update, so concurrent workers (or an editor
 * pressing "Publish now" at the same moment) can never publish twice.
 * The workflow event is attributed to the editor who scheduled the article.
 */
export async function publishDueArticles(prisma: PrismaClient, now = new Date()): Promise<PublishDueResult> {
  const due = await prisma.article.findMany({
    where: { status: 'SCHEDULED', scheduledFor: { lte: now } },
    select: { id: true, headline: true, authorId: true, scheduledById: true, firstPublishedAt: true, scheduledFor: true },
    orderBy: { scheduledFor: 'asc' },
    take: 200,
  });
  const published: PublishDueResult['published'] = [];
  for (const a of due) {
    const done = await prisma.$transaction(async (tx) => {
      const claimed = await tx.article.updateMany({
        where: { id: a.id, status: 'SCHEDULED' },
        data: { status: 'PUBLISHED', publishedAt: a.scheduledFor ?? now, firstPublishedAt: a.firstPublishedAt ?? a.scheduledFor ?? now },
      });
      if (claimed.count !== 1) return false;
      const actorId = a.scheduledById ?? a.authorId;
      await tx.articleWorkflowEvent.create({
        data: { articleId: a.id, fromStatus: 'SCHEDULED', toStatus: 'PUBLISHED', actorId, comment: 'Published automatically at the scheduled time' },
      });
      await tx.auditLog.create({ data: { action: 'article.published.scheduled', actorId, entityType: 'Article', entityId: a.id } });
      await tx.notification.create({
        data: { userId: a.authorId, type: 'article.published', title: 'Your story was published', body: a.headline, link: `/articles/${a.id}` },
      });
      return true;
    });
    if (done) published.push({ id: a.id, headline: a.headline });
  }
  return { published };
}
