/**
 * Category themes: palette and typography for the English and Hindi variants.
 * Hindi styles are adaptations, not translations: Devanagari faces only, no tracking or
 * uppercase, body leading ≥ 1.3, and slightly smaller optical sizes with deeper leading.
 */
import type { LibraryCategory, TemplateCategory, TextStyle } from '../schema.js';

type Font = TextStyle['fontFamily'];
type Style = Partial<TextStyle> & Pick<TextStyle, 'fontFamily' | 'fontWeight' | 'fontSizePt' | 'leadingPt'>;
const st = (s: Style): TextStyle => ({ italic: false, trackingEm: 0, align: 'left', transform: 'none', color: 'ink', paragraphSpacePt: 0, firstLineIndentEm: 0, dropCapLines: 0, ...s });

/** Lead headlines may shrink to two lines at this size, so a normal-length headline always has room. */
const LEAD_MIN_PT = 28;

export interface Theme {
  palette: Record<string, string>;
  en: Record<string, TextStyle>;
  hi: Record<string, TextStyle>;
  /** Headline sizes used to size headline modules (pt, mid-range). */
  leadPt: number;
  headPt: number;
  smallPt: number;
  description: string;
}

interface ThemeSpec {
  palette: Record<string, string>;
  enHead: { family: Font; weight: number; italicOpinion?: boolean };
  enBody: Font;
  enSans: Font;
  hiHead: { family: Font; weight: number };
  hiBody: Font;
  hiSans: Font;
  lead: [number, number]; // fit range for lead
  head: [number, number];
  body: number; // body size pt (EN)
  bodyLeading: number; // ratio (EN)
  justify: boolean;
  kickerUpper: boolean;
  sectionUpper: boolean;
  description: string;
}

const P = (ink: string, accent: string, navy: string, tint: string, rule = '#BDB8AD', muted = '#5E5E5E', paper = '#FFFFFF') => ({ ink, muted, accent, navy, rule, tint, paper });

function make(t: ThemeSpec): Theme {
  const lead = (t.lead[0] + t.lead[1]) / 2;
  const head = (t.head[0] + t.head[1]) / 2;
  const small = Math.round(head * 0.68);
  const hiScale = 0.92;
  const r = (n: number) => Math.round(n * 2) / 2;
  const en: Record<string, TextStyle> = {
    headlineLead: st({ fontFamily: t.enHead.family, fontWeight: t.enHead.weight, fontSizePt: r(lead), leadingPt: r(lead * 1.05), fit: { minSizePt: Math.min(t.lead[0], LEAD_MIN_PT), maxSizePt: t.lead[1] } }),
    headline: st({ fontFamily: t.enHead.family, fontWeight: t.enHead.weight, fontSizePt: r(head), leadingPt: r(head * 1.08), fit: { minSizePt: t.head[0], maxSizePt: t.head[1] } }),
    headlineSmall: st({ fontFamily: t.enHead.family, fontWeight: Math.max(500, t.enHead.weight - 100), fontSizePt: small, leadingPt: r(small * 1.12), fit: { minSizePt: Math.round(small * 0.8), maxSizePt: Math.round(small * 1.2) } }),
    headlineOpinion: st({ fontFamily: t.enHead.family, fontWeight: t.enHead.italicOpinion ? 400 : t.enHead.weight, italic: Boolean(t.enHead.italicOpinion), fontSizePt: r(head * 0.8), leadingPt: r(head * 0.9), fit: { minSizePt: Math.round(head * 0.6), maxSizePt: Math.round(head * 0.95) } }),
    deck: st({ fontFamily: t.enBody, fontWeight: 400, italic: true, fontSizePt: 13, leadingPt: 16, color: 'muted' }),
    kicker: st({ fontFamily: t.enSans, fontWeight: 700, fontSizePt: 8, leadingPt: 10, trackingEm: t.kickerUpper ? 0.08 : 0, transform: t.kickerUpper ? 'uppercase' : 'none', color: 'accent' }),
    bodyText: st({ fontFamily: t.enBody, fontWeight: 400, fontSizePt: t.body, leadingPt: r(t.body * t.bodyLeading), align: t.justify ? 'justify' : 'left', firstLineIndentEm: t.justify ? 1 : 0, paragraphSpacePt: t.justify ? 0 : r(t.body * 0.5) }),
    bodyOpinion: st({ fontFamily: t.enBody, fontWeight: 400, fontSizePt: t.body + 0.5, leadingPt: r((t.body + 0.5) * t.bodyLeading), align: t.justify ? 'justify' : 'left', firstLineIndentEm: 1 }),
    pullQuote: st({ fontFamily: t.enHead.family, fontWeight: 400, italic: true, fontSizePt: 18, leadingPt: 22, color: 'navy' }),
    caption: st({ fontFamily: t.enSans, fontWeight: 400, fontSizePt: 7.5, leadingPt: 9, color: 'muted' }),
    folio: st({ fontFamily: t.enSans, fontWeight: 600, fontSizePt: 7.5, leadingPt: 9, trackingEm: 0.06, transform: 'uppercase', color: 'muted' }),
    sectionLabel: st({ fontFamily: t.enSans, fontWeight: 800, fontSizePt: 10, leadingPt: 12, trackingEm: t.sectionUpper ? 0.12 : 0, transform: t.sectionUpper ? 'uppercase' : 'none', color: 'navy' }),
    breaking: st({ fontFamily: t.enSans, fontWeight: 700, fontSizePt: 9, leadingPt: 11, trackingEm: 0.04, transform: 'uppercase', color: 'paper' }),
    index: st({ fontFamily: t.enSans, fontWeight: 500, fontSizePt: 8, leadingPt: 10.5 }),
    classified: st({ fontFamily: t.enSans, fontWeight: 400, fontSizePt: 7, leadingPt: 8.5 }),
    imprint: st({ fontFamily: t.enSans, fontWeight: 400, fontSizePt: 6.5, leadingPt: 8, color: 'muted' }),
    adLabel: st({ fontFamily: t.enSans, fontWeight: 600, fontSizePt: 6, leadingPt: 7, trackingEm: 0.1, transform: 'uppercase', color: 'muted' }),
  };
  const hb = t.body + 0.5;
  const hi: Record<string, TextStyle> = {
    headlineLead: st({ fontFamily: t.hiHead.family, fontWeight: t.hiHead.weight, fontSizePt: r(lead * hiScale), leadingPt: r(lead * hiScale * 1.25), fit: { minSizePt: Math.round(t.lead[0] * hiScale), maxSizePt: Math.round(t.lead[1] * hiScale) } }),
    headline: st({ fontFamily: t.hiHead.family, fontWeight: t.hiHead.weight, fontSizePt: r(head * hiScale), leadingPt: r(head * hiScale * 1.28), fit: { minSizePt: Math.round(t.head[0] * hiScale), maxSizePt: Math.round(t.head[1] * hiScale) } }),
    headlineSmall: st({ fontFamily: t.hiHead.family, fontWeight: t.hiHead.weight, fontSizePt: Math.round(small * hiScale), leadingPt: r(small * hiScale * 1.3), fit: { minSizePt: Math.round(small * 0.75), maxSizePt: Math.round(small * 1.15) } }),
    headlineOpinion: st({ fontFamily: t.hiHead.family, fontWeight: Math.min(600, t.hiHead.weight), fontSizePt: r(head * 0.75), leadingPt: r(head * 0.75 * 1.3), fit: { minSizePt: Math.round(head * 0.55), maxSizePt: Math.round(head * 0.9) } }),
    deck: st({ fontFamily: t.hiBody, fontWeight: 400, fontSizePt: 12.5, leadingPt: 18, color: 'muted' }),
    kicker: st({ fontFamily: t.hiSans, fontWeight: 700, fontSizePt: 9.5, leadingPt: 12, color: 'accent' }),
    bodyText: st({ fontFamily: t.hiBody, fontWeight: 400, fontSizePt: hb, leadingPt: r(hb * 1.4), align: t.justify ? 'justify' : 'left', firstLineIndentEm: t.justify ? 1 : 0, paragraphSpacePt: t.justify ? 0 : r(hb * 0.5) }),
    bodyOpinion: st({ fontFamily: t.hiBody, fontWeight: 400, fontSizePt: hb + 0.5, leadingPt: r((hb + 0.5) * 1.42), align: t.justify ? 'justify' : 'left', firstLineIndentEm: 1 }),
    pullQuote: st({ fontFamily: t.hiHead.family, fontWeight: 500, fontSizePt: 17, leadingPt: 24, color: 'navy' }),
    caption: st({ fontFamily: t.hiSans, fontWeight: 400, fontSizePt: 8.5, leadingPt: 11, color: 'muted' }),
    folio: st({ fontFamily: t.hiSans, fontWeight: 600, fontSizePt: 8.5, leadingPt: 11, color: 'muted' }),
    sectionLabel: st({ fontFamily: t.hiSans, fontWeight: 800, fontSizePt: 12, leadingPt: 15, color: 'navy' }),
    breaking: st({ fontFamily: t.hiSans, fontWeight: 700, fontSizePt: 10, leadingPt: 13, color: 'paper' }),
    index: st({ fontFamily: t.hiSans, fontWeight: 500, fontSizePt: 9, leadingPt: 12 }),
    classified: st({ fontFamily: t.hiSans, fontWeight: 400, fontSizePt: 8, leadingPt: 10.5 }),
    imprint: st({ fontFamily: t.hiSans, fontWeight: 400, fontSizePt: 7.5, leadingPt: 9.5, color: 'muted' }),
    adLabel: st({ fontFamily: t.hiSans, fontWeight: 600, fontSizePt: 7, leadingPt: 9, color: 'muted' }),
  };
  return { palette: t.palette, en, hi, leadPt: lead, headPt: head, smallPt: small, description: t.description };
}

const SERIF: Font = 'Source Serif 4';
const MERRI: Font = 'Merriweather';
const PLAY: Font = 'Playfair Display';
const INTER: Font = 'Inter';
const NSD: Font = 'Noto Serif Devanagari';
const NSAD: Font = 'Noto Sans Devanagari';
const TIRO: Font = 'Tiro Devanagari Hindi';

/** Theme variants per category (a family picks one by index). */
export const THEMES: Record<LibraryCategory, ThemeSpec[]> = {
  TRADITIONAL_INDIAN: [
    { palette: P('#1C1410', '#8B1E1E', '#7A4A12', '#F6EFE2', '#B9A27E'), enHead: { family: SERIF, weight: 800 }, enBody: SERIF, enSans: INTER, hiHead: { family: NSD, weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [44, 64], head: [26, 34], body: 9.5, bodyLeading: 1.24, justify: true, kickerUpper: true, sectionUpper: true, description: 'maroon and turmeric accents on warm paper tint, heavy serif heads' },
    { palette: P('#141414', '#B23A0E', '#1F3A5F', '#F3EEE4', '#A99C84'), enHead: { family: MERRI, weight: 900 }, enBody: SERIF, enSans: INTER, hiHead: { family: TIRO, weight: 400 }, hiBody: NSD, hiSans: 'Hind', lead: [42, 60], head: [24, 32], body: 9.5, bodyLeading: 1.26, justify: true, kickerUpper: true, sectionUpper: true, description: 'saffron-rust accent with indigo section labels, calligraphic Hindi heads' },
    { palette: P('#1A1A1A', '#7B1F3A', '#2E4A3A', '#F4F0E6', '#B7AC95'), enHead: { family: PLAY, weight: 800 }, enBody: MERRI, enSans: INTER, hiHead: { family: NSD, weight: 700 }, hiBody: NSD, hiSans: 'Mukta', lead: [44, 62], head: [26, 34], body: 9, bodyLeading: 1.3, justify: true, kickerUpper: true, sectionUpper: true, description: 'deep plum and bottle-green on ivory tint, high-contrast display heads' },
  ],
  CLASSIC_ENGLISH: [
    { palette: P('#171717', '#C60202', '#011C34', '#F4F3EF'), enHead: { family: SERIF, weight: 700, italicOpinion: true }, enBody: SERIF, enSans: INTER, hiHead: { family: NSD, weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [40, 66], head: [24, 36], body: 9.5, bodyLeading: 1.26, justify: true, kickerUpper: true, sectionUpper: true, description: 'brand red and logo navy, classic serif hierarchy with italic opinion heads' },
    { palette: P('#121212', '#9E1B1B', '#203A5A', '#F2F1EC'), enHead: { family: MERRI, weight: 700, italicOpinion: true }, enBody: MERRI, enSans: INTER, hiHead: { family: NSD, weight: 700 }, hiBody: NSD, hiSans: 'Hind', lead: [38, 58], head: [22, 32], body: 9, bodyLeading: 1.3, justify: true, kickerUpper: true, sectionUpper: true, description: 'sturdy Merriweather text and heads, oxblood accent' },
  ],
  MODERN: [
    { palette: P('#111111', '#E2231A', '#0B3D91', '#EEF2F7', '#C9CED6'), enHead: { family: INTER, weight: 800 }, enBody: SERIF, enSans: INTER, hiHead: { family: 'Mukta', weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [40, 64], head: [22, 32], body: 9.5, bodyLeading: 1.3, justify: false, kickerUpper: false, sectionUpper: false, description: 'grotesque headlines, ragged-right serif text, cool blue tints' },
    { palette: P('#0F172A', '#F97316', '#0F766E', '#ECFDF5', '#CBD5E1'), enHead: { family: INTER, weight: 700 }, enBody: INTER, enSans: INTER, hiHead: { family: NSAD, weight: 700 }, hiBody: NSAD, hiSans: NSAD, lead: [38, 60], head: [20, 30], body: 9, bodyLeading: 1.36, justify: false, kickerUpper: false, sectionUpper: true, description: 'all-sans system with orange and teal signals' },
  ],
  PREMIUM_EDITORIAL: [
    { palette: P('#141414', '#A6814D', '#1F2A36', '#F7F4EE', '#D4C9B5'), enHead: { family: PLAY, weight: 700, italicOpinion: true }, enBody: SERIF, enSans: INTER, hiHead: { family: TIRO, weight: 400 }, hiBody: NSD, hiSans: 'Hind', lead: [46, 72], head: [26, 38], body: 9.5, bodyLeading: 1.34, justify: false, kickerUpper: true, sectionUpper: true, description: 'Playfair display heads, gold rules, generous leading' },
    { palette: P('#1B1B1B', '#7C5C2E', '#2B2B2B', '#F5F2EA', '#CFC6B4'), enHead: { family: SERIF, weight: 600, italicOpinion: true }, enBody: SERIF, enSans: INTER, hiHead: { family: NSD, weight: 600 }, hiBody: NSD, hiSans: 'Mukta', lead: [44, 68], head: [24, 34], body: 10, bodyLeading: 1.36, justify: false, kickerUpper: true, sectionUpper: true, description: 'light-weight serif heads, bronze accents, airy text' },
  ],
  HINDI_REGIONAL: [
    { palette: P('#141414', '#D1121B', '#0A3D62', '#FFF4E6', '#C7B9A3'), enHead: { family: INTER, weight: 800 }, enBody: SERIF, enSans: INTER, hiHead: { family: 'Mukta', weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [40, 62], head: [24, 34], body: 9.5, bodyLeading: 1.28, justify: true, kickerUpper: false, sectionUpper: false, description: 'punchy sans Devanagari heads, saffron tint, dense local news' },
    { palette: P('#101010', '#C2185B', '#1B5E20', '#FDF2F6', '#C9B8C0'), enHead: { family: MERRI, weight: 900 }, enBody: MERRI, enSans: INTER, hiHead: { family: 'Hind', weight: 700 }, hiBody: NSD, hiSans: 'Hind', lead: [38, 58], head: [22, 32], body: 9, bodyLeading: 1.3, justify: true, kickerUpper: false, sectionUpper: false, description: 'magenta and green signals, Hind headlines for city pages' },
  ],
  HINDI_TRADITIONAL: [
    { palette: P('#1A120B', '#9A1B1B', '#5A3A12', '#F7F0E3', '#B8A788'), enHead: { family: SERIF, weight: 800 }, enBody: SERIF, enSans: INTER, hiHead: { family: TIRO, weight: 400 }, hiBody: NSD, hiSans: 'Mukta', lead: [44, 64], head: [26, 34], body: 9.5, bodyLeading: 1.26, justify: true, kickerUpper: true, sectionUpper: true, description: 'Tiro Devanagari heads with classical proportions, kumkum and sepia' },
    { palette: P('#121212', '#8C2D19', '#24425E', '#F4EFE5', '#B0A38C'), enHead: { family: PLAY, weight: 800 }, enBody: SERIF, enSans: INTER, hiHead: { family: NSD, weight: 900 }, hiBody: NSD, hiSans: 'Hind', lead: [46, 66], head: [26, 36], body: 9.5, bodyLeading: 1.26, justify: true, kickerUpper: true, sectionUpper: true, description: 'black-weight Devanagari serif heads, terracotta rules' },
  ],
  BOLD_HEADLINE: [
    { palette: P('#0A0A0A', '#E10600', '#0A0A0A', '#F2F2F2', '#BDBDBD'), enHead: { family: INTER, weight: 900 }, enBody: SERIF, enSans: INTER, hiHead: { family: 'Mukta', weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [60, 96], head: [30, 44], body: 9.5, bodyLeading: 1.26, justify: true, kickerUpper: true, sectionUpper: true, description: 'poster-scale black grotesque headlines with red flashes' },
    { palette: P('#111111', '#FFB000', '#111111', '#FFF7E0', '#C8C0A8'), enHead: { family: MERRI, weight: 900 }, enBody: SERIF, enSans: INTER, hiHead: { family: NSD, weight: 900 }, hiBody: NSD, hiSans: 'Mukta', lead: [56, 90], head: [28, 40], body: 9.5, bodyLeading: 1.26, justify: true, kickerUpper: true, sectionUpper: true, description: 'heavy slab-like serif splash heads, amber highlights' },
  ],
  BUSINESS_FINANCIAL: [
    { palette: P('#1A1A1A', '#0E7C66', '#0B2545', '#FBEFE4', '#CDBBA8'), enHead: { family: SERIF, weight: 700 }, enBody: SERIF, enSans: INTER, hiHead: { family: NSD, weight: 700 }, hiBody: NSD, hiSans: 'Mukta', lead: [36, 56], head: [22, 30], body: 9, bodyLeading: 1.28, justify: true, kickerUpper: true, sectionUpper: true, description: 'market-paper peach tint, green/navy data signals, compact text' },
    { palette: P('#121417', '#2563EB', '#111827', '#EFF4FB', '#C5CDD8'), enHead: { family: INTER, weight: 700 }, enBody: SERIF, enSans: INTER, hiHead: { family: NSAD, weight: 700 }, hiBody: NSD, hiSans: NSAD, lead: [34, 52], head: [20, 28], body: 9, bodyLeading: 1.3, justify: false, kickerUpper: true, sectionUpper: true, description: 'blue terminal-style data accents, tight sans heads' },
  ],
  SPORTS: [
    { palette: P('#0D0D0D', '#00875A', '#003366', '#EAF6F0', '#BFD3C8'), enHead: { family: INTER, weight: 900 }, enBody: SERIF, enSans: INTER, hiHead: { family: 'Mukta', weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [48, 80], head: [26, 38], body: 9.5, bodyLeading: 1.28, justify: false, kickerUpper: true, sectionUpper: true, description: 'turf green and stadium navy, photo-first with big grotesque heads' },
    { palette: P('#111111', '#E4572E', '#17BEBB', '#FFF3EE', '#D3C4BE'), enHead: { family: INTER, weight: 800 }, enBody: INTER, enSans: INTER, hiHead: { family: NSAD, weight: 800 }, hiBody: NSAD, hiSans: NSAD, lead: [46, 76], head: [24, 36], body: 9, bodyLeading: 1.36, justify: false, kickerUpper: true, sectionUpper: true, description: 'flame and aqua match-day colours, all-sans pace' },
  ],
  POLITICAL_NATIONAL: [
    { palette: P('#161616', '#B31B1B', '#13294B', '#F1F3F7', '#BFC5CF'), enHead: { family: SERIF, weight: 800, italicOpinion: true }, enBody: SERIF, enSans: INTER, hiHead: { family: NSD, weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [42, 64], head: [24, 34], body: 9.5, bodyLeading: 1.26, justify: true, kickerUpper: true, sectionUpper: true, description: 'parliament navy and seal red, strong opinion furniture' },
    { palette: P('#141414', '#6D28D9', '#1F2937', '#F3F0FA', '#C7C1D3'), enHead: { family: MERRI, weight: 900, italicOpinion: true }, enBody: SERIF, enSans: INTER, hiHead: { family: 'Hind', weight: 700 }, hiBody: NSD, hiSans: 'Hind', lead: [40, 60], head: [22, 32], body: 9.5, bodyLeading: 1.28, justify: true, kickerUpper: true, sectionUpper: true, description: 'violet accent for analysis and election data' },
  ],
  MINIMAL: [
    { palette: P('#111111', '#111111', '#111111', '#F7F7F7', '#D9D9D9', '#6B6B6B'), enHead: { family: INTER, weight: 600 }, enBody: SERIF, enSans: INTER, hiHead: { family: NSAD, weight: 600 }, hiBody: NSD, hiSans: NSAD, lead: [38, 60], head: [20, 30], body: 9.5, bodyLeading: 1.4, justify: false, kickerUpper: false, sectionUpper: false, description: 'monochrome, hairlines only, wide margins of white space' },
    { palette: P('#1A1A1A', '#3B82F6', '#1A1A1A', '#F8FAFC', '#E2E8F0', '#64748B'), enHead: { family: SERIF, weight: 500 }, enBody: SERIF, enSans: INTER, hiHead: { family: NSD, weight: 500 }, hiBody: NSD, hiSans: 'Mukta', lead: [40, 62], head: [22, 30], body: 10, bodyLeading: 1.4, justify: false, kickerUpper: false, sectionUpper: false, description: 'quiet book-weight serif heads, a single blue accent' },
  ],
  WEEKEND_SPECIAL: [
    { palette: P('#151515', '#D9480F', '#364FC7', '#FFF4E6', '#D6C7B3'), enHead: { family: PLAY, weight: 800, italicOpinion: true }, enBody: SERIF, enSans: INTER, hiHead: { family: TIRO, weight: 400 }, hiBody: NSD, hiSans: 'Hind', lead: [52, 84], head: [26, 38], body: 10, bodyLeading: 1.36, justify: false, kickerUpper: true, sectionUpper: true, description: 'magazine covers with overlay headlines, warm leisure palette' },
    { palette: P('#161616', '#9C36B5', '#0B7285', '#F8F0FC', '#D4C5DA'), enHead: { family: SERIF, weight: 800, italicOpinion: true }, enBody: MERRI, enSans: INTER, hiHead: { family: NSD, weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [50, 80], head: [26, 36], body: 9.5, bodyLeading: 1.36, justify: false, kickerUpper: true, sectionUpper: true, description: 'long-read features, orchid and teal accents' },
  ],
  EVENING: [
    { palette: P('#121212', '#F59E0B', '#1E1B4B', '#F5F3FF', '#C4C0D6'), enHead: { family: INTER, weight: 800 }, enBody: SERIF, enSans: INTER, hiHead: { family: 'Mukta', weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [44, 70], head: [22, 32], body: 9.5, bodyLeading: 1.28, justify: true, kickerUpper: true, sectionUpper: true, description: 'dusk indigo with amber "latest" signals, breaking strips' },
    { palette: P('#101010', '#EF4444', '#312E81', '#F1F5F9', '#C6CCD6'), enHead: { family: SERIF, weight: 800 }, enBody: SERIF, enSans: INTER, hiHead: { family: NSD, weight: 800 }, hiBody: NSD, hiSans: 'Mukta', lead: [42, 66], head: [22, 32], body: 9.5, bodyLeading: 1.28, justify: true, kickerUpper: true, sectionUpper: true, description: 'late-edition red with deep indigo, compact news digest' },
  ],
};

export function theme(category: TemplateCategory, index: number): Theme {
  const list = THEMES[category as LibraryCategory];
  return make(list[index % list.length]!);
}
