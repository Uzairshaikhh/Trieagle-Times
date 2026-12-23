import { describe, expect, it } from 'vitest';
import { MonoMeasurer, composePage, type ComposeInput, type ComposeSlot, type ComposeStory, type ComposedStory } from './index.js';
import type { Paragraph, TextStyleLike } from './types.js';

/** Page 1 of the publisher's selected design (TT-TRI-001 "Kalash"): 280 × 430 mm, 6 columns. */
const m = new MonoMeasurer();
const body: TextStyleLike = { fontFamily: 'Source Serif 4', fontWeight: 400, fontSizePt: 9, leadingPt: 11.5, align: 'justify', paragraphSpacePt: 0, firstLineIndentEm: 1 };
const lead: TextStyleLike = { fontFamily: 'Source Serif 4', fontWeight: 700, fontSizePt: 40, leadingPt: 42, fit: { minSizePt: 26, maxSizePt: 40 } };
const small: TextStyleLike = { fontFamily: 'Source Serif 4', fontWeight: 700, fontSizePt: 16, leadingPt: 18 };
const cap: TextStyleLike = { fontFamily: 'Inter', fontWeight: 400, fontSizePt: 7.5, leadingPt: 9 };
const kick: TextStyleLike = { fontFamily: 'Inter', fontWeight: 700, fontSizePt: 8, leadingPt: 10, transform: 'uppercase' };
const COLS = Array.from({ length: 6 }, (_, i) => ({ xMm: 10 + i * (40.42 + 3.5), widthMm: 40.42 }));
const words = (n: number, seed = 0) => Array.from({ length: n }, (_, i) => `word${(i + seed) % 9}`).join(' ');
const paras = (count: number, w = 45): Paragraph[] => Array.from({ length: count }, (_, i) => ({ text: words(w, i) }));
const story = (id: string, n: number, photo: [number, number] | null, extra: Partial<ComposeStory> = {}): ComposeStory => ({ id, headline: `Headline of story ${id} about the city council budget`, kicker: 'NATIONAL', caption: photo ? `Caption for ${id} (Photo: Staff)` : null, paragraphs: paras(n), photo: photo ? { widthPx: photo[0], heightPx: photo[1] } : null, ...extra });

const leadSlot: ComposeSlot = { group: 'lead-side-2', rect: { xMm: 10, yMm: 66.1, widthMm: 260, heightMm: 84 }, pattern: 'side', photoRatio: 172.2 / 260, hasKicker: true, lead: true, styles: { kicker: kick, headline: lead, caption: cap, body } };
const lower = (group: string, x: number, w: number): ComposeSlot => ({ group, rect: { xMm: x, yMm: 201.5, widthMm: w, heightMm: 182.7 }, pattern: 'imageTop', styles: { headline: small, caption: cap, body } });
const SLOTS = [leadSlot, lower('story-img-3', 10, 84.3), lower('story-img-4', 97.8, 128.3), lower('story-img-5', 229.6, 40.4)];
const input = (stories: ComposeStory[], slots = SLOTS): ComposeInput => ({
  lang: 'en',
  columns: COLS,
  gutterMm: 3.5,
  slots,
  obstacles: [
    { xMm: 10, yMm: 12, widthMm: 260, heightMm: 54.1 }, // masthead
    { xMm: 10, yMm: 384.2, widthMm: 260, heightMm: 33.8 }, // advertisement
  ],
  bottomMm: 418,
  stories,
});

const all = (r: { stories: ComposedStory[] }) => r.stories.flatMap((s) => s.blocks.map((b) => ({ ...b, story: s.storyId })));
const bottom = (r: { yMm: number; heightMm: number }) => r.yMm + r.heightMm;
function overlaps(r: { stories: ComposedStory[] }) {
  const bs = all(r);
  const out: string[] = [];
  for (let i = 0; i < bs.length; i++)
    for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i]!.rect;
      const b = bs[j]!.rect;
      const ox = Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);
      const oy = Math.min(bottom(a), bottom(b)) - Math.max(a.yMm, b.yMm);
      if (ox > 0.5 && oy > 0.5) out.push(`${bs[i]!.story}/${bs[i]!.role} × ${bs[j]!.story}/${bs[j]!.role}`);
    }
  return out;
}
const inPage = (r: { stories: ComposedStory[] }) => all(r).every((b) => b.rect.yMm >= 66 && bottom(b.rect) <= 381.3 && b.rect.xMm >= 9.9 && b.rect.xMm + b.rect.widthMm <= 270.1);

describe('composePage — the publisher\'s design (Kalash, page 1)', () => {
  it('a long lead with a small photo: text runs beside the photo AND across the full width underneath, nothing cut', () => {
    const r = composePage(input([story('A', 16, [1600, 900]), story('B', 3, [1200, 800]), story('C', 3, null), story('D', 2, [1000, 1000])]), m);
    const a = r.stories.find((s) => s.storyId === 'A')!;
    expect(a.overflowLines).toBe(0);
    const t1 = a.blocks.find((b) => b.role === 'text1')!;
    const t2 = a.blocks.find((b) => b.role === 'text2')!;
    const img = a.blocks.find((b) => b.role === 'image')!;
    expect(t1.rect.xMm).toBeGreaterThan(img.rect.xMm + img.rect.widthMm); // beside the photo
    expect(t2.rect.widthMm).toBeCloseTo(260, 0); // full width under the photo
    expect(t2.rect.yMm).toBeGreaterThanOrEqual(bottom(img.rect));
    expect(t2.columns).toBe(6);
    expect(overlaps(r)).toEqual([]);
    expect(inPage(r)).toBe(true);
  });

  it('photos keep their proportions: shown whole, or cropped by at most a third — never stretched', () => {
    const r = composePage(input([story('A', 10, [1000, 1400]), story('B', 4, [1600, 900]), story('C', 3, [900, 1200])]), m);
    const imgs = r.stories.flatMap((s) => s.blocks.filter((b) => b.role === 'image').map((b) => ({ b, s })));
    const aspects: Record<string, number> = { A: 1.4, B: 900 / 1600, C: 1200 / 900 };
    expect(imgs.length).toBeGreaterThanOrEqual(2);
    for (const { b, s } of imgs) {
      const natural = b.rect.widthMm * aspects[s.storyId]!;
      if (b.imageFit === 'fit') expect(b.rect.heightMm).toBeCloseTo(natural, 0);
      else expect(b.rect.heightMm).toBeGreaterThanOrEqual(natural * 0.66 - 0.1);
      expect(b.rect.heightMm).toBeLessThanOrEqual(natural + 0.1);
    }
    // A tall portrait photo beside the text gets fewer columns rather than being cropped hard.
    const leadImg = r.stories.find((s) => s.storyId === 'A')!.blocks.find((b) => b.role === 'image')!;
    expect(leadImg.rect.widthMm).toBeLessThan(172);
  });

  it('a short lead takes only its own height; the space below is filled with further complete stories', () => {
    const pool = [story('A', 2, [1600, 900]), story('B', 6, [1200, 800]), story('C', 4, null), story('D', 5, [1000, 700]), story('E', 3, null), story('F', 2, null), story('G', 3, [1400, 900])];
    const r = composePage(input(pool), m);
    const a = r.stories.find((s) => s.storyId === 'A')!;
    expect(bottom(a.rect)).toBeLessThan(200);
    expect(r.stories.length).toBeGreaterThanOrEqual(5);
    expect(r.stories.every((s) => s.overflowLines === 0)).toBe(true);
    expect(overlaps(r)).toEqual([]);
    expect(inPage(r)).toBe(true);
    // The lower spaces start right under the lead, not at the design's fixed line.
    const lowerTop = Math.min(...r.stories.filter((s) => s.storyId !== 'A').map((s) => s.rect.yMm));
    expect(lowerTop).toBeLessThan(bottom(a.rect) + 8);
  });

  it('multiple stories fill the page: every column reaches the foot of the page (little blank space)', () => {
    const pool = 'ABCDEFGHIJ'.split('').map((id, i) => story(id, 3 + (i % 4) * 2, i % 2 ? null : [1500, 1000]));
    const r = composePage(input(pool), m);
    expect(r.emptyGroups).toEqual([]);
    for (const c of [0, 2, 5]) {
      const x = COLS[c]!.xMm + 1;
      const inCol = all(r).filter((b) => b.rect.xMm <= x && b.rect.xMm + b.rect.widthMm >= x);
      const lowest = Math.max(...inCol.map((b) => bottom(b.rect)));
      expect(lowest).toBeGreaterThan(381 - 45); // stories reach (close to) the foot; no story is cut to close a gap
    }
    expect(overlaps(r)).toEqual([]);
  });

  it('stories that cannot fit completely are never cut: the space stays empty and it is reported', () => {
    const r = composePage(input([story('A', 12, [1600, 900]), story('HUGE1', 80, null), story('HUGE2', 90, [1000, 800])]), m);
    expect(r.stories.map((s) => s.storyId)).toEqual(['A']);
    expect(r.stories.every((s) => s.overflowLines === 0)).toBe(true);
    expect(r.emptyGroups.length).toBeGreaterThanOrEqual(1);
    expect(r.notes.join(' ')).toMatch(/No remaining story fits completely/);
  });

  it('a lead longer than the whole page is tightened, then reported for continuation — never dropped', () => {
    const r = composePage(input([story('A', 120, [1600, 900])]), m);
    const a = r.stories[0]!;
    expect(a.overflowLines).toBeGreaterThan(0);
    expect(r.notes.join(' ')).toMatch(/Continue article/);
    expect(bottom(a.rect)).toBeLessThanOrEqual(381.3);
  });

  it('the placed story stays in its space when it fits (editor choices respected)', () => {
    const slots = SLOTS.map((s) => (s.group === 'story-img-4' ? { ...s, storyId: 'PICK' } : s));
    const r = composePage(input([story('A', 8, [1600, 900]), story('B', 3, null), story('PICK', 4, [1200, 800])], slots), m);
    expect(r.stories.find((s) => s.storyId === 'PICK')!.group).toBe('story-img-4');
  });

  it('with the design\'s photo box, every photo is set at that box size — never enlarged', () => {
    const boxed = SLOTS.map((s) => (s.group === 'lead-side-2' ? { ...s, photoBox: { widthMm: 172.2, heightMm: 77.1 } } : { ...s, photoBox: { widthMm: s.rect.widthMm, heightMm: 67.7 } }));
    const r = composePage(input([story('A', 6, [1000, 1400]), story('B', 3, [1600, 900]), story('C', 2, [900, 1200]), story('D', 2, null)], boxed), m);
    const leadImg = r.stories.find((s) => s.storyId === 'A')!.blocks.find((b) => b.role === 'image')!;
    expect(leadImg.rect.widthMm).toBeCloseTo(172.26, 0);
    expect(leadImg.rect.heightMm).toBeCloseTo(77.1, 0);
    for (const s of r.stories.filter((x) => x.storyId !== 'A')) {
      const img = s.blocks.find((b) => b.role === 'image');
      if (img) expect(img.rect.heightMm).toBeLessThanOrEqual(67.7 * (img.rect.widthMm / 84.3) + 0.5);
    }
    expect(overlaps(r)).toEqual([]);
  });

  it('Hindi pages compose with Devanagari leading limits', () => {
    const hi = { ...input([story('A', 10, [1600, 900]), story('B', 3, null), story('C', 2, [1200, 800])]), lang: 'hi' as const };
    const r = composePage(hi, m);
    expect(r.stories[0]!.overflowLines).toBe(0);
    expect(overlaps(r)).toEqual([]);
  });
});

describe('composePage — a continued story stays where it is', () => {
  it('a story above flows around the space of a story continued from an earlier page (no overlap)', () => {
    // Top space over columns 1–3; the rest of a story from an earlier page sits under it in columns 2–3.
    const top: ComposeSlot = { group: 'top', rect: { xMm: 10, yMm: 66.1, widthMm: 128.3, heightMm: 100 }, pattern: 'text', hasKicker: false, lead: true, styles: { headline: small, caption: cap, body } };
    const cont: ComposeSlot = { group: 'legal', rect: { xMm: 53.92, yMm: 180, widthMm: 84.34, heightMm: 120 }, pattern: 'text', hasKicker: false, styles: { headline: small, caption: cap, body }, fixed: true, storyId: 'cont:legal' };
    const contStory: ComposeStory = { id: 'cont:legal', headline: 'Rest of a story', kicker: null, caption: null, paragraphs: paras(4), photo: null, jumpTopMm: 5 };
    const r = composePage(input([story('A', 30, null), contStory], [top, cont]), m);
    expect(overlaps(r)).toEqual([]);
    const c = r.stories.find((s) => s.storyId === 'cont:legal');
    expect(c?.rect.yMm).toBeCloseTo(180, 0); // not moved
    const a = r.stories.find((s) => s.storyId === 'A')!;
    for (const b of a.blocks) if (b.rect.xMm + b.rect.widthMm > 54) expect(bottom(b.rect)).toBeLessThanOrEqual(180);
  });
});

describe('composePage — the editor’s story never vanishes', () => {
  it('a story placed in a space stays there even when it is too long (overflow reported, type unchanged)', () => {
    const placed = story('LONG', 40, [1200, 800]);
    const slots = [leadSlot, lower('story-img-3', 10, 84.3), { ...lower('story-img-4', 97.8, 128.3), storyId: 'LONG' }, lower('story-img-5', 229.6, 40.4)];
    const r = composePage(input([story('A', 3, [1600, 900]), placed, story('B', 2, null), story('C', 2, null)], slots), m);
    const s = r.stories.find((x) => x.storyId === 'LONG');
    expect(s?.group).toBe('story-img-4');
    expect(s!.overflowLines).toBeGreaterThan(0);
    const text = s!.blocks.find((b) => b.role === 'text1' || b.role === 'text2');
    expect(text?.style?.fontSizePt ?? body.fontSizePt).toBe(body.fontSizePt);
    expect(r.notes.join(' ')).toMatch(/do not fit \(the text keeps its size\)/);
  });
});
