/** Shared labels and types for the video library. */
export interface VideoItem {
  id: string;
  title: string;
  language: 'en' | 'hi';
  kind: 'STANDARD' | 'SHORT';
  alsoShort: boolean;
  provider: 'UPLOAD' | 'YOUTUBE' | 'VIMEO';
  status: string;
  processing: string;
  processingError: string | null;
  thumbnail: string | null;
  durationSec: number | null;
  widthPx: number | null;
  heightPx: number | null;
  viewCount: number;
  isFeatured: boolean;
  isBreaking: boolean;
  updatedAt: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  category: { name: string } | null;
}
export interface VideoList {
  items: VideoItem[];
  total: number;
  page: number;
  pages: number;
  counts: { byStatus: Record<string, number>; byProcessing: Record<string, number> };
}

export const VIDEO_STATUS: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'red' | 'navy' | 'gold' }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  PENDING_REVIEW: { label: 'Pending review', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'navy' },
  SCHEDULED: { label: 'Scheduled', tone: 'gold' },
  PUBLISHED: { label: 'Published', tone: 'success' },
  UNPUBLISHED: { label: 'Unpublished', tone: 'neutral' },
  ARCHIVED: { label: 'Archived', tone: 'neutral' },
};
export const PROCESSING: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'red' | 'navy' }> = {
  UPLOADING: { label: 'Uploading', tone: 'navy' },
  QUEUED: { label: 'Queued for processing', tone: 'navy' },
  PROCESSING: { label: 'Processing', tone: 'warning' },
  READY: { label: 'Ready', tone: 'success' },
  FAILED: { label: 'Processing failed', tone: 'red' },
};

