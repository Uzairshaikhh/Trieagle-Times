import type { Prisma, PrismaClient } from '@prisma/client';
import { sameJson } from '@trieagle/shared';
import { TEMPLATE_SCHEMA_VERSION, validateFamily, variantFingerprint, type FamilySpecInput } from '@trieagle/template-schema';

export interface TemplateSyncResult {
  families: number;
  newVersions: number;
  unchanged: number;
}

/**
 * Loads the shipped template library (code) into the database. Idempotent:
 * a new immutable TemplateVersion is written only when a variant's spec changed, and
 * issues keep pointing at the exact version they were built from.
 */
export async function syncTemplateLibrary(prisma: PrismaClient, library: readonly FamilySpecInput[]): Promise<TemplateSyncResult> {
  const res: TemplateSyncResult = { families: 0, newVersions: 0, unchanged: 0 };
  for (const input of library) {
    const r = validateFamily(input);
    if (!r.ok || !r.spec) throw new Error(`Template ${(input as { familyKey?: string }).familyKey}: ${r.issues.filter((i) => i.level === 'error').map((i) => i.message).join('; ')}`);
    const f = r.spec;
    res.families++;
    const t = await prisma.newspaperTemplate.upsert({
      where: { familyKey: f.familyKey },
      create: { familyKey: f.familyKey, name: f.name, category: f.category, description: f.description, styleTags: f.styleTags, status: 'ACTIVE', isSystem: true },
      update: { name: f.name, category: f.category, description: f.description, styleTags: f.styleTags },
    });
    for (const language of ['en', 'hi'] as const) {
      const variant = f.variants[language];
      const spec = { familyKey: f.familyKey, name: f.name, identity: f.identity, ...variant } as unknown as Prisma.InputJsonValue;
      const current = await prisma.templateVersion.findFirst({ where: { templateId: t.id, language, isCurrent: true } });
      if (current && sameJson(current.spec, spec)) {
        res.unchanged++;
        continue;
      }
      const last = await prisma.templateVersion.findFirst({ where: { templateId: t.id, language }, orderBy: { version: 'desc' } });
      await prisma.$transaction(async (tx) => {
        await tx.templateVersion.updateMany({ where: { templateId: t.id, language }, data: { isCurrent: false } });
        await tx.templateVersion.create({
          data: {
            templateId: t.id,
            language,
            version: (last?.version ?? 0) + 1,
            isCurrent: true,
            schemaVersion: TEMPLATE_SCHEMA_VERSION,
            spec,
            fingerprint: variantFingerprint(variant),
            changeNote: last ? 'Library update' : 'Initial library version',
            pages: { create: variant.pages.map((p, pageIndex) => ({ pageIndex, role: p.role, layout: p as unknown as Prisma.InputJsonValue })) },
          },
        });
      });
      res.newVersions++;
    }
  }
  return res;
}
