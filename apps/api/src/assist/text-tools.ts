/**
 * Deterministic writing aids: no model, no network, no cost. They point out problems and make
 * suggestions; they never change a story by themselves. English and Hindi.
 */
import { tokens } from './assist.service.js';

export interface WritingIssue {
  kind: 'spelling' | 'repeat' | 'spacing' | 'punctuation' | 'capital' | 'length' | 'style';
  message: string;
  excerpt: string;
  suggestion?: string;
}

/** Common English misspellings and errors in newsrooms (word → correction). */
const EN_FIX: Record<string, string> = {
  alot: 'a lot', recieve: 'receive', recieved: 'received', occured: 'occurred', occuring: 'occurring', untill: 'until', seperate: 'separate', seperately: 'separately',
  accomodate: 'accommodate', accomodation: 'accommodation', goverment: 'government', definately: 'definitely', publically: 'publicly', wich: 'which', thier: 'their',
  beleive: 'believe', acheive: 'achieve', acheived: 'achieved', arguement: 'argument', calender: 'calendar', commited: 'committed', concensus: 'consensus', embarass: 'embarrass',
  enviroment: 'environment', existance: 'existence', foriegn: 'foreign', guage: 'gauge', harrass: 'harass', independant: 'independent', judgement: 'judgment',
  liason: 'liaison', millenium: 'millennium', neccessary: 'necessary', noticable: 'noticeable', occassion: 'occasion', persistant: 'persistent', posession: 'possession',
  prefered: 'preferred', priviledge: 'privilege', recomend: 'recommend', refered: 'referred', relevent: 'relevant', succesful: 'successful', supercede: 'supersede',
  tommorow: 'tomorrow', tommorrow: 'tomorrow', truely: 'truly', wierd: 'weird', irregardless: 'regardless', parliment: 'parliament', minster: 'minister (check)',
  commitee: 'committee', comittee: 'committee', buisness: 'business', begining: 'beginning', resturant: 'restaurant', strenght: 'strength', lenght: 'length',
};
const EN_PHRASE: [RegExp, string][] = [
  [/\b(could|should|would|must|might) of\b/gi, '$1 have'],
  [/\bin regards to\b/gi, 'regarding / with regard to'],
  [/\beach and every\b/gi, 'each (or every)'],
  [/\bclose proximity\b/gi, 'near / close to'],
  [/\bfuture plans\b/gi, 'plans'],
  [/\bpast history\b/gi, 'history'],
  [/\bend result\b/gi, 'result'],
];

const excerpt = (s: string, i: number, len: number) => `${i > 20 ? '…' : ''}${s.slice(Math.max(0, i - 20), i + len + 20).trim()}${i + len + 20 < s.length ? '…' : ''}`;

export function sentences(text: string, language: 'en' | 'hi'): string[] {
  const re = language === 'hi' ? /(?<=[।!?|])\s+/u : /(?<=[.!?])["”’]?\s+(?=["“‘(]?[\p{Lu}\p{N}])/u;
  return text.split(/\n+/).flatMap((p) => p.split(re)).map((s) => s.trim()).filter((s) => s.length > 1);
}

/** Grammar and style checks for a headline and story text. */
export function grammar(language: 'en' | 'hi', headline: string, text: string): WritingIssue[] {
  const out: WritingIssue[] = [];
  const push = (i: WritingIssue) => out.length < 60 && !out.some((o) => o.kind === i.kind && o.excerpt === i.excerpt) && out.push(i);
  const scan = (s: string, re: RegExp, f: (m: RegExpExecArray) => WritingIssue | null) => {
    re.lastIndex = 0;
    let guard = 0;
    for (let m = re.exec(s); m && guard < 500; m = re.exec(s), guard++) {
      const at = m.index + m[0].length;
      const r = f(m);
      if (r) push(r);
      if (!re.global) break;
      re.lastIndex = Math.max(at, m.index + 1); // always move forward, whatever f() did
    }
  };
  for (const [where, s] of [['headline', headline], ['text', text]] as const) {
    // Repeated words: "the the", "में में"
    scan(s, /(?<![\p{L}\p{M}])([\p{L}\p{M}]+)\s+\1(?![\p{L}\p{M}])/giu, (m) => (/^(that|had|is)$/i.test(m[1]!) ? null : { kind: 'repeat', message: `“${m[1]}” is repeated.`, excerpt: excerpt(s, m.index, m[0].length), suggestion: m[1] }));
    scan(s, / {2,}/g, (m) => ({ kind: 'spacing', message: 'More than one space.', excerpt: excerpt(s, m.index, m[0].length), suggestion: ' ' }));
    scan(s, /\s+([,;:!?])(?!\S*\d)/g, (m) => ({ kind: 'spacing', message: `No space before “${m[1]}”.`, excerpt: excerpt(s, m.index, m[0].length), suggestion: m[1] }));
    scan(s, /([!?,;]){2,}|(?<!\.)\.\.(?!\.)/g, (m) => ({ kind: 'punctuation', message: 'Doubled punctuation.', excerpt: excerpt(s, m.index, m[0].length) }));
    for (const [open, close, name] of [['(', ')', 'brackets'], ['“', '”', 'quotation marks']] as const) {
      const a = s.split(open).length - 1;
      const b = s.split(close).length - 1;
      if (a !== b) push({ kind: 'punctuation', message: `Unbalanced ${name} in the ${where} (${a} opening, ${b} closing).`, excerpt: '' });
    }
    if ((s.match(/"/g) ?? []).length % 2) push({ kind: 'punctuation', message: `An unmatched straight quotation mark (") in the ${where}.`, excerpt: '' });
  }
  if (language === 'en') {
    scan(text, /[,;:](?=[A-Za-z])/g, (m) => ({ kind: 'spacing', message: `Add a space after “${text[m.index]}”.`, excerpt: excerpt(text, m.index, 2) }));
    scan(text, /(?<=[a-z]{2})\.(?=[A-Z][a-z])/g, (m) => ({ kind: 'spacing', message: 'Add a space after the full stop.', excerpt: excerpt(text, m.index, 2) }));
    // A sentence (or paragraph) that starts with a small letter; abbreviations like "e.g." are skipped.
    scan(text, /(?:^|\n|(?<!\b(?:e\.g|i\.e|etc|vs|approx|incl|no|Mr|Mrs|Ms|Dr|St|Rs))[.!?]["”’]?\s+)([a-z][a-z]*)/g, (m) =>
      /^(iPhone|eBay|e|i)$/.test(m[1]!) ? null : { kind: 'capital', message: 'Sentence starts with a small letter.', excerpt: excerpt(text, m.index, m[0].length + 20) },
    );
    for (const s of sentences(text, 'en')) {
      const words = s.split(/\s+/).length;
      if (words > 40) push({ kind: 'length', message: `Long sentence (${words} words). Consider splitting it.`, excerpt: `${s.slice(0, 70)}…` });
    }
    scan(`${headline}\n${text}`, /\b[A-Za-z]+\b/g, (m) => {
      const fix = EN_FIX[m[0].toLowerCase()];
      return fix ? { kind: 'spelling', message: `Check the spelling of “${m[0]}”.`, excerpt: excerpt(`${headline}\n${text}`, m.index, m[0].length), suggestion: fix } : null;
    });
    for (const [re, fix] of EN_PHRASE) {
      // A separate non-global copy for the suggestion: replacing with the scanning regex would
      // reset its position and loop forever.
      const one = new RegExp(re.source, 'i');
      scan(text, re, (m) => ({ kind: 'style', message: `“${m[0]}”: consider “${m[0].replace(one, fix)}”.`, excerpt: excerpt(text, m.index, m[0].length), suggestion: m[0].replace(one, fix) }));
    }
    if (/\.\s*$/.test(headline.trim())) push({ kind: 'style', message: 'Headlines do not end with a full stop.', excerpt: headline, suggestion: headline.trim().replace(/\.$/, '') });
    if (headline.length > 12 && headline === headline.toUpperCase() && /[A-Z]/.test(headline)) push({ kind: 'style', message: 'Headline is in capitals; the design sets capitals where needed.', excerpt: headline });
  } else {
    scan(text, /\s+।/g, (m) => ({ kind: 'spacing', message: 'पूर्ण विराम (।) से पहले स्पेस न दें।', excerpt: excerpt(text, m.index, m[0].length), suggestion: '।' }));
    scan(text, /।(?=[\p{L}\p{M}])/gu, (m) => ({ kind: 'spacing', message: 'पूर्ण विराम (।) के बाद स्पेस दें।', excerpt: excerpt(text, m.index, 2) }));
    scan(text, /[ऀ-ॿ]\.(?=\s|$)/g, (m) => ({ kind: 'punctuation', message: 'हिंदी वाक्य के अंत में "." के स्थान पर "।" लगाएँ।', excerpt: excerpt(text, m.index, 2), suggestion: '।' }));
    for (const s of sentences(text, 'hi')) {
      const words = s.split(/\s+/).length;
      if (words > 45) push({ kind: 'length', message: `लंबा वाक्य (${words} शब्द)। इसे छोटा करने पर विचार करें।`, excerpt: `${s.slice(0, 70)}…` });
    }
    if (/[।.]\s*$/.test(headline.trim())) push({ kind: 'style', message: 'शीर्षक के अंत में विराम चिह्न न लगाएँ।', excerpt: headline, suggestion: headline.trim().replace(/[।.]$/, '') });
  }
  return out;
}

/**
 * Extractive summary: the story's own most informative sentences, in their original order.
 * Nothing is reworded, so no fact, name or number can be invented.
 */
export function summarise(language: 'en' | 'hi', text: string, count = 2) {
  const all = sentences(text, language);
  if (all.length <= count) return all;
  const freq = new Map<string, number>();
  for (const t of tokens(text)) freq.set(t, (freq.get(t) ?? 0) + 1);
  const scored = all.map((s, i) => {
    const tk = tokens(s);
    const score = tk.reduce((n, t) => n + (freq.get(t) ?? 0), 0) / Math.max(4, Math.sqrt(tk.length || 1)) + (i === 0 ? 2.5 : i === 1 ? 0.8 : 0);
    return { s, i, score: tk.length < 4 ? 0 : score };
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, count).sort((a, b) => a.i - b.i).map((x) => x.s);
}

const cut = (s: string, max: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const c = t.slice(0, max - 1);
  return `${c.slice(0, Math.max(c.lastIndexOf(' '), max * 0.6))}…`;
};

export interface SeoInput {
  language: 'en' | 'hi';
  headline: string;
  summary?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  slug?: string | null;
  text: string;
  hasImage?: boolean;
  imageAlt?: string | null;
  tagCount?: number;
}

/** Search-engine checks with concrete suggestions. */
export function seo(i: SeoInput) {
  const title = (i.seoTitle || i.headline).trim();
  const desc = (i.seoDescription || i.summary || '').trim();
  const words = i.text.split(/\s+/).filter(Boolean).length;
  const freq = new Map<string, number>();
  for (const t of tokens(`${i.headline} ${i.headline} ${i.text}`)) freq.set(t, (freq.get(t) ?? 0) + 1);
  const keywords = [...freq.entries()].filter(([w]) => w.length > 2 && !/^\d+$/.test(w)).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([w]) => w);
  const firstPara = i.text.split(/\n+/)[0]?.toLowerCase() ?? '';
  const checks: { ok: boolean; label: string; advice?: string }[] = [
    { ok: title.length >= 30 && title.length <= 65, label: `Search title is ${title.length} characters`, advice: 'Aim for 30–65 characters so it is not cut off in search results.' },
    { ok: desc.length >= 70 && desc.length <= 160, label: desc ? `Description is ${desc.length} characters` : 'No search description or summary', advice: 'Aim for 70–160 characters that say what the story is about.' },
    { ok: words >= 150, label: `Story has ${words} words`, advice: 'Very short stories rank poorly; 150+ words is better.' },
    { ok: keywords.slice(0, 2).some((k) => firstPara.includes(k)), label: 'Main topic appears in the first paragraph', advice: `Mention “${keywords[0] ?? ''}” early in the story.` },
    { ok: !i.hasImage || Boolean(i.imageAlt && i.imageAlt.trim().length >= 8), label: i.hasImage ? 'Main photo has descriptive alt text' : 'No main photo', advice: i.hasImage ? 'Describe the photo in the alt text (also helps blind readers).' : 'Stories with a photo get more clicks from search and social media.' },
    { ok: (i.tagCount ?? 0) >= 2, label: `${i.tagCount ?? 0} topic tag(s)`, advice: 'Add 2–5 topic tags so the story appears on topic pages.' },
    { ok: !i.slug || i.slug.length <= 80, label: 'Web address length', advice: 'Keep the web address under 80 characters.' },
  ];
  const lead = summarise(i.language, i.text, 2).join(' ');
  return {
    score: Math.round((checks.filter((c) => c.ok).length / checks.length) * 100),
    checks: checks.map((c) => ({ ok: c.ok, label: c.label, advice: c.ok ? undefined : c.advice })),
    suggestions: { seoTitle: cut(i.headline, 65), seoDescription: cut(i.summary?.trim() || lead, 158), keywords },
    method: 'Built-in checks (no AI service).',
  };
}
