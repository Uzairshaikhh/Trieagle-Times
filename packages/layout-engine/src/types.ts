/**
 * Core types of the Trieagle Times text-layout engine.
 *
 * The engine is renderer-agnostic: it asks a `Measurer` where lines break and does the
 * newspaper logic (fixed leading, column capacity, threading across frames, widow/orphan
 * control, headline fitting) itself. The designer and the print renderer both use the
 * DOM measurer in Chromium, so what the designer shows is what prints.
 *
 * Rule of the house: text is NEVER clipped silently. Anything that does not fit is
 * returned as `overflow` so the designer and preflight can show it.
 */

export type Lang = 'en' | 'hi';

/** Structurally compatible with `TextStyle` from @trieagle/template-schema. */
export interface TextStyleLike {
  fontFamily: string;
  fontWeight: number;
  italic?: boolean;
  fontSizePt: number;
  leadingPt: number;
  trackingEm?: number;
  align?: 'left' | 'right' | 'center' | 'justify';
  transform?: 'none' | 'uppercase';
  color?: string;
  fit?: { minSizePt: number; maxSizePt: number };
  paragraphSpacePt?: number;
  firstLineIndentEm?: number;
  dropCapLines?: number;
}

/** One line as broken by the measurer. Offsets are UTF-16 indices into the paragraph text. */
export interface LineBox {
  start: number;
  end: number;
  /** The line ends inside a word (an automatic hyphen is drawn). */
  hyphenated: boolean;
}

export interface MeasureOptions {
  lang: Lang;
  /** Indent the first line by `style.firstLineIndentEm`. */
  indentFirst: boolean;
  /** Drop cap: the first `lines` lines are narrowed by `widthMm`. */
  dropCap?: { lines: number; widthMm: number };
}

export interface Measurer {
  /** Breaks `text` into lines at `widthMm` using `style`, exactly as the renderer will. */
  lines(text: string, style: TextStyleLike, widthMm: number, opts: MeasureOptions): LineBox[];
  /** Width of a drop-cap letter `lines` lines tall (mm). */
  dropCapWidthMm?(letter: string, style: TextStyleLike, lines: number, lang: Lang): number;
}

export interface Paragraph {
  text: string;
  /** Paragraph role; headings inside the body are kept with the next paragraph. */
  kind?: 'p' | 'h' | 'quote' | 'li';
}

/** A text frame in a thread (a TEXT_FLOW block), possibly set in several columns. */
export interface Frame {
  id: string;
  widthMm: number;
  heightMm: number;
  /** Columns inside the frame (default 1). */
  columns?: number;
  /** Gutter between those columns (mm). */
  gutterMm?: number;
}

/** A run of consecutive lines of one paragraph placed in one column. */
export interface PlacedRun {
  paragraph: number;
  start: number;
  end: number;
  /** Lines in this run (for checks); `hyphenated` of the last line tells the renderer to draw a hyphen. */
  lineCount: number;
  endsHyphenated: boolean;
  /** The run starts the paragraph (indent / drop cap apply). */
  isParagraphStart: boolean;
  /** The run ends the paragraph (the last line is not justified). */
  isParagraphEnd: boolean;
  /** Space above this run in pt (paragraph spacing). */
  spaceBeforePt: number;
  /** The first line is indented (only on paragraph starts). */
  indentFirst: boolean;
  /** Drop cap on this run (first paragraph only). */
  dropCap?: { lines: number; widthMm: number };
  /** Column finish: this column's lines are set this much more openly (pt) so it ends level with its neighbours. */
  extraLeadingPt?: number;
}

export interface PlacedColumn {
  frameId: string;
  column: number;
  widthMm: number;
  heightMm: number;
  runs: PlacedRun[];
  linesUsed: number;
  lineCapacity: number;
}

export interface Overflow {
  /** Paragraph index and offset where the unplaced text starts. */
  paragraph: number;
  offset: number;
  words: number;
  characters: number;
  /** Approximate lines needed at the last column's width. */
  lines: number;
}

export interface FlowResult {
  /** The paragraphs that were flowed (empty ones removed); `PlacedRun.paragraph` indexes this list. */
  paragraphs: Paragraph[];
  columns: PlacedColumn[];
  overflow: Overflow | null;
  /** Share of available lines used (0–1); low values mean the story is short for the space. */
  fill: number;
  warnings: string[];
}

export interface FitResult {
  ok: boolean;
  fontSizePt: number;
  leadingPt: number;
  lines: number;
  /** Lines that do not fit even at the minimum size (0 when ok). */
  overflowLines: number;
}
