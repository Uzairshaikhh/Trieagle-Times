export * from './schema.js';
export * from './geometry.js';
export * from './validate.js';
export * from './fingerprint.js';
export * from './library.js';
export * from './materialize.js';
export { TT_CLE_001_LEDGER } from './families/tt-cle-001-ledger.js';
export { TT_REF_001_OFFICIAL } from './families/tt-ref-001-official.js';

import { TT_CLE_001_LEDGER } from './families/tt-cle-001-ledger.js';
import { TT_REF_001_OFFICIAL } from './families/tt-ref-001-official.js';
import { buildFamily, buildFamilyOnce } from './families/build.js';
import { DUPLICATE_THRESHOLD, familySimilarity } from './fingerprint.js';
import { validateFamily } from './validate.js';
import { familyToColumns } from './families/to-columns.js';
import { HOUSE_COLUMNS } from './families/scale.js';
import { LIBRARY_DEFS } from './families/library-defs.js';
import type { FamilySpec, FamilySpecInput } from './schema.js';
export { buildFamily, familyRecipes, type FamilyDef } from './families/build.js';
export { LIBRARY_DEFS } from './families/library-defs.js';

/**
 * The shipped template library: the hand-built reference family plus 99 families built
 * from the layout grammar (families/grammar.ts, archetypes.ts, themes.ts). `auditLibrary`
 * (run in CI) checks validity, category quotas and pairwise structural distinctness.
 */
export const TEMPLATE_LIBRARY: readonly FamilySpecInput[] = buildLibrary();

/**
 * Builds the families in order. In the house column count two families can come out almost the
 * same; a family too close to one built before it takes its next arrangement (deterministic).
 */
function buildLibrary(): FamilySpecInput[] {
  const ledger = familyToColumns(TT_CLE_001_LEDGER, HOUSE_COLUMNS);
  const out: FamilySpecInput[] = [ledger];
  const specs: FamilySpec[] = [validateFamily(ledger).spec!];
  for (const def of LIBRARY_DEFS) {
    let chosen: FamilySpecInput | null = null;
    for (let attempt = 0; attempt < 60 && !chosen; attempt++) {
      let f: FamilySpecInput;
      try {
        f = buildFamilyOnce(def, attempt);
      } catch {
        continue;
      }
      const v = validateFamily(f);
      if (!v.ok || !v.spec) continue;
      if (specs.some((o) => familySimilarity(o, v.spec!) >= DUPLICATE_THRESHOLD)) continue;
      chosen = f;
      specs.push(v.spec);
    }
    out.push(chosen ?? buildFamily(def));
  }
  return out;
}

/** The publisher's official design(s), shipped alongside the 100-family library (outside its quotas). */
export const OFFICIAL_DESIGNS: readonly FamilySpecInput[] = [familyToColumns(TT_REF_001_OFFICIAL, HOUSE_COLUMNS)];
export * from './from-pages.js';
export { DRAWN_FOR, HOUSE_BODY, HOUSE_COLUMNS, HOUSE_TRIM, DISPLAY_SCALE, houseType, scaleDisplay } from './families/scale.js';
export { familyToColumns, pageToColumns } from './families/to-columns.js';
export * from './fonts.js';
