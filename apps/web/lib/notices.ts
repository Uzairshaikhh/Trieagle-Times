export interface PublicNotice { id: string; kind: string; title: string; body: string; placedBy: string | null; reference: string | null; publishedAt: string; expiresAt?: string | null }
export const NOTICE_KINDS: Record<string, { en: string; hi: string }> = {
  LEGAL: { en: 'Legal notices', hi: 'कानूनी सूचनाएँ' },
  NAME_CHANGE: { en: 'Change of name', hi: 'नाम परिवर्तन' },
  LOST_FOUND: { en: 'Lost & found documents', hi: 'खोया-पाया दस्तावेज़' },
  TENDER: { en: 'Tenders', hi: 'निविदाएँ' },
  OTHER: { en: 'Other notices', hi: 'अन्य सूचनाएँ' },
};
