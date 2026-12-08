/**
 * Fact check for AI-assisted expansion: every sentence a model proposes must be supported by the
 * story itself plus its VERIFIED source material ("corpus"). A sentence is removed when it
 *  - contains a number, date or figure that is not in the corpus,
 *  - quotes words that are not in the corpus,
 *  - names a person, place or organisation (English: capitalised words) that is not in the corpus,
 *  - is mostly new words (more than 30 % of its content words never appear in the corpus),
 *  - uses a prediction or opinion word (expected, significant, record…) the sources do not use,
 *  - or only repeats a sentence already in the story.
 * This is a strict, mechanical filter: it can remove a correct sentence, but a sentence that adds
 * an unsupported name, number or quotation does not get through. Editors still approve the result.
 */

export interface RemovedSentence {
  sentence: string;
  reason: string;
}
export interface FactCheckResult {
  paragraphs: string[];
  removed: RemovedSentence[];
}

const DEVANAGARI_DIGITS = '०१२३४५६७८९';
const STOP = new Set(
  (
    'a an the and or but of to in on at by for with from as is are was were be been being it its this that these those he she they we you i his her their our them not no so if then than into over after before about up down out more most also has have had will would can could may might said says say per new which who whom whose what when where while there here such other some any all each both very just only own same into through during between under again further once'.split(' ') as string[]
  ).concat('का की के है में और से को ने पर यह कि एक भी लिए तो था थी थे हैं गया गई गए कहा बताया इस उस जो वह वे हो रहा रही रहे करने किया की गई कर साथ बाद तक अब भी नहीं ही होगा होगी होने द्वारा तथा एवं या इसके उसके इसे उन्हें उनके'.split(' ')),
);

export function normalise(s: string): string {
  return s
    .normalize('NFC')
    .replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)))
    .replace(/़/g, '')
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/\s+/g, ' ')
    .toLowerCase();
}
const numbersOf = (s: string) => (normalise(s).match(/\d[\d,.]*\d|\d/g) ?? []).map((n) => n.replace(/,/g, '').replace(/\.$/, ''));
// Double quotes, or single quotes that open after a space and close before a space/punctuation —
// never the apostrophe inside a word (the corporation's, city's).
const quotesOf = (s: string) =>
  [...normalise(s).matchAll(/"([^"]{3,})"|(?:^|\s)'([^']{12,})'(?=[\s.,;:!?)]|$)/g)].map((m) => (m[1] ?? m[2] ?? '').trim().replace(/[\s.,;:!?।]+$/u, '')).filter((q) => q.split(' ').length >= 3);
const words = (s: string) => normalise(s).match(/[\p{L}\p{M}\d]+/gu) ?? [];
const content = (s: string, lang: 'en' | 'hi') => words(s).filter((w) => !STOP.has(w) && (lang === 'hi' ? w.length >= 2 : w.length >= 4) && !/^\d+$/.test(w));

/**
 * Predictions, opinions and judgements a model likes to add ("is expected to improve", "a significant
 * milestone", "the highest in its history"). A sentence using one is removed unless the verified
 * material itself uses that word.
 */
const JUDGEMENT_EN = /\b(expect(?:ed|s)?|likely|unlikely|may|might|could|would|should|hope[sd]?|aim(?:s|ed)?|poised|set to|predict(?:ed|s)?|forecast|significant(?:ly)?|milestone|historic|landmark|unprecedented|highest|lowest|record|best|worst|biggest|largest|boost(?:s|ed)?|improve[sd]?|crucial|vital|key|major|experts?|analysts?|believed|appears?|seems?|indicat(?:es|ing)|signals?|suggests?|reflects?|commitment|ensure[sd]?|welcome[sd]?|praised|criticis(?:ed|es)|boon|setback)\b/gi;
const JUDGEMENT_HI = /(उम्मीद|संभावना|अपेक्षा|शायद|सकता|सकती|सकते|ऐतिहासिक|महत्वपूर्ण|अहम|बड़ा कदम|रिकॉर्ड|सबसे बड़ा|सबसे ज़्यादा|विशेषज्ञ|माना जा रहा|लगता है|सुधार होगा|बढ़ावा)/g;

export function sentencesOf(paragraph: string): string[] {
  return (paragraph.match(/[^.!?।]+(?:[.!?।]+["'”’)]*|$)/g) ?? [paragraph]).map((x) => x.trim()).filter((x) => x.length > 1);
}

/** Capitalised names in English, not counting a sentence's first word. */
function namesOf(sentence: string): string[] {
  const out: string[] = [];
  const toks = sentence.replace(/["“”‘’()]/g, ' ').split(/\s+/).filter(Boolean);
  toks.forEach((t, i) => {
    const w = t.replace(/[^\p{L}\p{M}'’-]/gu, '');
    if (i > 0 && /^\p{Lu}/u.test(w) && w.length > 1) out.push(w.toLowerCase().replace(/['’]s$/, ''));
  });
  return out;
}

export function checkExpansion(proposed: string[], corpus: string, existing: string, lang: 'en' | 'hi'): FactCheckResult {
  const corp = normalise(corpus);
  const corpNumbers = new Set(numbersOf(corpus));
  const corpWords = new Set(words(corpus));
  const stemIn = (w: string) => corpWords.has(w) || (lang === 'en' && w.length >= 6 && [...corpWords].some((c) => c.length >= 5 && (c.startsWith(w.slice(0, 5)) || w.startsWith(c.slice(0, 5)))));
  const existingSentences = sentencesOf(existing).map((x) => new Set(content(x, lang)));
  const removed: RemovedSentence[] = [];
  const paragraphs: string[] = [];
  for (const para of proposed) {
    const kept: string[] = [];
    for (const s of sentencesOf(para)) {
      const nums = numbersOf(s).filter((n) => !corpNumbers.has(n));
      if (nums.length) {
        removed.push({ sentence: s, reason: `number not in the story or its verified sources: ${nums.join(', ')}` });
        continue;
      }
      const qs = quotesOf(s).filter((q) => !corp.includes(q));
      if (qs.length) {
        removed.push({ sentence: s, reason: 'quotation not found in the story or its verified sources' });
        continue;
      }
      if (lang === 'en') {
        const names = namesOf(s).filter((n) => !corpWords.has(n));
        if (names.length) {
          removed.push({ sentence: s, reason: `name not in the story or its verified sources: ${[...new Set(names)].join(', ')}` });
          continue;
        }
      }
      const judged = [...normalise(s).matchAll(lang === 'hi' ? JUDGEMENT_HI : JUDGEMENT_EN)].map((m) => m[0].toLowerCase()).filter((w) => !corp.includes(w));
      if (judged.length) {
        removed.push({ sentence: s, reason: `prediction or opinion not in the sources (${[...new Set(judged)].join(', ')})` });
        continue;
      }
      const cw = content(s, lang);
      if (cw.length < 3) {
        removed.push({ sentence: s, reason: 'too short to add anything' });
        continue;
      }
      const novel = cw.filter((w) => !stemIn(w));
      if (novel.length / cw.length > 0.3) {
        removed.push({ sentence: s, reason: `mostly words that are not in the sources (${novel.slice(0, 6).join(', ')})` });
        continue;
      }
      const set = new Set(cw);
      const repeats = existingSentences.some((e) => {
        if (!e.size) return false;
        let n = 0;
        for (const w of set) if (e.has(w)) n++;
        return n / Math.max(set.size, e.size) > 0.8;
      });
      if (repeats) {
        removed.push({ sentence: s, reason: 'repeats a sentence already in the story' });
        continue;
      }
      kept.push(s);
    }
    if (kept.length) paragraphs.push(kept.join(' '));
  }
  return { paragraphs, removed };
}
