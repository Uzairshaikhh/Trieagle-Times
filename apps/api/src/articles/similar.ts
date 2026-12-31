/**
 * Finds stories that may already cover the same incident, case or announcement. Runs entirely on
 * this server: TF-IDF over headline + sub-heading + summary + the start of the text, so rare words
 * (names, places, brands, numbers such as "676" or "Simpleenergy") count far more than common ones.
 * Two headlines worded differently about the same raid still score high.
 */
const STOP = new Set(
  ('a an the and or but nor for so yet of to in on at by as is it its be are was were been has have had not no with from into over after before amid than that this these those who whom whose which what when where why how ' +
    'he she they them their his her we our you your i me my us will would can could may might shall should must do does did said says say also more most other such only own same very just about against between during ' +
    'under above up down out off again further then once here there all any both each few some new big top one two three per via vs within without across while including including according reportedly allegedly ' +
    'news report reports reported story stories today year years month months week day days time first last latest').split(' '),
);

export function tokens(text: string): string[] {
  return (text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [])
    .map((w) => w.replace(/['’]s$/, '').replace(/^[-']+|[-']+$/g, ''))
    .filter((w) => w.length >= 3 || /\d/.test(w))
    .filter((w) => !STOP.has(w));
}

export interface SimilarDoc { id: string; headline: string; text: string }
export interface Match { id: string; score: number; shared: string[] }

/** Builds an index once; `match` then scores a query against every document. */
export function buildIndex(docs: SimilarDoc[]) {
  const df = new Map<string, number>();
  const tf = docs.map((d) => {
    const m = new Map<string, number>();
    for (const t of tokens(d.headline)) m.set(t, (m.get(t) ?? 0) + 3); // headline words count triple
    for (const t of tokens(d.text)) m.set(t, (m.get(t) ?? 0) + 1);
    for (const t of m.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return m;
  });
  const n = docs.length + 1;
  const idf = (t: string) => Math.log((n + 1) / ((df.get(t) ?? 0) + 1)) + 1;
  const vec = (m: Map<string, number>) => {
    const v = new Map<string, number>();
    let norm = 0;
    for (const [t, c] of m) {
      const w = (1 + Math.log(c)) * idf(t);
      v.set(t, w);
      norm += w * w;
    }
    return { v, norm: Math.sqrt(norm) || 1 };
  };
  const vecs = tf.map(vec);
  return {
    match(headline: string, text: string, opts: { exclude?: string[]; limit?: number; min?: number } = {}): Match[] {
      const qm = new Map<string, number>();
      for (const t of tokens(headline)) qm.set(t, (qm.get(t) ?? 0) + 3);
      for (const t of tokens(text)) qm.set(t, (qm.get(t) ?? 0) + 1);
      if (!qm.size) return [];
      const q = vec(qm);
      const out: Match[] = [];
      docs.forEach((d, i) => {
        if (opts.exclude?.includes(d.id)) return;
        const dv = vecs[i]!;
        let dot = 0;
        const shared: [string, number][] = [];
        for (const [t, w] of q.v) {
          const x = dv.v.get(t);
          if (x) {
            dot += w * x;
            shared.push([t, w * x]);
          }
        }
        const score = dot / (q.norm * dv.norm);
        if (score >= (opts.min ?? 0.15)) out.push({ id: d.id, score: Math.round(score * 100) / 100, shared: shared.sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t]) => t) });
      });
      return out.sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 3);
    },
  };
}
