# Brand assets

| File | Status | Use |
|---|---|---|
| `masters/trieagle-times-logo.master.png` | **Master — never edit** | Official standalone logo (Asset A), 851 × 315 RGB |
| `masters/trieagle-times-masthead.reference.png` | **Master — never edit** | Complete masthead (Asset B). Visual reference only; never placed flattened in templates |
| `derived/trieagle-times-logo.transparent.png` | Derived | Web/digital use on any light surface |
| `derived/trieagle-times-logo.white.png` | Derived | Trimmed logo on white (Open Graph, documents) |

**Derivation.** The transparent variant uses exact "colour-to-alpha" against white: composited back over white it reproduces the original within ±8/255 per channel (mean 0.7), with differences only where near-white background noise was removed. It is trimmed to the artwork's bounding box plus 6 px. No recolouring, redrawing or scaling of the artwork. Aspect ratio is 802 : 152 (5.276).

**Colours sampled from the artwork:** logo navy `#011C34`, logo red `#C60202`.

**Usage rules:** size by width only (the `Logo` component derives height), never stretch, recolour, crop the eagle, or place on busy or dark backgrounds without an approved reversed version.

**Print:** the supplied raster is not print-grade at masthead size (~100 ppi at 200 mm). A vector or ≥ 3000 px master is required before print production (see PRINT_PRODUCTION_GUIDE.md).
