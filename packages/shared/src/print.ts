/**
 * Publisher-selected DEFAULT print specification for Trieagle Times.
 * These are configurable defaults chosen by the publisher — they are NOT government mandates.
 * Actual values must be confirmed with the contracted printer.
 */
export const DEFAULT_PRINT_SPEC = {
  /** 10 × 15 inches. */
  trimWidthMm: 254,
  trimHeightMm: 381,
  bleedMm: 3,
  safeMarginMm: { top: 12, right: 10, bottom: 12, left: 10 },
  gutterMm: 4,
  pageCount: 4,
  /** Minimum effective resolution for photographs at print size. Printer-specific; configurable. */
  minImagePpi: 200,
  targetImagePpi: 300,
} as const;

export const PAGE_COUNT_STEP = 4;
export function isValidPageCount(n: number): boolean {
  return Number.isInteger(n) && n >= PAGE_COUNT_STEP && n % PAGE_COUNT_STEP === 0;
}

export const MM_PER_INCH = 25.4;
export const PT_PER_MM = 72 / MM_PER_INCH;
export const mmToPt = (mm: number) => mm * PT_PER_MM;
export const ptToMm = (pt: number) => pt / PT_PER_MM;
/** Effective PPI of an image of `pixels` printed across `mm`. */
export const effectivePpi = (pixels: number, mm: number) => (pixels / mm) * MM_PER_INCH;
