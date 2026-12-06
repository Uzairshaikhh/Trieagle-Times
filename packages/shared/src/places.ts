/**
 * Indian states / union territories and major cities, in English and Hindi, used to file stories and
 * videos automatically under State → <state> and City → <city> (in addition to their own section).
 *
 * Matching is deliberately conservative:
 *  - English names match only as whole words written Capitalised or IN CAPITALS (datelines).
 *  - Hindi names match only as whole words; nukta differences are ignored.
 *  - Hindi names that are also everyday words are left out (गया "went", सूरत "face", कोटा "quota").
 *  - Names inside well-known other names are ignored first (Punjab National Bank, Bay of Bengal, IPL teams…).
 *  - Longer names win: "Navi Mumbai" is not also "Mumbai"; "Jammu and Kashmir" is not also "Jammu".
 */

export interface Place {
  slug: string;
  en: string;
  hi: string;
  /** Extra spellings (English or Hindi) that mean the same place. */
  aliases?: string[];
}
export interface City extends Place {
  state: string;
}

export const STATES: Place[] = [
  { slug: 'andhra-pradesh', en: 'Andhra Pradesh', hi: 'आंध्र प्रदेश' },
  { slug: 'arunachal-pradesh', en: 'Arunachal Pradesh', hi: 'अरुणाचल प्रदेश' },
  { slug: 'assam', en: 'Assam', hi: 'असम' },
  { slug: 'bihar', en: 'Bihar', hi: 'बिहार' },
  { slug: 'chhattisgarh', en: 'Chhattisgarh', hi: 'छत्तीसगढ़' },
  { slug: 'goa', en: 'Goa', hi: 'गोवा' },
  { slug: 'gujarat', en: 'Gujarat', hi: 'गुजरात' },
  { slug: 'haryana', en: 'Haryana', hi: 'हरियाणा' },
  { slug: 'himachal-pradesh', en: 'Himachal Pradesh', hi: 'हिमाचल प्रदेश', aliases: ['Himachal', 'हिमाचल'] },
  { slug: 'jharkhand', en: 'Jharkhand', hi: 'झारखंड', aliases: ['झारखण्ड'] },
  { slug: 'karnataka', en: 'Karnataka', hi: 'कर्नाटक' },
  { slug: 'kerala', en: 'Kerala', hi: 'केरल' },
  { slug: 'madhya-pradesh', en: 'Madhya Pradesh', hi: 'मध्य प्रदेश' },
  { slug: 'maharashtra', en: 'Maharashtra', hi: 'महाराष्ट्र' },
  { slug: 'manipur', en: 'Manipur', hi: 'मणिपुर' },
  { slug: 'meghalaya', en: 'Meghalaya', hi: 'मेघालय' },
  { slug: 'mizoram', en: 'Mizoram', hi: 'मिजोरम' },
  { slug: 'nagaland', en: 'Nagaland', hi: 'नगालैंड', aliases: ['नागालैंड'] },
  { slug: 'odisha', en: 'Odisha', hi: 'ओडिशा', aliases: ['Orissa', 'उड़ीसा'] },
  { slug: 'punjab', en: 'Punjab', hi: 'पंजाब' },
  { slug: 'rajasthan', en: 'Rajasthan', hi: 'राजस्थान' },
  { slug: 'sikkim', en: 'Sikkim', hi: 'सिक्किम' },
  { slug: 'tamil-nadu', en: 'Tamil Nadu', hi: 'तमिलनाडु', aliases: ['तमिल नाडु'] },
  { slug: 'telangana', en: 'Telangana', hi: 'तेलंगाना' },
  { slug: 'tripura', en: 'Tripura', hi: 'त्रिपुरा' },
  { slug: 'uttar-pradesh', en: 'Uttar Pradesh', hi: 'उत्तर प्रदेश' },
  { slug: 'uttarakhand', en: 'Uttarakhand', hi: 'उत्तराखंड', aliases: ['उत्तराखण्ड'] },
  { slug: 'west-bengal', en: 'West Bengal', hi: 'पश्चिम बंगाल', aliases: ['Bengal', 'बंगाल'] },
  // Union territories
  { slug: 'andaman-nicobar', en: 'Andaman and Nicobar', hi: 'अंडमान और निकोबार', aliases: ['Andaman & Nicobar', 'Andaman', 'अंडमान'] },
  { slug: 'chandigarh', en: 'Chandigarh', hi: 'चंडीगढ़' },
  { slug: 'dadra-nagar-haveli-daman-diu', en: 'Dadra and Nagar Haveli and Daman and Diu', hi: 'दादरा और नगर हवेली और दमन और दीव', aliases: ['Dadra and Nagar Haveli', 'Daman and Diu', 'दादरा और नगर हवेली', 'दमन और दीव'] },
  { slug: 'delhi', en: 'Delhi', hi: 'दिल्ली', aliases: ['New Delhi', 'नई दिल्ली'] },
  { slug: 'jammu-kashmir', en: 'Jammu and Kashmir', hi: 'जम्मू-कश्मीर', aliases: ['Jammu & Kashmir', 'J&K', 'Kashmir', 'जम्मू और कश्मीर', 'जम्मू कश्मीर', 'कश्मीर'] },
  { slug: 'ladakh', en: 'Ladakh', hi: 'लद्दाख' },
  { slug: 'lakshadweep', en: 'Lakshadweep', hi: 'लक्षद्वीप' },
  { slug: 'puducherry', en: 'Puducherry', hi: 'पुडुचेरी', aliases: ['Pondicherry'] },
];

export const CITIES: City[] = [
  { slug: 'mumbai', en: 'Mumbai', hi: 'मुंबई', state: 'maharashtra', aliases: ['Bombay', 'मुम्बई'] },
  { slug: 'navi-mumbai', en: 'Navi Mumbai', hi: 'नवी मुंबई', state: 'maharashtra' },
  { slug: 'thane', en: 'Thane', hi: 'ठाणे', state: 'maharashtra' },
  { slug: 'pune', en: 'Pune', hi: 'पुणे', state: 'maharashtra' },
  { slug: 'nagpur', en: 'Nagpur', hi: 'नागपुर', state: 'maharashtra' },
  { slug: 'nashik', en: 'Nashik', hi: 'नाशिक', state: 'maharashtra', aliases: ['Nasik'] },
  { slug: 'chhatrapati-sambhajinagar', en: 'Chhatrapati Sambhajinagar', hi: 'छत्रपति संभाजीनगर', state: 'maharashtra', aliases: ['Sambhajinagar', 'संभाजीनगर'] },
  { slug: 'kolhapur', en: 'Kolhapur', hi: 'कोल्हापुर', state: 'maharashtra' },
  { slug: 'solapur', en: 'Solapur', hi: 'सोलापुर', state: 'maharashtra' },
  { slug: 'delhi', en: 'Delhi', hi: 'दिल्ली', state: 'delhi', aliases: ['New Delhi', 'नई दिल्ली'] },
  { slug: 'noida', en: 'Noida', hi: 'नोएडा', state: 'uttar-pradesh' },
  { slug: 'ghaziabad', en: 'Ghaziabad', hi: 'गाजियाबाद', state: 'uttar-pradesh' },
  { slug: 'gurugram', en: 'Gurugram', hi: 'गुरुग्राम', state: 'haryana', aliases: ['Gurgaon', 'गुड़गांव'] },
  { slug: 'faridabad', en: 'Faridabad', hi: 'फरीदाबाद', state: 'haryana' },
  { slug: 'lucknow', en: 'Lucknow', hi: 'लखनऊ', state: 'uttar-pradesh' },
  { slug: 'kanpur', en: 'Kanpur', hi: 'कानपुर', state: 'uttar-pradesh' },
  { slug: 'varanasi', en: 'Varanasi', hi: 'वाराणसी', state: 'uttar-pradesh', aliases: ['Banaras', 'Benaras', 'बनारस'] },
  { slug: 'prayagraj', en: 'Prayagraj', hi: 'प्रयागराज', state: 'uttar-pradesh', aliases: ['Allahabad', 'इलाहाबाद'] },
  { slug: 'agra', en: 'Agra', hi: 'आगरा', state: 'uttar-pradesh' },
  { slug: 'meerut', en: 'Meerut', hi: 'मेरठ', state: 'uttar-pradesh' },
  { slug: 'ayodhya', en: 'Ayodhya', hi: 'अयोध्या', state: 'uttar-pradesh' },
  { slug: 'gorakhpur', en: 'Gorakhpur', hi: 'गोरखपुर', state: 'uttar-pradesh' },
  { slug: 'bareilly', en: 'Bareilly', hi: 'बरेली', state: 'uttar-pradesh' },
  { slug: 'aligarh', en: 'Aligarh', hi: 'अलीगढ़', state: 'uttar-pradesh' },
  { slug: 'mathura', en: 'Mathura', hi: 'मथुरा', state: 'uttar-pradesh' },
  { slug: 'jaipur', en: 'Jaipur', hi: 'जयपुर', state: 'rajasthan' },
  { slug: 'jodhpur', en: 'Jodhpur', hi: 'जोधपुर', state: 'rajasthan' },
  { slug: 'udaipur', en: 'Udaipur', hi: 'उदयपुर', state: 'rajasthan' },
  { slug: 'kota', en: 'Kota', hi: 'कोटा', state: 'rajasthan' },
  { slug: 'ajmer', en: 'Ajmer', hi: 'अजमेर', state: 'rajasthan' },
  { slug: 'bikaner', en: 'Bikaner', hi: 'बीकानेर', state: 'rajasthan' },
  { slug: 'ahmedabad', en: 'Ahmedabad', hi: 'अहमदाबाद', state: 'gujarat' },
  { slug: 'surat', en: 'Surat', hi: 'सूरत', state: 'gujarat' },
  { slug: 'vadodara', en: 'Vadodara', hi: 'वडोदरा', state: 'gujarat', aliases: ['Baroda'] },
  { slug: 'rajkot', en: 'Rajkot', hi: 'राजकोट', state: 'gujarat' },
  { slug: 'gandhinagar', en: 'Gandhinagar', hi: 'गांधीनगर', state: 'gujarat' },
  { slug: 'bhopal', en: 'Bhopal', hi: 'भोपाल', state: 'madhya-pradesh' },
  { slug: 'indore', en: 'Indore', hi: 'इंदौर', state: 'madhya-pradesh' },
  { slug: 'gwalior', en: 'Gwalior', hi: 'ग्वालियर', state: 'madhya-pradesh' },
  { slug: 'jabalpur', en: 'Jabalpur', hi: 'जबलपुर', state: 'madhya-pradesh' },
  { slug: 'ujjain', en: 'Ujjain', hi: 'उज्जैन', state: 'madhya-pradesh' },
  { slug: 'patna', en: 'Patna', hi: 'पटना', state: 'bihar' },
  { slug: 'gaya', en: 'Gaya', hi: 'गया', state: 'bihar' },
  { slug: 'muzaffarpur', en: 'Muzaffarpur', hi: 'मुजफ्फरपुर', state: 'bihar' },
  { slug: 'bhagalpur', en: 'Bhagalpur', hi: 'भागलपुर', state: 'bihar' },
  { slug: 'ranchi', en: 'Ranchi', hi: 'रांची', state: 'jharkhand' },
  { slug: 'jamshedpur', en: 'Jamshedpur', hi: 'जमशेदपुर', state: 'jharkhand' },
  { slug: 'dhanbad', en: 'Dhanbad', hi: 'धनबाद', state: 'jharkhand' },
  { slug: 'kolkata', en: 'Kolkata', hi: 'कोलकाता', state: 'west-bengal', aliases: ['Calcutta'] },
  { slug: 'howrah', en: 'Howrah', hi: 'हावड़ा', state: 'west-bengal' },
  { slug: 'siliguri', en: 'Siliguri', hi: 'सिलीगुड़ी', state: 'west-bengal' },
  { slug: 'bengaluru', en: 'Bengaluru', hi: 'बेंगलुरु', state: 'karnataka', aliases: ['Bangalore', 'बेंगलूरु', 'बंगलूरु', 'बेंगलुरू'] },
  { slug: 'mysuru', en: 'Mysuru', hi: 'मैसूरु', state: 'karnataka', aliases: ['Mysore', 'मैसूर'] },
  { slug: 'mangaluru', en: 'Mangaluru', hi: 'मंगलुरु', state: 'karnataka', aliases: ['Mangalore'] },
  { slug: 'hubballi', en: 'Hubballi', hi: 'हुबली', state: 'karnataka', aliases: ['Hubli'] },
  { slug: 'chennai', en: 'Chennai', hi: 'चेन्नई', state: 'tamil-nadu', aliases: ['Madras'] },
  { slug: 'coimbatore', en: 'Coimbatore', hi: 'कोयंबटूर', state: 'tamil-nadu' },
  { slug: 'madurai', en: 'Madurai', hi: 'मदुरै', state: 'tamil-nadu' },
  { slug: 'hyderabad', en: 'Hyderabad', hi: 'हैदराबाद', state: 'telangana' },
  { slug: 'warangal', en: 'Warangal', hi: 'वारंगल', state: 'telangana' },
  { slug: 'visakhapatnam', en: 'Visakhapatnam', hi: 'विशाखापत्तनम', state: 'andhra-pradesh', aliases: ['Vizag'] },
  { slug: 'vijayawada', en: 'Vijayawada', hi: 'विजयवाड़ा', state: 'andhra-pradesh' },
  { slug: 'amaravati', en: 'Amaravati', hi: 'अमरावती', state: 'andhra-pradesh' },
  { slug: 'tirupati', en: 'Tirupati', hi: 'तिरुपति', state: 'andhra-pradesh' },
  { slug: 'thiruvananthapuram', en: 'Thiruvananthapuram', hi: 'तिरुवनंतपुरम', state: 'kerala', aliases: ['Trivandrum'] },
  { slug: 'kochi', en: 'Kochi', hi: 'कोच्चि', state: 'kerala', aliases: ['Cochin'] },
  { slug: 'kozhikode', en: 'Kozhikode', hi: 'कोझिकोड', state: 'kerala', aliases: ['Calicut'] },
  { slug: 'bhubaneswar', en: 'Bhubaneswar', hi: 'भुवनेश्वर', state: 'odisha' },
  { slug: 'cuttack', en: 'Cuttack', hi: 'कटक', state: 'odisha' },
  { slug: 'guwahati', en: 'Guwahati', hi: 'गुवाहाटी', state: 'assam' },
  { slug: 'shillong', en: 'Shillong', hi: 'शिलांग', state: 'meghalaya' },
  { slug: 'imphal', en: 'Imphal', hi: 'इंफाल', state: 'manipur' },
  { slug: 'agartala', en: 'Agartala', hi: 'अगरतला', state: 'tripura' },
  { slug: 'aizawl', en: 'Aizawl', hi: 'आइजोल', state: 'mizoram' },
  { slug: 'kohima', en: 'Kohima', hi: 'कोहिमा', state: 'nagaland' },
  { slug: 'itanagar', en: 'Itanagar', hi: 'ईटानगर', state: 'arunachal-pradesh' },
  { slug: 'gangtok', en: 'Gangtok', hi: 'गंगटोक', state: 'sikkim' },
  { slug: 'dehradun', en: 'Dehradun', hi: 'देहरादून', state: 'uttarakhand' },
  { slug: 'haridwar', en: 'Haridwar', hi: 'हरिद्वार', state: 'uttarakhand' },
  { slug: 'rishikesh', en: 'Rishikesh', hi: 'ऋषिकेश', state: 'uttarakhand' },
  { slug: 'shimla', en: 'Shimla', hi: 'शिमला', state: 'himachal-pradesh' },
  { slug: 'chandigarh', en: 'Chandigarh', hi: 'चंडीगढ़', state: 'chandigarh' },
  { slug: 'ludhiana', en: 'Ludhiana', hi: 'लुधियाना', state: 'punjab' },
  { slug: 'amritsar', en: 'Amritsar', hi: 'अमृतसर', state: 'punjab' },
  { slug: 'jalandhar', en: 'Jalandhar', hi: 'जालंधर', state: 'punjab' },
  { slug: 'srinagar', en: 'Srinagar', hi: 'श्रीनगर', state: 'jammu-kashmir' },
  { slug: 'jammu', en: 'Jammu', hi: 'जम्मू', state: 'jammu-kashmir' },
  { slug: 'leh', en: 'Leh', hi: 'लेह', state: 'ladakh' },
  { slug: 'panaji', en: 'Panaji', hi: 'पणजी', state: 'goa', aliases: ['Panjim'] },
  { slug: 'raipur', en: 'Raipur', hi: 'रायपुर', state: 'chhattisgarh' },
  { slug: 'bilaspur', en: 'Bilaspur', hi: 'बिलासपुर', state: 'chhattisgarh' },
  { slug: 'port-blair', en: 'Port Blair', hi: 'पोर्ट ब्लेयर', state: 'andaman-nicobar' },
];

/** Hindi spellings that are also ordinary Hindi words: never matched (the English name still is). */
const HINDI_NOT_MATCHED = new Set(['गया', 'सूरत', 'कोटा']);

/** Other names that contain a place name but are not about that place. Removed before matching. */
const NOT_PLACES = [
  'Punjab National Bank', 'PNB', 'Bank of Maharashtra', 'Bay of Bengal', 'Andhra Bank', 'Kerala Blasters',
  'Mumbai Indians', 'Chennai Super Kings', 'Delhi Capitals', 'Rajasthan Royals', 'Kolkata Knight Riders', 'Gujarat Titans',
  'Lucknow Super Giants', 'Punjab Kings', 'Sunrisers Hyderabad', 'Royal Challengers Bengaluru', 'Royal Challengers Bangalore',
  'Madras Cafe', 'Bombay Dyeing', 'Bombay Stock Exchange', 'Delhi Belly', 'Bengal tiger', 'Bengal Tiger',
  'पंजाब नेशनल बैंक', 'बंगाल की खाड़ी', 'बैंक ऑफ महाराष्ट्र', 'मुंबई इंडियंस', 'चेन्नई सुपर किंग्स', 'दिल्ली कैपिटल्स',
  'राजस्थान रॉयल्स', 'कोलकाता नाइट राइडर्स', 'गुजरात टाइटंस', 'लखनऊ सुपर जायंट्स', 'पंजाब किंग्स', 'सनराइजर्स हैदराबाद',
];

const NUKTA = /़/g;
const norm = (s: string) => s.normalize('NFC').replace(NUKTA, '');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isHindi = (s: string) => /[ऀ-ॿ]/.test(s);

interface Pattern { keys: string[]; name: string; re: RegExp }
let compiled: Pattern[] | null = null;
function patterns(): Pattern[] {
  if (compiled) return compiled;
  // One pattern per spelling; a spelling can mean a state and a city at once (Delhi, Chandigarh).
  const byName = new Map<string, Set<string>>();
  const add = (key: string, name: string) => {
    if (isHindi(name) && HINDI_NOT_MATCHED.has(name)) return;
    const set = byName.get(name) ?? new Set<string>();
    set.add(key);
    byName.set(name, set);
  };
  for (const s of STATES) for (const n of [s.en, s.hi, ...(s.aliases ?? [])]) add(`state:${s.slug}`, n);
  for (const c of CITIES) for (const n of [c.en, c.hi, ...(c.aliases ?? [])]) add(`city:${c.slug}`, n);
  const out: Pattern[] = [...byName.entries()].map(([name, keys]) => ({
    keys: [...keys],
    name,
    re: isHindi(name)
      ? new RegExp(`(?<![\\p{L}\\p{M}])${esc(norm(name))}(?![\\p{L}\\p{M}])`, 'gu')
      : new RegExp(`(?<![A-Za-z&])(?:${esc(name)}|${esc(name.toUpperCase())})(?![A-Za-z&])`, 'g'),
  }));
  // Longest names first, so "Navi Mumbai" / "Jammu and Kashmir" claim their text before "Mumbai" / "Jammu".
  out.sort((a, b) => b.name.length - a.name.length);
  compiled = out;
  return out;
}

export interface FoundPlaces { states: string[]; cities: string[] }

/**
 * Finds the states and cities a story is about.
 * `lead` (headline, summary, first lines / dateline, video title) counts on a single mention;
 * `body` needs two mentions, so a passing reference doesn't file the story under that place.
 * A city also files the story under its state. At most 4 cities and 4 states (most mentioned first).
 */
export function findPlaces(lead: string, body = ''): FoundPlaces {
  const count = (text: string) => {
    let t = norm(text);
    for (const n of NOT_PLACES) t = t.split(norm(n)).join(' '.repeat(norm(n).length));
    const hits = new Map<string, number>();
    for (const p of patterns()) {
      t = t.replace(p.re, (m) => {
        for (const k of p.keys) hits.set(k, (hits.get(k) ?? 0) + 1);
        return ' '.repeat(m.length); // mask so shorter names inside it don't match again
      });
    }
    return hits;
  };
  // "New Delhi:" at the start of a paragraph is the national desk's dateline, not a story about Delhi.
  const NATIONAL_DATELINE = /(^|\n)[ \t]*(?:New Delhi|NEW DELHI|नई दिल्ली)[ \t]*(?:\([^)\n]{0,40}\))?[ \t]*[:,–—-]/g;
  const inLead = count(lead.replace(NATIONAL_DATELINE, '$1'));
  const inBody = count(body.replace(NATIONAL_DATELINE, '$1'));
  const score = new Map<string, number>();
  for (const [k, n] of inLead) score.set(k, (score.get(k) ?? 0) + 10 * n);
  // Places only in the body need two mentions each, and are ignored when the body lists many places
  // (a fixture list or a nationwide round-up is not local news for each of them).
  const bodyOnly = [...inBody.entries()].filter(([k, n]) => !inLead.has(k) && n >= 2);
  const bodyOnlyCities = bodyOnly.filter(([k]) => k.startsWith('city:')).length;
  const bodyOnlyStates = bodyOnly.filter(([k]) => k.startsWith('state:')).length;
  for (const [k, n] of inBody) {
    if (inLead.has(k)) score.set(k, (score.get(k) ?? 0) + n);
    else if (n >= 2 && bodyOnlyCities <= 2 && bodyOnlyStates <= 2) score.set(k, (score.get(k) ?? 0) + n);
  }
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const cities = ranked.filter((k) => k.startsWith('city:')).map((k) => k.slice(5)).slice(0, 4);
  const states = ranked.filter((k) => k.startsWith('state:')).map((k) => k.slice(6)).slice(0, 3);
  for (const c of cities) {
    const st = CITIES.find((x) => x.slug === c)?.state;
    if (st && !states.includes(st)) states.push(st);
  }
  return { states: states.slice(0, 4), cities };
}
