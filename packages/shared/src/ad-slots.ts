/**
 * Places on the website where an advertisement can appear. A place with no advertisement shows
 * nothing at all (the page looks exactly as it does without ads).
 */
export const WEB_AD_SLOTS = [
  { key: 'home-top-banner', label: 'Homepage — top banner', hint: 'Under the menu. Shown small: at most 728 × 130 px (smaller on phones). Best size: 728 × 90.' },
  { key: 'home-top-left', label: 'Homepage — left of the top banner', hint: 'Beside the top banner, on computers only. Shown at most 240 × 130 px. Best size: 240 × 130.' },
  { key: 'home-top-right', label: 'Homepage — right of the top banner', hint: 'Beside the top banner, on computers only. Shown at most 240 × 130 px. Best size: 240 × 130.' },
  { key: 'home-between-sections', label: 'Homepage — between sections', hint: 'After every third section of the homepage; several ads take turns.' },
  { key: 'in-feed', label: 'Homepage — in the news feed', hint: 'Inside the list of latest stories. Best size: 728 × 90 or 970 × 90.' },
  { key: 'sidebar', label: 'Homepage — side column', hint: 'Beside the top stories. Best size: 300 × 250 or 300 × 600.' },
  { key: 'footer', label: 'Homepage — above the footer', hint: 'Full width, at the bottom of the homepage.' },
  { key: 'category-top', label: 'Section pages — top', hint: 'Top of every section page (National, Legal, IPR…).' },
  { key: 'article-inline', label: 'Story pages — inside the story', hint: 'Between paragraphs of every story.' },
  { key: 'article-sidebar', label: 'Story pages — side column', hint: 'Beside every story. Best size: 300 × 250 or 300 × 600.' },
  { key: 'article-bottom', label: 'Story pages — after the story', hint: 'Under every story, after the disclaimer.' },
  { key: 'video-page', label: 'Video pages', hint: 'On every video page.' },
] as const;
export type WebAdSlot = (typeof WEB_AD_SLOTS)[number]['key'];
export const WEB_AD_SLOT_KEYS: string[] = WEB_AD_SLOTS.map((s) => s.key);
