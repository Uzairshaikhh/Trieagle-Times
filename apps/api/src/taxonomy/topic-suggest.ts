import { unshout } from '@trieagle/shared';

/**
 * Names that run through several stories — brands, companies, cases, bills, agencies — found in
 * the stories' own text. Each becomes a suggested topic page ("Bajaj Finance", "Simpleenergy",
 * "Trade Marks Amendment Bill"). Nothing is created until an editor picks one.
 */
const GENERIC = new Set(
  ('the a an in on at he she it they this that these those his her its our we i you mr ms mrs dr shri smt sri justice police court courts high supreme ' +
    'india indian government state central union act section sections bill rs crore lakh fir ipr ceo ltd pvt limited private company inc co news times trieagle ' +
    'monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december ' +
    'delhi new mumbai maharashtra uttar pradesh bengaluru bangalore chennai kolkata hyderabad pune gujarat rajasthan karnataka tamil nadu kerala bihar punjab haryana ' +
    'madhya west bengal telangana andhra assam odisha jharkhand goa noida gurugram thane lucknow ahmedabad jaipur indore nagpur bhopal patna ' +
    'however meanwhile according after before while when where what why how also but and or if as by for from with into of to ' +
    'navi greater ors anr cs comm vs v no nos ltd. pvt. bench centre department directorate commissioner tribunal sabha lok rajya authority authorities ministry office station') .split(' '),
);
const LINK = new Set(['of', 'and', '&', 'for', 'the', 'de']);
/** Courts, police and tribunals hear many cases; they are not a case themselves. */
const INSTITUTION = /(court|courts|police|tribunal|bench|commission|ministry|department|(^|\s)hc)$|(^|\s)(nclt|nclat)(\s|$)/;
/** A name ending in one of these is a fragment of a longer one. */
const ADJECTIVE = /(^|\s)(high|supreme|district|sessions|federal|central|national|united|red|east|west|north|south|new|great)$/;
/** Named laws and bills are topics even when every word is an ordinary one ("Trade Marks Act"). */
const NAMED = /\b(act|bill|rules|amendment|code|policy|scheme|regulations)$/i;

export interface TopicDoc { id: string; headline: string; text: string }
export interface TopicSuggestion { name: string; ids: string[] }

export function suggestTopics(docs: TopicDoc[], opts: { exclude?: Set<string>; max?: number } = {}): TopicSuggestion[] {
  const found = new Map<string, { name: Map<string, number>; ids: Set<string> }>();
  const cap = Math.max(6, Math.round(docs.length * 0.05)); // more common than this = too general for a topic
  // How often each word is written in lower case: ordinary words ("market", "counterfeit") are,
  // names ("Bajaj", "Simpleenergy") almost never are.
  const lower = new Map<string, number>();
  const upper = new Map<string, number>();
  for (const d of docs)
    for (const w of d.text.match(/[\p{L}][\p{L}'’-]*/gu) ?? []) {
      const k = w.toLowerCase();
      if (w === k) lower.set(k, (lower.get(k) ?? 0) + 1);
      else upper.set(k, (upper.get(k) ?? 0) + 1);
    }
  const proper = (w: string) => {
    const k = w.toLowerCase().replace(/[.’']+$/, '');
    const lo = lower.get(k) ?? 0;
    return !GENERIC.has(k) && lo <= ((upper.get(k) ?? 0) + lo) * 0.1;
  };
  for (const d of docs) {
    // Story text only: title-case headlines capitalise every word. A CAPITALS headline is put in normal case first.
    const text = `${unshout(d.headline, d.text) === d.headline ? '' : unshout(d.headline, d.text)}.\n${d.text}`;
    const seen = new Set<string>();
    for (const sentence of text.split(/(?<=[.!?:;])\s+|\n+/)) {
      const words = sentence.match(/[\p{L}\p{N}][\p{L}\p{N}&'’.-]*/gu) ?? [];
      let run: string[] = [];
      const flush = () => {
        while (run.length && LINK.has(run[run.length - 1]!.toLowerCase())) run.pop();
        while (run.length && LINK.has(run[0]!.toLowerCase())) run.shift();
        for (let len = Math.min(4, run.length); len >= 1; len--)
          for (let i = 0; i + len <= run.length; i++) {
            const parts = run.slice(i, i + len);
            if (LINK.has(parts[0]!.toLowerCase()) || LINK.has(parts[len - 1]!.toLowerCase())) continue;
            if (parts.every((p) => GENERIC.has(p.toLowerCase().replace(/[.’']/g, '')))) continue;
            if (len === 1 && (GENERIC.has(parts[0]!.toLowerCase()) || parts[0]!.length < 3 || /^\d/.test(parts[0]!))) continue;
            const name = parts.join(' ').replace(/[.’']+$/, '');
            if (!parts.some(proper) && !(len >= 2 && NAMED.test(name))) continue;
            const key = name.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            const e = found.get(key) ?? { name: new Map(), ids: new Set() };
            e.name.set(name, (e.name.get(name) ?? 0) + 1);
            e.ids.add(d.id);
            found.set(key, e);
          }
        run = [];
      };
      words.forEach((w, i) => {
        const isCap = /^\p{Lu}/u.test(w) && !(i === 0 && GENERIC.has(w.toLowerCase()));
        if (isCap || (run.length && LINK.has(w.toLowerCase()))) run.push(w);
        else flush();
      });
      flush();
    }
  }
  // A case or brand is what the stories are about, so it is in their headlines: at least two.
  const heads = new Map(docs.map((d) => [d.id, d.headline.toLowerCase()]));
  const inHead = (key: string, id: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(heads.get(id) ?? '');
  let list = [...found.entries()]
    .filter(([key, e]) => e.ids.size >= 2 && e.ids.size <= cap && !opts.exclude?.has(key) && !INSTITUTION.test(key))
    .map(([key, e]) => ({ key, name: [...e.name.entries()].sort((a, b) => b[1] - a[1])[0]![0], ids: [...e.ids], heads: [...e.ids].filter((id) => inHead(key, id)).length }))
    .filter((x) => x.heads >= 2)
    // Fragments: "Madras" / "Madras High" are part of "Madras High Court"; "Red", "Federal" of longer names.
    .filter((x) => !ADJECTIVE.test(x.key) && !(x.key.length <= 3 && x.name !== x.name.toUpperCase()))
    .filter((x) => ![...found.entries()].some(([k, e]) => k !== x.key && INSTITUTION.test(k) && k.includes(x.key) && [...e.ids].filter((id) => x.ids.includes(id)).length >= x.ids.length * 0.6))
    .sort((a, b) => b.heads - a.heads || b.ids.length - a.ids.length)
    .map(({ name, ids }) => ({ name, ids }));
  // A shorter name covering exactly the same stories as a longer one adds nothing ("Bajaj" vs "Bajaj Finance").
  const sig = (x: TopicSuggestion) => [...x.ids].sort().join(',');
  list = list.filter((x) => !list.some((y) => y !== x && y.name.length > x.name.length && y.name.toLowerCase().includes(x.name.toLowerCase()) && sig(y) === sig(x)));
  return list.slice(0, opts.max ?? 40);
}
