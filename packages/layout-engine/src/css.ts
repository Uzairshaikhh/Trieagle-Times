import type { Lang, PlacedRun, TextStyleLike } from './types.js';

/**
 * Fallback chains: every face falls back to a face with the same script coverage.
 * Fontsource registers variable fonts as "<Name> Variable", so both names are listed.
 */
const FALLBACK: Record<string, string> = {
  'Source Serif 4': "'Source Serif 4 Variable', 'Source Serif 4', 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  Merriweather: "Merriweather, 'Source Serif 4 Variable', 'Source Serif 4', Georgia, serif",
  'Playfair Display': "'Playfair Display Variable', 'Playfair Display', 'Source Serif 4 Variable', 'Source Serif 4', Georgia, serif",
  Inter: "'Inter Variable', Inter, Mukta, Arial, sans-serif",
  'Noto Serif Devanagari': "'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', 'Source Serif 4 Variable', 'Source Serif 4', serif",
  'Noto Sans Devanagari': "'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Mukta, 'Inter Variable', Inter, sans-serif",
  Mukta: "Mukta, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', 'Inter Variable', Inter, sans-serif",
  Hind: "Hind, Mukta, 'Inter Variable', Inter, sans-serif",
  Anton: "Anton, Oswald, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Impact, sans-serif",
  Oswald: "Oswald, Anton, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', sans-serif",
  Arimo: "Arimo, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  Tinos: "Tinos, 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', 'Times New Roman', serif",
  'Tiro Devanagari Hindi': "'Tiro Devanagari Hindi', 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', serif",
  'Bebas Neue': "'Bebas Neue', Oswald, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  'Roboto Slab': "'Roboto Slab', 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  'Libre Baskerville': "'Libre Baskerville', 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  Lora: "Lora, 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  'PT Serif': "'PT Serif', 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  'Abril Fatface': "'Abril Fatface', 'Playfair Display', 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  'Archivo Black': "'Archivo Black', 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  Montserrat: "Montserrat, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  Bitter: "Bitter, 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  'DM Serif Display': "'DM Serif Display', 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  'Libre Franklin': "'Libre Franklin', 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  'Barlow Condensed': "'Barlow Condensed', Oswald, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  'Fjalla One': "'Fjalla One', Oswald, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  'Alfa Slab One': "'Alfa Slab One', 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  'Roboto Condensed': "'Roboto Condensed', 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  Poppins: "Poppins, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  Teko: "Teko, Khand, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  Martel: "Martel, 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  Eczar: "Eczar, 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  'Rozha One': "'Rozha One', 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  Khand: "Khand, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  Rajdhani: "Rajdhani, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  'Baloo 2': "'Baloo 2', 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  Laila: "Laila, 'Noto Serif Devanagari Variable', 'Noto Serif Devanagari', Georgia, serif",
  'Yatra One': "'Yatra One', 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
  Sarala: "Sarala, 'Noto Sans Devanagari Variable', 'Noto Sans Devanagari', Arial, sans-serif",
};
let staticFonts = false;
/**
 * Print uses STATIC font instances: Chromium embeds variable fonts in PDFs as Type 3
 * (outlines without a font program), which prepress rejects; static instances embed as
 * TrueType (CIDFontType2). The print route calls this before rendering.
 */
export function useStaticFonts(on: boolean) {
  staticFonts = on;
}
export const fontStack = (family: string) => {
  const stack = FALLBACK[family] ?? `'${family.replace(/'/g, '')}', serif`;
  return staticFonts ? stack.replace(/'[^']+ Variable',\s*/g, '') : stack;
};

export type Palette = Record<string, string>;
export const resolveColor = (c: string | undefined, palette: Palette = {}) => (!c ? '#171717' : c.startsWith('#') ? c : (palette[c] ?? '#171717'));

/**
 * CSS for a text style, in physical units (pt / mm), so screen and PDF agree.
 * Hindi: no uppercase transform and no letter-spacing (they break Devanagari);
 * automatic hyphenation for English only. Greedy line breaking (`text-wrap: wrap`) is
 * required: the flow engine slices text at measured line starts.
 */
export function textCss(style: TextStyleLike, lang: Lang, palette?: Palette): Record<string, string> {
  return {
    fontFamily: fontStack(style.fontFamily),
    fontWeight: String(style.fontWeight),
    fontStyle: style.italic ? 'italic' : 'normal',
    fontSize: `${style.fontSizePt}pt`,
    lineHeight: `${style.leadingPt}pt`,
    letterSpacing: lang === 'hi' ? '0' : `${style.trackingEm ?? 0}em`,
    textTransform: lang === 'hi' ? 'none' : (style.transform ?? 'none'),
    textAlign: style.align ?? 'left',
    color: resolveColor(style.color, palette),
    hyphens: lang === 'en' ? 'auto' : 'manual',
    overflowWrap: 'break-word',
    whiteSpace: 'normal',
    textWrap: 'wrap',
    fontKerning: 'normal',
    fontSynthesis: 'none',
    margin: '0',
    padding: '0',
  };
}

/** Per-run CSS adjustments (indent, justified continuation, paragraph spacing). */
export function runCss(style: TextStyleLike, run: PlacedRun): Record<string, string> {
  return {
    textIndent: run.indentFirst ? `${style.firstLineIndentEm ?? 0}em` : '0',
    // A paragraph that continues in the next column keeps its last line justified, as measured.
    textAlignLast: !run.isParagraphEnd && style.align === 'justify' ? 'justify' : 'auto',
    marginTop: run.spaceBeforePt ? `${run.spaceBeforePt}pt` : '0',
    ...(run.extraLeadingPt ? { lineHeight: `${style.leadingPt + run.extraLeadingPt}pt` } : {}),
  };
}

/** Text of a run, with a visible hyphen where the measurer broke inside a word. */
export function runText(paragraphText: string, run: PlacedRun): string {
  const t = paragraphText.slice(run.start, run.end).replace(/^\s+/u, '');
  return run.endsHyphenated ? `${t.replace(/\s+$/u, '')}‐` : t;
}

/** Converts camelCase CSS keys to a `style` attribute string (for print HTML). */
export function cssText(css: Record<string, string>): string {
  return Object.entries(css)
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}:${v}`)
    .join(';');
}
