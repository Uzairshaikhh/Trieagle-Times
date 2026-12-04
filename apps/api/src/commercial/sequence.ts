import type { Prisma } from '@trieagle/database';
import { financialYear, formatDocumentNumber, type DocumentKind } from '@trieagle/shared';

/**
 * Next number in a gap-free series (e.g. TT/INV/2026-27/00042). Must be called INSIDE
 * the transaction that creates/issues the document: the row lock taken by the upsert
 * serialises concurrent issuers, and a rollback also rolls back the increment, so the
 * series never skips a number.
 */
export async function nextDocumentNumber(tx: Prisma.TransactionClient, kind: DocumentKind, at: Date = new Date()): Promise<string> {
  const fy = financialYear(at);
  const row = await tx.documentSequence.upsert({
    where: { key: `${kind}:${fy}` },
    create: { key: `${kind}:${fy}`, nextValue: 2 },
    update: { nextValue: { increment: 1 } },
  });
  return formatDocumentNumber(kind, fy, row.nextValue - 1);
}
