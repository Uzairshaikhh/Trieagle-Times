export interface Episode {
  id: string;
  slug: string;
  path: string;
  show: string;
  title: string;
  description: string | null;
  cover: string | null;
  durationSec: number | null;
  publishedAt: string | null;
  plays: number;
  audio: string;
}
export const duration = (s: number | null, lang: 'en' | 'hi') => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ${lang === 'hi' ? 'मिनट' : 'min'}` : lang === 'hi' ? 'सुनें' : 'Listen');
