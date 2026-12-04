/**
 * Compliance framework contracts.
 *
 * Rules are DATA (stored in `compliance_rules`, editable by authorised users, versioned).
 * Validation logic is CODE: each rule names a `validatorKey` from a fixed, unit-tested
 * registry and supplies parameters in `validatorConfig`. This lets rule wording, severity,
 * sources and parameters change without rebuilding the application, while preventing
 * arbitrary code from being stored in the database.
 */
export const COMPLIANCE_DISCLAIMER =
  'Compliance checks are an aid; the publisher/editor remains legally responsible. Verify the current rules on the Press Registrar General (prgi.gov.in) and with a legal advisor.';

/** Separates what the law requires from what the publisher or printer prefers. */
export const COMPLIANCE_CATEGORY_LABELS = {
  STATUTORY: 'Statutory requirement',
  GOVERNMENT_RULE_OR_ADVISORY: 'Government rule / advisory',
  PRESS_COUNCIL_NORM: 'Press Council of India norm',
  ADVERTISING_STANDARD: 'Advertising standard',
  DATA_PROTECTION: 'Data protection',
  PUBLISHER_DESIGN_SPEC: 'Publisher-selected design specification',
  PRINTER_REQUIREMENT: 'Printer-specific requirement',
  EDITORIAL_RECOMMENDATION: 'Editorial recommendation',
} as const;
export type ComplianceCategoryKey = keyof typeof COMPLIANCE_CATEGORY_LABELS;

export const VALIDATOR_KEYS = [
  'issue.requiredBlockPresent',
  'issue.frontPageBlockPresent',
  'page.adZonesLabelled',
  'page.protectedBlocksIntact',
  'profile.requiredFields',
  'profile.registrationVerified',
  'profile.textAvoidsPatterns',
  'article.sponsoredLabelled',
  'article.riskLexicon',
  'article.correctionVisible',
  'print.bleedPresent',
  'print.imageResolution',
  'print.noTextOverflow',
  'consent.recordedForPurpose',
] as const;
export type ValidatorKey = (typeof VALIDATOR_KEYS)[number];

export type RuleOutcome = 'PASS' | 'FAIL' | 'NEEDS_HUMAN_REVIEW' | 'NOT_APPLICABLE';

export interface RuleResult {
  ruleKey: string;
  ruleVersion: number;
  outcome: RuleOutcome;
  severity: 'BLOCKER' | 'ERROR' | 'WARNING' | 'INFO';
  message: string;
  /** e.g. { pageNumber: 1, blockId: '…' } or { field: 'printerName' } */
  location?: Record<string, unknown>;
}

/** Automated checks never produce a final legal determination; only a PASS/FAIL aid. */
export interface ComplianceReportSummary {
  passed: boolean;
  disclaimer: typeof COMPLIANCE_DISCLAIMER;
  results: RuleResult[];
}
