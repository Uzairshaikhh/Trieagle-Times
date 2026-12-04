import { describe, expect, it } from 'vitest';
import { youTubeEmbedUrl, youTubeId } from './index.js';

describe('youTubeId', () => {
  it('extracts ids from all common link forms', () => {
    for (const u of [
      'dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s',
      'https://youtu.be/dQw4w9WgXcQ?si=abc',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube.com/live/dQw4w9WgXcQ',
    ])
      expect(youTubeId(u), u).toBe('dQw4w9WgXcQ');
  });
  it('rejects other hosts, scripts and malformed ids', () => {
    for (const u of ['https://evil.example/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://youtube.com/watch?v=short', '<iframe src=x>', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ'])
      expect(youTubeId(u), u).toBeNull();
  });
  it('embeds through the privacy-enhanced domain', () => {
    expect(youTubeEmbedUrl('dQw4w9WgXcQ')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  });
});

import { externalVideo, vimeoEmbedUrl, vimeoId } from './index.js';
describe('vimeoId', () => {
  it('reads common Vimeo links', () => {
    for (const u of ['https://vimeo.com/76979871', 'https://www.vimeo.com/channels/staffpicks/76979871', 'https://player.vimeo.com/video/76979871?h=abc', '76979871']) expect(vimeoId(u), u).toBe('76979871');
  });
  it('rejects other hosts and junk', () => {
    for (const u of ['https://evil.com/76979871', 'javascript:alert(1)', 'https://vimeo.com/about']) expect(vimeoId(u), u).toBeNull();
  });
  it('builds a do-not-track player and detects providers', () => {
    expect(vimeoEmbedUrl('76979871')).toBe('https://player.vimeo.com/video/76979871?dnt=1');
    expect(externalVideo('https://youtu.be/dQw4w9WgXcQ')).toEqual({ provider: 'YOUTUBE', id: 'dQw4w9WgXcQ' });
    expect(externalVideo('https://vimeo.com/76979871')).toEqual({ provider: 'VIMEO', id: '76979871' });
    expect(externalVideo('https://example.com/v.mp4')).toBeNull();
  });
});
