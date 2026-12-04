import { DUPLICATE_THRESHOLD, familySimilarity } from './fingerprint.js';
import { CATEGORY_CODES, CATEGORY_QUOTAS, TEMPLATE_CATEGORIES, type FamilySpec, type TemplateCategory } from './schema.js';
import { validateFamily, type TemplateIssue } from './validate.js';

export interface LibraryReport {
  totalFamilies: number;
  validFamilies: number;
  byCategory: Record<TemplateCategory, { have: number; required: number }>;
  quotaMet: boolean;
  duplicates: { a: string; b: string; similarity: number }[];
  familyIssues: Record<string, TemplateIssue[]>;
  complete: boolean;
}

/**
 * Library-level verification used by CI and before declaring the 100-family
 * requirement complete: every family valid, quotas met, no near-duplicates.
 */
export function auditLibrary(families: unknown[]): LibraryReport {
  const valid: FamilySpec[] = [];
  const familyIssues: Record<string, TemplateIssue[]> = {};
  families.forEach((f, i) => {
    const r = validateFamily(f);
    const key = (f as { familyKey?: string })?.familyKey ?? `#${i}`;
    if (r.issues.length) familyIssues[key] = r.issues;
    if (r.ok && r.spec) {
      if (!r.spec.familyKey.startsWith(`TT-${CATEGORY_CODES[r.spec.category]}-`)) {
        familyIssues[key] = [
          ...(familyIssues[key] ?? []),
          { level: 'error', code: 'KEY_PREFIX', message: `familyKey must start with TT-${CATEGORY_CODES[r.spec.category]}-`, path: 'familyKey' },
        ];
      } else valid.push(r.spec);
    }
  });

  const keys = new Set<string>();
  for (const f of valid) {
    if (keys.has(f.familyKey)) familyIssues[f.familyKey] = [...(familyIssues[f.familyKey] ?? []), { level: 'error', code: 'DUPLICATE_KEY', message: 'Duplicate familyKey', path: 'familyKey' }];
    keys.add(f.familyKey);
  }

  const byCategory = Object.fromEntries(
    TEMPLATE_CATEGORIES.map((c) => [c, { have: valid.filter((f) => f.category === c).length, required: CATEGORY_QUOTAS[c] }]),
  ) as LibraryReport['byCategory'];

  const duplicates: LibraryReport['duplicates'] = [];
  for (let i = 0; i < valid.length; i++)
    for (let j = i + 1; j < valid.length; j++) {
      const s = familySimilarity(valid[i]!, valid[j]!);
      if (s >= DUPLICATE_THRESHOLD) duplicates.push({ a: valid[i]!.familyKey, b: valid[j]!.familyKey, similarity: Number(s.toFixed(3)) });
    }

  const quotaMet = TEMPLATE_CATEGORIES.every((c) => byCategory[c].have >= byCategory[c].required);
  return {
    totalFamilies: families.length,
    validFamilies: valid.length,
    byCategory,
    quotaMet,
    duplicates,
    familyIssues,
    complete: quotaMet && duplicates.length === 0 && valid.length >= 100 && valid.length === families.length,
  };
}
