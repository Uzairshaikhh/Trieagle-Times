import { describe, expect, it } from 'vitest';
import { articleBodySchema, bodyToParagraphs, bodyToPlainText, countWords, sanitizeArticleBody, slugify, slugSchema } from './index.js';

const doc = (...content: unknown[]) => ({ type: 'doc', content });
const p = (text: string, marks?: unknown[]) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });

describe('article body schema', () => {
  it('accepts allowed structure', () => {
    const ok = doc(
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Background' }] },
      p('Bold', [{ type: 'bold' }]),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p('one')] }] },
      { type: 'blockquote', content: [p('quote')] },
      p('link', [{ type: 'link', attrs: { href: 'https://prgi.gov.in', target: '_blank' } }]),
      { type: 'paragraph', attrs: { textAlign: null }, content: [{ type: 'text', text: 'x' }] },
    );
    expect(articleBodySchema.safeParse(ok).success).toBe(true);
  });
  it('accepts site paths, tel: and mailto: links but not protocol-relative ones', () => {
    const ok = (href: string) => articleBodySchema.safeParse(doc(p('x', [{ type: 'link', attrs: { href } }]))).success;
    expect(ok('/en/contact')).toBe(true);
    expect(ok('/hi/page/privacy#data')).toBe(true);
    expect(ok('tel:+91 22 1234 5678')).toBe(true);
    expect(ok('mailto:grievance@example.com')).toBe(true);
    expect(ok('//evil.example/x')).toBe(false);
    expect(ok('/\\evil.example')).toBe(false);
    expect(ok('tel:javascript:alert(1)')).toBe(false);
    expect(ok('data:text/html,<script>')).toBe(false);
  });
  it('rejects javascript: links', () => {
    expect(articleBodySchema.safeParse(doc(p('x', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]))).success).toBe(false);
  });
  it('rejects unknown nodes, raw HTML carriers and images', () => {
    expect(articleBodySchema.safeParse(doc({ type: 'image', attrs: { src: 'https://x/y.png' } })).success).toBe(false);
    expect(articleBodySchema.safeParse(doc({ type: 'paragraph', content: [{ type: 'text', text: 'x', html: '<script>' }] })).success).toBe(false);
    expect(articleBodySchema.safeParse(doc({ type: 'heading', attrs: { level: 1 }, content: [] })).success).toBe(false);
    expect(articleBodySchema.safeParse(doc({ type: 'paragraph', attrs: { style: 'color:red' }, content: [] })).success).toBe(false);
  });
  it('rejects malformed content without throwing (regression: 500 on string content)', () => {
    for (const bad of [
      doc({ type: 'html', content: '<script>' }),
      doc({ type: 'paragraph', content: 'not a list' }),
      doc({ type: 'paragraph', content: [null, 5, 'x'] }),
      doc(null, 'x', 42),
      { type: 'doc', content: 'nope' },
    ]) {
      expect(() => articleBodySchema.safeParse(bad)).not.toThrow();
      expect(articleBodySchema.safeParse(bad).success).toBe(false);
    }
    expect(() => bodyToPlainText({ type: 'doc', content: [{ type: 'paragraph', content: 'x' }] })).not.toThrow();
    expect(bodyToPlainText(null)).toBe('');
  });
  it('rejects text directly in doc and lists without list items', () => {
    expect(articleBodySchema.safeParse(doc({ type: 'text', text: 'x' })).success).toBe(false);
    expect(articleBodySchema.safeParse(doc({ type: 'bulletList', content: [p('x')] })).success).toBe(false);
  });
});

describe('plain text and word count', () => {
  it('joins paragraphs and counts Latin words', () => {
    const d = doc(p('One two three.'), { type: 'bulletList', content: [{ type: 'listItem', content: [p('four five')] }] });
    expect(bodyToPlainText(d)).toBe('One two three.\n\nfour five');
    expect(countWords(bodyToPlainText(d))).toBe(5);
  });
  it('counts Devanagari words, ignoring dandas', () => {
    expect(countWords('संसद में आज बहस हुई। सरकार ने जवाब दिया॥')).toBe(9);
  });
});

describe('slugify', () => {
  it('makes English slugs', () => {
    expect(slugify('Port tenders were rewritten — weeks before bids!')).toBe('port-tenders-were-rewritten-weeks-before-bids');
  });
  it('keeps Devanagari matras and viramas intact', () => {
    const s = slugify('संसद में बहस: प्रश्नकाल स्थगित');
    expect(s).toBe('संसद-में-बहस-प्रश्नकाल-स्थगित');
    expect(slugSchema.safeParse(s).success).toBe(true);
  });
  it('truncates on a word boundary', () => {
    expect(slugify('a'.repeat(50) + ' ' + 'b'.repeat(50), 60)).toBe('a'.repeat(50));
  });
  it('validates slugs', () => {
    expect(slugSchema.safeParse('Bad Slug').success).toBe(false);
    expect(slugSchema.safeParse('double--hyphen').success).toBe(false);
  });
});

describe('sanitizeArticleBody', () => {
  it('drops editor-only attributes so documents round-trip unchanged (regression: phantom edits)', () => {
    const fromEditor = doc(
      { type: 'paragraph', attrs: { textAlign: null }, content: [{ type: 'text', text: 'see', marks: [{ type: 'link', attrs: { href: 'https://prgi.gov.in', target: '_blank', rel: 'noopener', class: 'x" onmouseover="alert(1)' } }, { type: 'bold' }] }] },
      { type: 'heading', attrs: { level: 2, id: 'h' }, content: [{ type: 'text', text: 'H' }] },
      { type: 'orderedList', attrs: { start: 1, type: null }, content: [{ type: 'listItem', content: [p('one')] }] },
    );
    const clean = sanitizeArticleBody(fromEditor);
    expect(clean.content[0]).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'see', marks: [{ type: 'link', attrs: { href: 'https://prgi.gov.in' } }, { type: 'bold' }] }] });
    expect(clean.content[1]).toEqual({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'H' }] });
    expect(clean.content[2]).toEqual({ type: 'orderedList', content: [{ type: 'listItem', content: [p('one')] }] });
    expect(sanitizeArticleBody(clean)).toEqual(clean); // idempotent
    expect(articleBodySchema.safeParse(clean).success).toBe(true);
  });
  it('keeps a non-default ordered list start and empty paragraphs', () => {
    const clean = sanitizeArticleBody(doc({ type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [p('c')] }] }, { type: 'paragraph' }));
    expect(clean.content[0]).toMatchObject({ attrs: { start: 3 } });
    expect(clean.content[1]).toEqual({ type: 'paragraph' });
  });
  it('converts a body into print paragraphs', () => {
    const d = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First  para' }] }, { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Sub' }] }, { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Quoted' }] }] }, { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item' }] }] }] }, { type: 'paragraph' }] };
    expect(bodyToParagraphs(d)).toEqual([{ text: 'First para', kind: 'p' }, { text: 'Sub', kind: 'h' }, { text: 'Quoted', kind: 'quote' }, { text: 'Item', kind: 'li' }]);
  });
});

describe('embedded media', () => {
  const doc2 = (...c: unknown[]) => ({ type: 'doc', content: c });
  const id = '3f1e2d4c-5b6a-4c8d-9e0f-112233445566';
  it('accepts video, image and gallery references', () => {
    expect(articleBodySchema.safeParse(doc2({ type: 'video', attrs: { videoId: id, caption: 'Press conference', credit: 'TT' } })).success).toBe(true);
    expect(articleBodySchema.safeParse(doc2({ type: 'video', attrs: { provider: 'YOUTUBE', externalId: 'dQw4w9WgXcQ' } })).success).toBe(true);
    expect(articleBodySchema.safeParse(doc2({ type: 'image', attrs: { mediaId: id, caption: 'x' } })).success).toBe(true);
    expect(articleBodySchema.safeParse(doc2({ type: 'gallery', attrs: { galleryId: id } })).success).toBe(true);
  });
  it('rejects URLs, scripts and half-specified embeds', () => {
    expect(articleBodySchema.safeParse(doc2({ type: 'video', attrs: { src: 'https://evil/x.mp4' } })).success).toBe(false);
    expect(articleBodySchema.safeParse(doc2({ type: 'video', attrs: { provider: 'YOUTUBE' } })).success).toBe(false);
    expect(articleBodySchema.safeParse(doc2({ type: 'video', attrs: { videoId: id, provider: 'VIMEO', externalId: '76979871' } })).success).toBe(false);
    expect(articleBodySchema.safeParse(doc2({ type: 'image', attrs: { mediaId: 'javascript:alert(1)' } })).success).toBe(false);
    expect(articleBodySchema.safeParse(doc2({ type: 'video', attrs: { videoId: id }, content: [{ type: 'text', text: 'x' }] })).success).toBe(false);
    expect(articleBodySchema.safeParse(doc2({ type: 'paragraph', content: [{ type: 'video', attrs: { videoId: id } }] })).success).toBe(false);
  });
  it('sanitises to the allow-listed attributes', () => {
    expect(sanitizeArticleBody(doc2({ type: 'video', attrs: { videoId: id, caption: '', credit: null } })).content[0]).toEqual({ type: 'video', attrs: { videoId: id } });
  });
});
