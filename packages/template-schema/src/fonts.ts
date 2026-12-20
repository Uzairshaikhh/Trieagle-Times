/**
 * Every typeface the designer offers. All are free (OFL) and self-hosted (Fontsource): the same
 * static files are loaded by the designer and embedded in the print PDF. `deva` faces carry
 * Devanagari (and Latin); the others are for English pages. `weights` are the weights loaded.
 */
export interface FontInfo {
  name: string;
  deva: boolean;
  kind: 'serif' | 'sans' | 'display' | 'slab' | 'condensed';
  weights: number[];
  italic?: number[];
  /** Added for headlines (2026-12-18); the rest shipped with the template library. */
  extra?: boolean;
}

export const FONT_LIBRARY: readonly FontInfo[] = [
  // English — reading and headline faces from the library
  { name: 'Source Serif 4', deva: false, kind: 'serif', weights: [400, 600, 700, 800, 900], italic: [400, 700] },
  { name: 'Merriweather', deva: false, kind: 'serif', weights: [400, 700, 900], italic: [400, 700] },
  { name: 'Playfair Display', deva: false, kind: 'serif', weights: [400, 700, 800, 900], italic: [400] },
  { name: 'Inter', deva: false, kind: 'sans', weights: [400, 500, 600, 700, 800, 900] },
  { name: 'Anton', deva: false, kind: 'condensed', weights: [400] },
  { name: 'Oswald', deva: false, kind: 'condensed', weights: [500, 600, 700] },
  { name: 'Arimo', deva: false, kind: 'sans', weights: [400, 700], italic: [400, 700] },
  { name: 'Tinos', deva: false, kind: 'serif', weights: [400, 700] },
  // English — more headline faces
  { name: 'Bebas Neue', deva: false, kind: 'condensed', weights: [400], extra: true },
  { name: 'Roboto Slab', deva: false, kind: 'slab', weights: [400, 700, 900], extra: true },
  { name: 'Libre Baskerville', deva: false, kind: 'serif', weights: [400, 700], italic: [400], extra: true },
  { name: 'Lora', deva: false, kind: 'serif', weights: [400, 600, 700], italic: [400, 700], extra: true },
  { name: 'PT Serif', deva: false, kind: 'serif', weights: [400, 700], italic: [400, 700], extra: true },
  { name: 'Abril Fatface', deva: false, kind: 'display', weights: [400], extra: true },
  { name: 'Archivo Black', deva: false, kind: 'display', weights: [400], extra: true },
  { name: 'Montserrat', deva: false, kind: 'sans', weights: [500, 700, 800, 900], italic: [700], extra: true },
  { name: 'Bitter', deva: false, kind: 'slab', weights: [400, 700, 900], italic: [400], extra: true },
  { name: 'DM Serif Display', deva: false, kind: 'display', weights: [400], italic: [400], extra: true },
  { name: 'Libre Franklin', deva: false, kind: 'sans', weights: [400, 600, 800, 900], extra: true },
  { name: 'Barlow Condensed', deva: false, kind: 'condensed', weights: [500, 600, 700, 800], italic: [700], extra: true },
  { name: 'Fjalla One', deva: false, kind: 'condensed', weights: [400], extra: true },
  { name: 'Alfa Slab One', deva: false, kind: 'slab', weights: [400], extra: true },
  { name: 'Roboto Condensed', deva: false, kind: 'condensed', weights: [400, 700, 900], italic: [700], extra: true },
  { name: 'Poppins', deva: false, kind: 'sans', weights: [500, 600, 700, 800, 900], extra: true },
  // Hindi (Devanagari) — library faces
  { name: 'Noto Serif Devanagari', deva: true, kind: 'serif', weights: [400, 600, 700, 800, 900] },
  { name: 'Noto Sans Devanagari', deva: true, kind: 'sans', weights: [400, 500, 600, 700, 800] },
  { name: 'Mukta', deva: true, kind: 'sans', weights: [400, 500, 600, 700, 800] },
  { name: 'Hind', deva: true, kind: 'sans', weights: [400, 500, 600, 700] },
  { name: 'Tiro Devanagari Hindi', deva: true, kind: 'serif', weights: [400], italic: [400] },
  // Hindi — more headline faces
  { name: 'Teko', deva: true, kind: 'condensed', weights: [400, 500, 600, 700], extra: true },
  { name: 'Martel', deva: true, kind: 'serif', weights: [400, 700, 800, 900], extra: true },
  { name: 'Eczar', deva: true, kind: 'serif', weights: [400, 600, 800], extra: true },
  { name: 'Rozha One', deva: true, kind: 'display', weights: [400], extra: true },
  { name: 'Khand', deva: true, kind: 'condensed', weights: [500, 600, 700], extra: true },
  { name: 'Rajdhani', deva: true, kind: 'condensed', weights: [500, 600, 700], extra: true },
  { name: 'Baloo 2', deva: true, kind: 'display', weights: [500, 600, 700, 800], extra: true },
  { name: 'Laila', deva: true, kind: 'serif', weights: [500, 600, 700], extra: true },
  { name: 'Yatra One', deva: true, kind: 'display', weights: [400], extra: true },
  { name: 'Sarala', deva: true, kind: 'sans', weights: [400, 700], extra: true },
];

export const fontInfo = (name: string) => FONT_LIBRARY.find((f) => f.name === name);
/** The loaded weight closest to `w` (the browser would otherwise fake bold). */
export function nearestWeight(name: string, w: number): number {
  const ws = fontInfo(name)?.weights ?? [400, 700];
  return ws.reduce((best, x) => (Math.abs(x - w) < Math.abs(best - w) ? x : best), ws[0]!);
}
/** Ready colours for text: the paper's inks plus strong headline colours (any #hex is also allowed). */
export const TEXT_COLOURS: readonly { name: string; hex: string }[] = [
  { name: 'Black', hex: '#111111' },
  { name: 'Dark grey', hex: '#3d3d3d' },
  { name: 'Grey', hex: '#6b6b6b' },
  { name: 'White', hex: '#ffffff' },
  { name: 'TriEagle red', hex: '#c8102e' },
  { name: 'Dark red', hex: '#8b0000' },
  { name: 'Navy', hex: '#0b2545' },
  { name: 'Royal blue', hex: '#1d4ed8' },
  { name: 'Sky blue', hex: '#0284c7' },
  { name: 'Dark green', hex: '#14532d' },
  { name: 'Green', hex: '#15803d' },
  { name: 'Saffron', hex: '#f97316' },
  { name: 'Maroon', hex: '#7f1d1d' },
  { name: 'Purple', hex: '#6b21a8' },
  { name: 'Brown', hex: '#78350f' },
  { name: 'Gold', hex: '#b8860b' },
];
