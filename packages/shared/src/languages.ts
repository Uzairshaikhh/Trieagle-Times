/**
 * Hindi and English are independent publications/issues, never merged by default.
 * Language codes are BCP-47 so they can be used directly in `lang` attributes and hreflang.
 */
export const LANGUAGES = ['en', 'hi'] as const;
export type LanguageCode = (typeof LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<LanguageCode, { english: string; native: string; script: 'Latn' | 'Deva' }> = {
  en: { english: 'English', native: 'English', script: 'Latn' },
  hi: { english: 'Hindi', native: 'हिन्दी', script: 'Deva' },
};

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}
