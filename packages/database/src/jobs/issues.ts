import type { Prisma, PrismaClient } from '@prisma/client';
import { materializePage, variantSpecSchema, type VariantSpec } from '@trieagle/template-schema';

/** Writes materialized template pages (blocks, styles, thread links) for an issue. */
export async function writeIssuePages(tx: Prisma.TransactionClient, newspaperId: string, variant: VariantSpec, pageTemplateIds: (string | null)[] = [], firstPageNumber = 1) {
  const pages = variant.pages.map((p) => materializePage(variant, p));
  for (const [i, p] of pages.entries()) {
    const page = await tx.newspaperPage.create({ data: { newspaperId, pageNumber: firstPageNumber + i, role: p.role, language: p.language, pageTemplateId: pageTemplateIds[i] ?? null, widthMm: p.widthMm, heightMm: p.heightMm, bleedMm: p.bleedMm, grid: p.grid as unknown as Prisma.InputJsonValue, background: p.background } });
    await tx.pageBlock.createMany({ data: p.blocks.map((b) => ({ id: b.id, pageId: page.id, type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, protectedReason: b.protectedReason, style: b.style as unknown as Prisma.InputJsonValue, content: b.content as unknown as Prisma.InputJsonValue })) });
    for (const b of p.blocks.filter((x) => x.nextBlockId)) await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: b.nextBlockId } });
  }
  return pages.length;
}

const istToday = () => new Date(new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10) + 'T00:00:00Z');

/**
 * Creates DRAFT issues for every active publication schedule on its publishing days in
 * the next `days` days. Idempotent (skips dates that already have an issue). The deadline
 * is the schedule's local time on the evening before publication (IST).
 */
export async function generateScheduledIssues(prisma: PrismaClient, days: number, actorId: string): Promise<string[]> {
  const schedules = await prisma.publicationSchedule.findMany({ where: { isActive: true, editionId: { not: null }, templateId: { not: null } }, include: { publication: true } });
  const created: string[] = [];
  const today = istToday();
  for (const s of schedules) {
    for (let d = 1; d <= days; d++) {
      const date = new Date(today.getTime() + d * 86_400_000);
      const iso = ((date.getUTCDay() + 6) % 7) + 1;
      // Twice a month: the 1st (covers 1–15) and the 16th (covers 16–end of month).
      const runs = s.halfMonthly ? date.getUTCDate() === 1 || date.getUTCDate() === 16 : s.daysOfWeek.includes(iso);
      if (!runs || date < s.effectiveFrom || (s.effectiveTo && date > s.effectiveTo)) continue;
      if (await prisma.newspaper.findFirst({ where: { editionId: s.editionId!, language: s.publication.language, issueDate: { lte: date }, OR: [{ issueDate: date }, { periodEnd: { gte: date } }] } })) continue;
      const periodEnd = s.halfMonthly ? new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + (date.getUTCDate() === 1 ? 0 : 1), date.getUTCDate() === 1 ? 15 : 0)) : null;
      const tv = await prisma.templateVersion.findFirst({ where: { templateId: s.templateId!, language: s.publication.language, isCurrent: true }, include: { pages: { orderBy: { pageIndex: 'asc' } } } });
      if (!tv) continue;
      const variant = variantSpecSchema.parse(tv.spec);
      const [hh, mm] = s.deadlineTime.split(':').map(Number);
      const deadlineAt = new Date(date.getTime() - 86_400_000 + ((hh ?? 22) * 60 + (mm ?? 0) - 330) * 60_000);
      const id = await prisma.$transaction(async (tx) => {
        const issueNumber = ((await tx.newspaper.aggregate({ where: { editionId: s.editionId! }, _max: { issueNumber: true } }))._max.issueNumber ?? 0) + 1;
        const n = await tx.newspaper.create({ data: { publicationId: s.publicationId, editionId: s.editionId!, language: s.publication.language, frequency: s.publication.frequency, issueDate: date, periodEnd, issueNumber, pageCount: variant.pages.length, templateVersionId: tv.id, deadlineAt, createdById: actorId } });
        await writeIssuePages(tx, n.id, variant, tv.pages.map((p) => p.id));
        await tx.auditLog.create({ data: { action: 'issue.create.scheduled', actorId, entityType: 'Newspaper', entityId: n.id, metadata: { date: date.toISOString().slice(0, 10) } } });
        return n.id;
      });
      created.push(id);
    }
  }
  return created;
}
