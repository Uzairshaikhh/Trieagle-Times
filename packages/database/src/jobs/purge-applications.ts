import type { PrismaClient } from '@prisma/client';
import { ACTIVE_APPLICATION_STATUSES } from '@trieagle/shared';

export interface PurgeResult {
  purged: number;
  filesDeleted: number;
}

/**
 * Data-minimisation job (runs daily in the worker): permanently deletes job applications
 * whose retention date has passed, together with their resumes. Applications still in an
 * active stage (shortlisted, interview, offered) are kept until they leave that stage.
 * The consent record is kept as evidence of lawful processing, but its email is removed.
 * Only counts are written to the audit log — never applicant data.
 */
export async function purgeExpiredApplications(
  prisma: PrismaClient,
  deleteFile: (bucket: 'private', key: string) => Promise<void>,
  now = new Date(),
): Promise<PurgeResult> {
  const due = await prisma.jobApplication.findMany({
    where: { retainUntil: { lt: now }, status: { notIn: [...ACTIVE_APPLICATION_STATUSES] } },
    select: { id: true, resumeMediaId: true, consentRecordId: true, resume: { select: { storageKey: true } } },
    take: 500,
  });
  let filesDeleted = 0;
  for (const a of due) {
    await prisma.$transaction(async (tx) => {
      await tx.jobApplication.delete({ where: { id: a.id } });
      if (a.resumeMediaId) await tx.media.delete({ where: { id: a.resumeMediaId } });
      if (a.consentRecordId) await tx.consentRecord.update({ where: { id: a.consentRecordId }, data: { subjectEmail: null } });
    });
    if (a.resume?.storageKey) {
      await deleteFile('private', a.resume.storageKey);
      filesDeleted++;
    }
  }
  if (due.length) await prisma.auditLog.create({ data: { action: 'careers.applications.purged', metadata: { count: due.length, filesDeleted } } });
  return { purged: due.length, filesDeleted };
}

/** Deletes analytics visitor hashes older than two days (they exist only to de-duplicate a day's visitors). */
export async function purgeVisitorHashes(prisma: PrismaClient, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 2 * 86_400_000);
  const r = await prisma.visitorDay.deleteMany({ where: { date: { lt: new Date(cutoff.toISOString().slice(0, 10)) } } });
  return r.count;
}
