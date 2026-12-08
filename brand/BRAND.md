# Brand assets

| File | Status | Use |
|---|---|---|
| `masters/trieagle-times-logo.master.png` | **Master — never edit** | Official standalone logo (Asset A), 851 × 315 RGB |
| `masters/trieagle-times-logo.hires.master.png` | **Master — never edit** | Same logo at high resolution, 2172 × 724 RGB, supplied by the publisher on 8 Dec 2026. **Source of every derived file and the site icons.** |
| `masters/trieagle-times-masthead.reference.png` | **Master — never edit** | Complete masthead (Asset B). Visual reference only; never placed flattened in templates |
| `derived/trieagle-times-logo.transparent.png` | Derived | Newsroom designer, print and documents (2101 × 395) |
| `derived/trieagle-times-logo.transparent.webp` | Derived | Website (scaled evenly to 1000 px wide) |
| `derived/trieagle-times-logo.white.png` | Derived | Trimmed logo on white (Open Graph, documents) |

**Derivation.** The transparent variant uses exact "colour-to-alpha" against white: composited back over white it reproduces the original within ±8/255 per channel (mean 0.7), with differences only where near-white background noise was removed. It is trimmed to the artwork's bounding box plus 14 px. No recolouring, redrawing or stretching. Aspect ratio is 2101 : 395 (5.319). Regenerate with `node infrastructure/scripts/derive-brand-logos.cjs`, then `sync-brand-assets.mjs` and `make-site-icons.cjs` (favicon, app icons: the whole logo centred on white).

**Colours sampled from the artwork:** logo navy `#011C34`, logo red `#C60202`.

**Usage rules:** size by width only (the `Logo` component derives height), never stretch, recolour, crop the eagle, or place on busy or dark backgrounds without an approved reversed version.

**Print:** the supplied raster is not print-grade at masthead size (~100 ppi at 200 mm). A vector or ≥ 3000 px master is required before print production (see PRINT_PRODUCTION_GUIDE.md).
