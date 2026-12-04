/** Display names of template categories. */
export const CATEGORY_LABEL: Record<string, string> = {
  TRADITIONAL_INDIAN: 'Traditional Indian',
  CLASSIC_ENGLISH: 'Classic English',
  MODERN: 'Modern',
  PREMIUM_EDITORIAL: 'Premium editorial',
  HINDI_REGIONAL: 'Hindi regional',
  HINDI_TRADITIONAL: 'Hindi traditional',
  BOLD_HEADLINE: 'Bold headline',
  BUSINESS_FINANCIAL: 'Business & financial',
  SPORTS: 'Sports',
  POLITICAL_NATIONAL: 'Political & national',
  MINIMAL: 'Minimal',
  WEEKEND_SPECIAL: 'Weekend special',
  EVENING: 'Evening edition',
  OFFICIAL_REFERENCE: 'Official TriEagle Times design',
  CUSTOM: 'Custom (uploaded / saved) design',
};

export const TEMPLATE_STATUS: Record<string, { label: string; tone: string }> = {
  DRAFT: { label: 'Draft', tone: 'border-border text-ink-2' },
  PENDING_APPROVAL: { label: 'Awaiting Super Admin approval', tone: 'border-[#a6814d] text-[#7a5a2a]' },
  ACTIVE: { label: 'Approved · in use', tone: 'border-[#1e6b3a] text-[#1e6b3a]' },
  REJECTED: { label: 'Not approved', tone: 'border-danger text-danger' },
  ARCHIVED: { label: 'Archived', tone: 'border-border text-ink-3' },
};

export const DESIGN_STATUS: Record<string, string> = { DRAFT: 'Being reconstructed', SUBMITTED: 'Awaiting Super Admin approval', APPROVED: 'Approved — in the template library', REJECTED: 'Not approved — can be revised', ARCHIVED: 'Archived' };
