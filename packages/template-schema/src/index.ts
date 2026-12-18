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
import { buildFamily } from './families/build.js';
import { LIBRARY_DEFS } from './families/library-defs.js';
import type { FamilySpecInput } from './schema.js';
export { buildFamily, familyRecipes, type FamilyDef } from './families/build.js';
export { LIBRARY_DEFS } from './families/library-defs.js';

/**
 * The shipped template library: the hand-built reference family plus 99 families built
 * from the layout grammar (families/grammar.ts, archetypes.ts, themes.ts). `auditLibrary`
 * (run in CI) checks validity, category quotas and pairwise structural distinctness.
 */
export const TEMPLATE_LIBRARY: readonly FamilySpecInput[] = [TT_CLE_001_LEDGER, ...LIBRARY_DEFS.map(buildFamily)];

/** The publisher's official design(s), shipped alongside the 100-family library (outside its quotas). */
export const OFFICIAL_DESIGNS: readonly FamilySpecInput[] = [TT_REF_001_OFFICIAL];
export * from './from-pages.js';
export { DRAWN_FOR, HOUSE_TRIM, DISPLAY_SCALE, scaleDisplay } from './families/scale.js';
