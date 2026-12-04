# Print production guide

*Status: pipeline delivered in Phase 9. CMYK/PDF-X conversion waits for the contracted printer's specification (see "Open items").*

## Outputs
| Output | Who | When | What it is |
|---|---|---|---|
| **Proof PDF** | anyone with `issues.export_proof` (designers, editors) | any time | Every page at full size with crop marks and a slug line, watermarked **PROOF — NOT FOR PRINT**. A proof is also kept from every preflight run. |
| **Print PDF** | `issues.export_print` (Editor-in-Chief, Super Admin) | issue APPROVED (or later) **and** the latest preflight of the current version passed | The same pages without the watermark. The renderer re-checks the pages and refuses if anything has started failing. |
| E-paper PDF | Phase 11 | after publication | Screen-optimised. |

Files are stored in the private print bucket. Downloads are authenticated and audit-logged. Designers can download proofs but not print files.

## How rendering works (one engine for screen and paper)
1. The API issues a short-lived signed **render token** (15 minutes, bound to the issue).
2. Headless Chromium opens the admin's `/print/<issue>` route. That route renders every page with the **same canvas, CSS and layout engine as the designer**, at true size (mm/pt), with 3 mm bleed and a 10 mm slug for crop marks.
   * Photos use the **print rendition**: full resolution, orientation applied, EXIF/GPS stripped, JPEG q95 4:4:4, generated on first use from the private original.
   * The web rendition (2000 px) is never used for print.
   * Designer-only items (placeholders, guides, "UNVERIFIED" tags, problem outlines) never print.
3. The page runs preflight (below), then Chromium prints. **pdf-lib** sets MediaBox ⊃ BleedBox ⊃ TrimBox (and ArtBox = TrimBox) on every page, writes the metadata, and verifies the page count and size. A mismatch fails the export.
4. Renders run one at a time per API process. For high volume, move rendering to the worker (Phase 12).

Configuration:
* `ADMIN_INTERNAL_URL`: where the renderer reaches the admin.
* `PDF_CHROMIUM_PATH`: Chromium executable (servers).
* `PDF_CHROME_CHANNEL`: installed Chrome channel (development).
* `PRINT_MIN_PPI`: minimum effective resolution, default 200.

## Preflight checks
**Errors** (block print-ready and print PDF):
* Text overset in any thread, a headline that does not fit at its minimum size, or text running beyond its frame (`PRINT-NO-OVERFLOW`).
* An image that failed to load.
* A font that is not installed or failed to load.
* Fonts not embedded in the PDF; missing TrimBox/BleedBox.
* An incomplete imprint (owner, publisher, printer, press, places of printing and publication, editor, and the counsel-approved wording).
* Missing masthead or imprint block; hidden protected zones.
* A story withdrawn from the website after it was placed.
* Registration details not verified by the publisher.
* A booked advertisement not placed.
* A render error.

**Warnings:**
* Photos below `PRINT_MIN_PPI` at their printed size (they will print soft).
* Empty frames, which print blank.
* Items stopping less than 1 mm from the trim edge (paper hairline risk).
* Text outside the safe area.
* Stories edited since placement.
* Empty story slots.

**Information:**
* The output colour space, stated honestly (see below).
* PDF facts: pages, media size, embedded fonts.

A preflight is stored as a report against the issue **version**. Reopening an issue starts a new version, which needs its own passed preflight.

## Colour and PDF/X
Chromium produces **RGB** PDFs with embedded subset fonts. The report says so, and the system never calls such a file PDF/X. Conversion to the printer's CMYK output intent (PDF/X-1a or PDF/X-4, total ink limit, black generation) needs the printer's ICC profile and a converter such as Ghostscript. It will be configured as a final export step once the printer's specification arrives. Until then, send the print PDF to the printer as RGB with embedded fonts and correct boxes, which most CTP workflows convert on receipt, or convert it in the printer's prepress.

## Defaults (publisher-selected, configurable — not government mandates)
Trim 280 × 430 mm, bleed 3 mm, margins 12/10/12/10 mm, slug 10 mm for marks, minimum 200 ppi (target 300). The actual values must be confirmed with the contracted printer.

## Statutory particulars
The imprint and the masthead's registration details come from the publication profile (Settings), and preflight requires them to be complete and verified. The wording must be approved by counsel against the Press and Registration of Periodicals Act, 2023 and PRGI guidance. The system checks for presence and completeness; it does not certify legal sufficiency.

## Open items needed from the publisher
1. **High-resolution or vector logo master.** The supplied logo is 851 px wide, about 100 ppi at a 200 mm masthead width, which is below print grade. Please provide AI, EPS, SVG or PDF artwork, or a PNG at least 3000 px wide. Preflight will flag low-resolution artwork once a print logo is configured.
2. **The contracted printer's specification:** PDF/X level, ICC profile, total ink limit, bleed, crop-mark offset and minimum PPI.
