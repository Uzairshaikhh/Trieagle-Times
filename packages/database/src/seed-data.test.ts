import { describe, expect, it } from 'vitest';
import { COMPLIANCE_CATEGORY_LABELS, VALIDATOR_KEYS } from '@trieagle/shared';
import { COMPLIANCE_RULE_SEEDS } from './seed/compliance-rules.js';
import { CATEGORY_SEEDS } from './seed/categories.js';

describe('compliance rule seeds', () => {
  it('have unique rule keys', () => {
    const keys = COMPLIANCE_RULE_SEEDS.map((r) => r.ruleKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('reference only registered validators and known categories', () => {
    for (const r of COMPLIANCE_RULE_SEEDS) {
      expect(VALIDATOR_KEYS as readonly string[], r.ruleKey).toContain(r.validatorKey);
      expect(Object.keys(COMPLIANCE_CATEGORY_LABELS), r.ruleKey).toContain(r.category);
    }
  });
  it('carry remediation guidance and both languages', () => {
    for (const r of COMPLIANCE_RULE_SEEDS) {
      expect(r.remediation.length, r.ruleKey).toBeGreaterThan(10);
      expect(r.languages, r.ruleKey).toEqual(['en', 'hi']);
    }
  });
  it('cite an official source for every legal/standards rule', () => {
    const legal = ['STATUTORY', 'GOVERNMENT_RULE_OR_ADVISORY', 'PRESS_COUNCIL_NORM', 'ADVERTISING_STANDARD', 'DATA_PROTECTION'];
    for (const r of COMPLIANCE_RULE_SEEDS.filter((x) => legal.includes(x.category))) expect(r.sourceUrl, r.ruleKey).toMatch(/^https:\/\//);
  });
  it('never classify print or design defaults as statutory', () => {
    for (const r of COMPLIANCE_RULE_SEEDS.filter((x) => x.ruleKey.startsWith('PRINT-')))
      expect(['PRINTER_REQUIREMENT', 'PUBLISHER_DESIGN_SPEC'], r.ruleKey).toContain(r.category);
  });
  it('route editorial-risk flags to human review', () => {
    for (const r of COMPLIANCE_RULE_SEEDS.filter((x) => x.ruleKey.startsWith('RISK-'))) expect(r.requiresHumanReview, r.ruleKey).toBe(true);
  });
});

describe('category seeds', () => {
  it('have unique slugs and Hindi names in Devanagari', () => {
    expect(new Set(CATEGORY_SEEDS.map((c) => c.slug)).size).toBe(CATEGORY_SEEDS.length);
    for (const c of CATEGORY_SEEDS) expect(c.name.hi).toMatch(/[ऀ-ॿ]/);
  });
});
