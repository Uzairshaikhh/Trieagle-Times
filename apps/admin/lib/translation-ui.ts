/** Labels for translation statuses (shared by the translation screens). */
export const STATUS: Record<string, { label: string; tone: 'neutral' | 'navy' | 'gold' | 'success' | 'red' | 'warning' }> = {
  NOT_TRANSLATED: { label: 'Not translated', tone: 'neutral' },
  QUEUED: { label: 'Translation queued', tone: 'navy' },
  TRANSLATING: { label: 'Translating', tone: 'navy' },
  COMPLETED: { label: 'Translation completed', tone: 'navy' },
  FAILED: { label: 'Translation failed', tone: 'red' },
  NEEDS_REVIEW: { label: 'Needs review', tone: 'gold' },
  APPROVED: { label: 'Approved', tone: 'success' },
  PUBLISHED: { label: 'Published', tone: 'success' },
  OUTDATED: { label: 'Outdated', tone: 'warning' },
};
