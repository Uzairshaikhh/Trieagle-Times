import { describe, expect, it } from 'vitest';
import { publishBlockers, type PublishCheckInput } from './publish-checks.js';

const ok: PublishCheckInput = {
  language: 'en',
  headline: 'Port tenders rewritten before bids',
  summary: 'Three eligibility terms changed late, documents show.',
  bodyText: Array.from({ length: 40 }, (_, i) => `word${i}`).join(' '),
  categoryActive: true,
  isSponsored: false,
  sponsorLabel: null,
  featuredMedia: { kind: 'IMAGE', altTextEn: 'Cranes at the port', altTextHi: null },
};
const codes = (o: Partial<PublishCheckInput>) => publishBlockers({ ...ok, ...o }).map((b) => b.code);

describe('publish checks', () => {
  it('passes a complete article', () => expect(publishBlockers(ok)).toEqual([]));
  it('requires body length, summary and active category', () => {
    expect(codes({ bodyText: 'too short' })).toContain('BODY');
    expect(codes({ summary: null })).toContain('SUMMARY');
    expect(codes({ categoryActive: false })).toContain('CATEGORY');
  });
  it('requires a sponsor label on sponsored content', () => {
    expect(codes({ isSponsored: true })).toContain('SPONSOR_LABEL');
    expect(codes({ isSponsored: true, sponsorLabel: 'Sponsored by X' })).not.toContain('SPONSOR_LABEL');
  });
  it('requires alt text in the article language', () => {
    expect(codes({ language: 'hi', featuredMedia: { kind: 'IMAGE', altTextEn: 'x', altTextHi: null } })).toContain('ALT_TEXT');
    expect(codes({ featuredMedia: null })).not.toContain('ALT_TEXT');
  });
});
