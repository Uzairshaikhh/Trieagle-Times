/**
 * Background worker (BullMQ on Redis).
 *
 *  • `system`     — heartbeat proving Redis connectivity and scheduling end-to-end.
 *  • `publishing` — every minute, publishes articles whose scheduled time has passed.
 *  • `system` / purge-expired-applications — daily, deletes job applications (and
 *    resumes) past their retention date (data minimisation).
 *  • `system` / generate-scheduled-issues — daily 06:00 IST, creates DRAFT issues for the
 *    next seven publishing days of every active publication schedule (idempotent).
 * PDF generation, image processing and notification delivery processors arrive with the
 * phases that build those features; their queue names already live in @trieagle/shared.
 */
import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { QUEUES } from '@trieagle/shared';
import { generateScheduledIssues, getPrisma, publishDueArticles, purgeExpiredApplications, purgeVisitorHashes } from '@trieagle/database';
import { createStorage, storageConfigFromEnv } from '@trieagle/storage';

loadDotenv({ path: resolve(__dirname, '../../../.env') });

const env = z.object({ REDIS_URL: z.string().url(), DATABASE_URL: z.string().url() }).parse(process.env);
const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

const log = (msg: string, extra?: Record<string, unknown>) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), svc: 'worker', msg, ...extra }));

async function main() {
  const prisma = getPrisma();
  const storage = createStorage(storageConfigFromEnv());
  const systemQueue = new Queue(QUEUES.system, { connection });
  await systemQueue.upsertJobScheduler('heartbeat', { every: 60_000 }, { name: 'heartbeat', data: {}, opts: { removeOnComplete: 50, removeOnFail: 100 } });
  // 02:30 IST daily
  await systemQueue.upsertJobScheduler('purge-expired-applications', { pattern: '30 2 * * *', tz: 'Asia/Kolkata' }, { name: 'purge-expired-applications', data: {}, opts: { removeOnComplete: 30, removeOnFail: 100 } });

  // 06:00 IST daily
  await systemQueue.upsertJobScheduler('generate-scheduled-issues', { pattern: '0 6 * * *', tz: 'Asia/Kolkata' }, { name: 'generate-scheduled-issues', data: {}, opts: { removeOnComplete: 30, removeOnFail: 100 } });

  const worker = new Worker(
    QUEUES.system,
    async (job: Job) => {
      if (job.name === 'heartbeat') {
        await connection.set('tt:worker:heartbeat', new Date().toISOString(), 'EX', 180);
        return { ok: true };
      }
      if (job.name === 'purge-expired-applications') {
        const r = await purgeExpiredApplications(prisma, (kind, key) => storage.delete(kind, key));
        if (r.purged) log('expired applications purged', { ...r });
        const visitorHashes = await purgeVisitorHashes(prisma);
        return { ...r, visitorHashes };
      }
      if (job.name === 'generate-scheduled-issues') {
        // Issues created by the scheduler are attributed to the first Super Admin (system actor).
        const actor = await prisma.user.findFirst({ where: { roles: { some: { role: { key: 'SUPER_ADMIN' } } } }, orderBy: { createdAt: 'asc' } });
        if (!actor) return { created: 0 };
        const created = await generateScheduledIssues(prisma, 7, actor.id);
        if (created.length) log('scheduled issues created', { count: created.length });
        return { created: created.length };
      }
      throw new Error(`Unknown system job "${job.name}"`);
    },
    { connection, concurrency: 1 },
  );
  worker.on('failed', (job, err) => log('job failed', { queue: QUEUES.system, job: job?.name, error: err.message }));

  const publishingQueue = new Queue(QUEUES.publishing, { connection });
  await publishingQueue.upsertJobScheduler('publish-due-articles', { every: 60_000 }, { name: 'publish-due-articles', data: {}, opts: { removeOnComplete: 100, removeOnFail: 500 } });
  const publisher = new Worker(
    QUEUES.publishing,
    async (job: Job) => {
      if (job.name !== 'publish-due-articles') throw new Error(`Unknown publishing job "${job.name}"`);
      const { published } = await publishDueArticles(prisma);
      if (published.length) log('scheduled articles published', { count: published.length, ids: published.map((p) => p.id) });
      return { published: published.length };
    },
    { connection, concurrency: 1 },
  );
  publisher.on('failed', (job, err) => log('job failed', { queue: QUEUES.publishing, job: job?.name, error: err.message }));
  log('worker started', { queues: [QUEUES.system, QUEUES.publishing] });

  const shutdown = async (signal: string) => {
    log('shutting down', { signal });
    await Promise.all([worker.close(), publisher.close()]);
    await Promise.all([systemQueue.close(), publishingQueue.close()]);
    await prisma.$disconnect();
    await connection.quit();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  log('fatal', { error: String(err) });
  process.exit(1);
});
