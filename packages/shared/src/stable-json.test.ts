import { describe, expect, it } from 'vitest';
import { sameJson, stableStringify } from './stable-json.js';

describe('stableStringify', () => {
  it('ignores object key order (JSONB round-trip)', () => {
    const fromEditor = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'bold' }] }] }] };
    const fromJsonb = { content: [{ content: [{ text: 'x', type: 'text', marks: [{ type: 'bold' }] }], type: 'paragraph' }], type: 'doc' };
    expect(sameJson(fromEditor, fromJsonb)).toBe(true);
  });
  it('still detects real changes, including array order', () => {
    expect(sameJson({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameJson({ a: 'x' }, { a: 'y' })).toBe(false);
    expect(stableStringify({ a: undefined, b: null })).toBe('{"b":null}');
  });
});

describe('stableStringify dates', () => {
  it('serialises dates as ISO strings', () => {
    expect(stableStringify({ d: new Date('2026-01-01T00:00:00Z') })).toBe('{"d":"2026-01-01T00:00:00.000Z"}');
  });
});
