/**
 * Idempotent seed. Safe to run repeatedly: uses upserts keyed on natural keys.
 *
 * Seeds ONLY configuration the platform needs to operate — permissions, system roles,
 * the bootstrap Super Admin, the four Trieagle Times publications with their
 * publisher-provided masthead data, editorial categories and the compliance rule
 * framework. It does not create sample articles, advertisers or other fake content.
 */
import { config } from 'dotenv';
import { resolve } from 'node:path';
config({ path: resolve(__dirname, '../../../.env') });
import { hash } from '@node-rs/argon2';
import { PrismaClient, type Prisma } from '@prisma/client';
import {
  ALL_PERMISSIONS,
  PERMISSION_CATALOGUE,
  SENSITIVE_PERMISSIONS,
  SYSTEM_ROLES,
  type PermissionModule,
  SITE_LANGUAGE_CATALOGUE,
} from '@trieagle/shared';
import { COMPLIANCE_RULE_SEEDS } from './seed/compliance-rules.js';
import { CATEGORY_SEEDS } from './seed/categories.js';
import { ARGON2_OPTIONS } from './password.js';
import { OFFICIAL_DESIGNS, TEMPLATE_LIBRARY } from '@trieagle/template-schema';
import { syncTemplateLibrary } from './jobs/sync-templates.js';
import { sitePageDraft } from './seed/site-page-drafts.js';
import { SITE_PAGE_KEYS } from '@trieagle/shared';

const prisma = new PrismaClient();

async function seedPermissionsAndRoles() {
  for (const key of ALL_PERMISSIONS) {
    const [module, action] = key.split('.') as [PermissionModule, string];
    const label = `${PERMISSION_CATALOGUE[module].label}: ${action.replace(/_/g, ' ')}`;
    await prisma.permission.upsert({
      where: { key },
      update: { module, action, label, isSensitive: SENSITIVE_PERMISSIONS.includes(key) },
      create: { key, module, action, label, isSensitive: SENSITIVE_PERMISSIONS.includes(key) },
    });
  }
  // Remove permissions no longer in the catalogue (cascades role links).
  await prisma.permission.deleteMany({ where: { key: { notIn: ALL_PERMISSIONS } } });

  const permissionIds = new Map((await prisma.permission.findMany()).map((p) => [p.key, p.id]));

  for (const def of SYSTEM_ROLES) {
    const role = await prisma.role.upsert({
      where: { key: def.key },
      update: { name: def.name, description: def.description, requiresMfa: def.requiresMfa, isSystem: true },
      create: { key: def.key, name: def.name, description: def.description, requiresMfa: def.requiresMfa, isSystem: true },
    });
    // System role permissions are defined in code and re-synchronised on every seed.
    await prisma.$transaction([
      prisma.rolePermission.deleteMany({ where: { roleId: role.id } }),
      prisma.rolePermission.createMany({
        data: def.permissions.map((k) => ({ roleId: role.id, permissionId: permissionIds.get(k)! })),
      }),
    ]);
  }
  console.log(`✓ ${ALL_PERMISSIONS.length} permissions, ${SYSTEM_ROLES.length} system roles`);
}

async function seedSuperAdmin() {
  const superRole = await prisma.role.findUniqueOrThrow({ where: { key: 'SUPER_ADMIN' } });
  const existing = await prisma.userRole.count({ where: { roleId: superRole.id } });
  if (existing > 0) {
    console.log('• Super Admin already exists — skipped');
    return;
  }
  const email = process.env.SEED_SUPERADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_SUPERADMIN_PASSWORD;
  if (!email || !password) throw new Error('SEED_SUPERADMIN_EMAIL and SEED_SUPERADMIN_PASSWORD are required for the first seed.');
  if (password.length < 14) throw new Error('SEED_SUPERADMIN_PASSWORD must be at least 14 characters.');

  const user = await prisma.user.create({
    data: {
      email,
      displayName: process.env.SEED_SUPERADMIN_NAME ?? 'Super Admin',
      passwordHash: await hash(password, ARGON2_OPTIONS),
      status: 'ACTIVE',
      roles: { create: { roleId: superRole.id } },
    },
  });
  await prisma.auditLog.create({ data: { action: 'seed.superadmin.created', entityType: 'User', entityId: user.id } });
  console.log(`✓ Super Admin created: ${email} (two-factor enrolment is enforced at first login)`);
}

const PUBLICATIONS = [
  { slug: 'trieagle-times-en-daily', name: 'Trieagle Times (English, Daily)', language: 'en', frequency: 'DAILY' },
  { slug: 'trieagle-times-hi-daily', name: 'Trieagle Times (Hindi, Daily)', language: 'hi', frequency: 'DAILY' },
  { slug: 'trieagle-times-en-weekly', name: 'Trieagle Times (English, Weekly)', language: 'en', frequency: 'WEEKLY' },
  { slug: 'trieagle-times-hi-weekly', name: 'Trieagle Times (Hindi, Weekly)', language: 'hi', frequency: 'WEEKLY' },
] as const;

/**
 * Masthead text as supplied in the publisher's masthead artwork.
 * Registration details are PUBLISHER-PROVIDED and are seeded with registrationVerified = false.
 * Hindi strings are draft translations that require publisher sign-off.
 */
const PROFILE_BY_LANGUAGE: Record<'en' | 'hi', Omit<Prisma.PublicationProfileUncheckedCreateInput, 'publicationId'>> = {
  en: {
    mastheadTitle: 'TRIEAGLE TIMES',
    tagline: 'NEWS | INVESTIGATION | ANALYSIS',
    sectionLabels: ['National', 'Business', 'Legal', 'Investigation', 'Technology', 'Lifestyle'],
    registrationNumber: 'MHBIL/26/A8510',
    registrationStatement:
      'A Registered Newspaper with the Registrar of Newspapers for India (RNI), Ministry of Information & Broadcasting, Government of India.',
    registrationVerified: false,
    typography: { headline: 'Source Serif 4', body: 'Source Serif 4', ui: 'Inter' },
  },
  hi: {
    mastheadTitle: 'TRIEAGLE TIMES',
    tagline: 'समाचार | अन्वेषण | विश्लेषण',
    sectionLabels: ['राष्ट्रीय', 'व्यापार', 'कानून', 'अन्वेषण', 'प्रौद्योगिकी', 'जीवनशैली'],
    registrationNumber: 'MHBIL/26/A8510',
    registrationStatement:
      'A Registered Newspaper with the Registrar of Newspapers for India (RNI), Ministry of Information & Broadcasting, Government of India.',
    registrationVerified: false,
    typography: { headline: 'Noto Serif Devanagari', body: 'Noto Serif Devanagari', ui: 'Mukta' },
  },
};

async function seedPublications() {
  for (const pub of PUBLICATIONS) {
    const p = await prisma.publication.upsert({ where: { slug: pub.slug }, update: { name: pub.name }, create: pub });
    // Never overwrite a profile an administrator has already edited.
    await prisma.publicationProfile.upsert({
      where: { publicationId: p.id },
      update: {},
      create: { publicationId: p.id, ...PROFILE_BY_LANGUAGE[pub.language] },
    });
  }
  console.log(`✓ ${PUBLICATIONS.length} publications with masthead profiles (registration marked UNVERIFIED)`);
}

async function seedCategories() {
  for (const [i, c] of CATEGORY_SEEDS.entries()) {
    const cat = await prisma.category.upsert({ where: { slug: c.slug }, update: {}, create: { slug: c.slug, sortOrder: i } });
    for (const language of ['en', 'hi'] as const) {
      await prisma.categoryTranslation.upsert({
        where: { categoryId_language: { categoryId: cat.id, language } },
        update: {},
        create: { categoryId: cat.id, language, name: c.name[language] },
      });
    }
  }
  console.log(`✓ ${CATEGORY_SEEDS.length} editorial categories (English + Hindi)`);
}

async function seedComplianceRules() {
  for (const r of COMPLIANCE_RULE_SEEDS) {
    const existing = await prisma.complianceRule.findUnique({ where: { ruleKey: r.ruleKey } });
    if (existing) continue; // rules are edited in the admin after first seed; never clobber.
    const rule = await prisma.complianceRule.create({ data: { ...r, reviewStatus: 'PENDING_LEGAL_REVIEW', version: 1 } });
    await prisma.complianceRuleVersion.create({
      data: { ruleId: rule.id, version: 1, snapshot: r as unknown as Prisma.InputJsonValue, changeNote: 'Initial framework seed' },
    });
  }
  console.log(`✓ ${COMPLIANCE_RULE_SEEDS.length} compliance rules (all PENDING_LEGAL_REVIEW)`);
}

/**
 * Default homepage section order (editors reorder, retitle or hide them in the admin).
 * Created only when a language has no sections yet, so editors' changes are never overwritten.
 */
const DEFAULT_SECTIONS: Array<{ type: string; category?: string; layout?: string }> = [
  { type: 'BIG_NEWS', layout: 'grid' },
  { type: 'LATEST', layout: 'text' },
  { type: 'SHORT_VIDEOS', layout: 'strip' },
  { type: 'CATEGORY', category: 'national' },
  { type: 'CATEGORY', category: 'state' },
  { type: 'CATEGORY', category: 'maharashtra' },
  { type: 'CATEGORY', category: 'politics' },
  { type: 'VIDEOS', layout: 'grid' },
  { type: 'CATEGORY', category: 'business' },
  { type: 'CATEGORY', category: 'investigation' },
  { type: 'CATEGORY', category: 'legal' },
  { type: 'REGIONAL' },
  { type: 'CATEGORY', category: 'world' },
  { type: 'PHOTOS', layout: 'grid' },
  { type: 'CATEGORY', category: 'technology' },
  { type: 'CATEGORY', category: 'sports' },
  { type: 'CATEGORY', category: 'entertainment' },
  { type: 'CATEGORY', category: 'lifestyle' },
  { type: 'CATEGORY', category: 'education' },
  { type: 'OPINION', category: 'opinion' },
];

async function seedHomepageSections() {
  for (const language of ['en', 'hi'] as const) {
    if (await prisma.homepageSection.count({ where: { language } })) continue;
    const cats = new Map((await prisma.category.findMany()).map((c) => [c.slug, c.id]));
    await prisma.homepageSection.createMany({
      data: DEFAULT_SECTIONS.map((sct, i) => ({
        language,
        type: sct.type as never,
        categoryId: sct.category ? (cats.get(sct.category) ?? null) : null,
        layout: sct.layout ?? 'lead-list',
        sortOrder: i * 10,
      })),
    });
  }
  // Sections added after first launch are offered once (an editor who removes them keeps them removed).
  for (const add of [{ key: 'homepage.added.opinion', items: [{ type: 'OPINION', category: 'opinion', layout: 'lead-list' }] }]) {
    if (await prisma.systemSetting.findUnique({ where: { key: add.key } })) continue;
    const cats = new Map((await prisma.category.findMany()).map((c) => [c.slug, c.id]));
    for (const language of ['en', 'hi'] as const) {
      const last = await prisma.homepageSection.aggregate({ where: { language }, _max: { sortOrder: true } });
      let order = (last._max.sortOrder ?? 0) + 10;
      for (const it of add.items) {
        if (await prisma.homepageSection.count({ where: { language, type: it.type as never } })) continue;
        await prisma.homepageSection.create({ data: { language, type: it.type as never, categoryId: it.category ? (cats.get(it.category) ?? null) : null, layout: it.layout, sortOrder: order } });
        order += 10;
      }
    }
    await prisma.systemSetting.create({ data: { key: add.key, value: { at: new Date().toISOString() } } });
  }
  console.log('✓ default homepage sections (EN + HI)');
}

/** Website language catalogue. English and Hindi are the native languages; every other language starts OFF. */
async function seedSiteLanguages() {
  for (const [i, l] of SITE_LANGUAGE_CATALOGUE.entries()) {
    await prisma.siteLanguage.upsert({
      where: { code: l.code },
      update: {},
      create: { code: l.code, name: l.name, nativeName: l.nativeName, script: l.script, direction: l.dir, indicCode: l.indicCode, group: l.group, websiteEnabled: l.code === 'en' || l.code === 'hi', sortOrder: i },
    });
  }
  console.log(`✓ ${SITE_LANGUAGE_CATALOGUE.length} website languages in the catalogue (only English and Hindi switched on)`);
}

/**
 * Website pages: creates the TRIEAGLE TIMES starting drafts for pages that do not exist yet.
 * Always as DRAFT (never published); existing pages, published or not, are never touched.
 */
async function seedSitePageDrafts() {
  let created = 0;
  for (const language of ['en', 'hi'] as const) {
    for (const key of SITE_PAGE_KEYS) {
      const exists = await prisma.staticPage.findUnique({ where: { language_key: { language, key } }, select: { id: true } });
      if (exists) continue;
      const d = sitePageDraft(language, key);
      await prisma.staticPage.create({ data: { language, key, title: d.title, body: d.body as Prisma.InputJsonValue, status: 'DRAFT', source: 'PLATFORM_DRAFT' } });
      created++;
    }
  }
  console.log(`✓ website pages: ${created} starting draft${created === 1 ? '' : 's'} created (unpublished; review and publish in Pages & policies)`);
}

async function main() {
  await seedPermissionsAndRoles();
  await seedSuperAdmin();
  await seedPublications();
  await seedCategories();
  await seedComplianceRules();
  await seedHomepageSections();
  await seedSiteLanguages();
  await seedSitePageDrafts();
  const t = await syncTemplateLibrary(prisma, [...OFFICIAL_DESIGNS, ...TEMPLATE_LIBRARY]);
  console.log(`✓ template library: ${t.families} famil${t.families === 1 ? 'y' : 'ies'} (${t.newVersions} new versions, ${t.unchanged} unchanged)`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
