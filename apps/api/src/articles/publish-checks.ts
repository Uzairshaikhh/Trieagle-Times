import { countWords } from '@trieagle/validation';

export interface PublishCheckInput {
  language: 'en' | 'hi';
  headline: string;
  summary: string | null;
  bodyText: string;
  categoryActive: boolean;
  isSponsored: boolean;
  sponsorLabel: string | null;
  featuredMedia: { kind: string; altTextEn: string | null; altTextHi: string | null } | null;
  /** AI-assisted expansion waiting for an editor's approval. */
  aiPending?: boolean;
}

export interface Blocker {
  code: string;
  message: string;
}

export const MIN_BODY_WORDS = 30;

/** Conditions that must hold before an article may be scheduled or published. */
export function publishBlockers(a: PublishCheckInput): Blocker[] {
  const out: Blocker[] = [];
  if (a.headline.trim().length < 5) out.push({ code: 'HEADLINE', message: 'Headline is too short' });
  const words = countWords(a.bodyText);
  if (words < MIN_BODY_WORDS) out.push({ code: 'BODY', message: `Body has ${words} words; at least ${MIN_BODY_WORDS} are required` });
  if (!a.summary || a.summary.trim().length < 20) out.push({ code: 'SUMMARY', message: 'Add a summary of at least 20 characters (used for search results and sharing)' });
  if (!a.categoryActive) out.push({ code: 'CATEGORY', message: 'The category is inactive' });
  if (a.isSponsored && !a.sponsorLabel?.trim())
    out.push({ code: 'SPONSOR_LABEL', message: 'Sponsored content must carry a visible sponsor label (rule SPONSORED-LABELLED)' });
  if (a.featuredMedia) {
    if (a.featuredMedia.kind !== 'IMAGE') out.push({ code: 'FEATURED_TYPE', message: 'The featured media must be an image' });
    const alt = a.language === 'hi' ? a.featuredMedia.altTextHi : a.featuredMedia.altTextEn;
    if (!alt?.trim()) out.push({ code: 'ALT_TEXT', message: `The featured image needs ${a.language === 'hi' ? 'Hindi' : 'English'} alt text for accessibility` });
  }
  if (a.aiPending) out.push({ code: 'AI_REVIEW', message: 'AI-added paragraphs are waiting for an editor’s approval (Expand with AI → Approve AI paragraphs)' });
  return out;
}
