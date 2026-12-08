/**
 * Brand colours sampled directly from the official Trieagle Times logo artwork
 * (brand/masters/trieagle-times-logo.master.png and the high-resolution .hires.master.png). Do not alter.
 */
export const BRAND_COLORS = {
  logoNavy: '#011C34',
  logoRed: '#C60202',
  white: '#FFFFFF',
  black: '#000000',
} as const;

export const BRAND = {
  publicationName: 'TRIEAGLE TIMES',
  tagline: 'NEWS | INVESTIGATION | ANALYSIS',
  /** Width ÷ height of the trimmed official logo. Always preserved when scaling. */
  logoAspectRatio: 2101 / 395,
} as const;
