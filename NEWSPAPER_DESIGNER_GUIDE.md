# Newspaper designer guide

*Status: delivered in Phase 6 (designer foundation and text-layout engine). Template library: Phase 7. Issue workflow, versions and approvals: Phase 8. Print PDF and preflight: Phase 9.*

## Units and defaults
* Geometry is in millimetres (trim coordinates, origin at the top-left of the trim box). Type is in points.
* Template frames use grid units and resolve to mm via `resolveFrame` when an issue is created.
* Publisher-selected defaults (configurable, **not** government mandates): trim 280 × 430 mm, bleed 3 mm, margins 12 mm top/bottom and 10 mm left/right, gutter 4 mm, 4 pages (extendable in multiples of 4).

## Architecture: one text engine for screen and print
The Phase 1 plan was a Konva canvas plus a separate HarfBuzz-based glyph engine. Phase 6 instead uses **Chromium's own text engine for everything**:
* The designer canvas is real HTML/CSS laid out in physical units (`mm`, `pt`) and scaled for the screen.
* `@trieagle/layout-engine` does the newspaper logic: fixed leading, column capacity, threading across frames and internal columns, widow/orphan control, keeping sub-headings with their text, drop caps, headline fitting within the style's min/max size, and overflow reporting. It asks a `Measurer` where lines break.
* `DomMeasurer` asks Chromium itself. It finds each line end by binary search over grapheme boundaries, comparing glyph positions. HarfBuzz shaping (Devanagari conjuncts and matras), English hyphenation and kerning are therefore exactly what the browser will draw. A Devanagari cluster is never split.
* The Phase 9 print renderer runs the same engine in headless Chromium and prints with Chromium's PDF backend. Screen and paper therefore share one implementation, rather than two that must be kept in agreement.

Why: two independent text engines (canvas preview and PDF) inevitably disagree about line breaks, especially in Devanagari. A single engine makes "what you see is what prints" true by construction. `tests/e2e/layout-engine.e2e.cjs` proves it: for English, English with a drop cap and hyphenation, sub-headings and quotes, and Hindi, every column re-renders to exactly the predicted number of lines (within 0.1 pt).

Rules the engine enforces:
* **Text is never clipped silently.** What does not fit is returned as `overflow` (words, characters, lines). The designer shows "+N lines overset" on the last frame and lists it under *Checks*; preflight will block print export (`PRINT-NO-OVERFLOW`).
* Headlines shrink only within their style's `fit` range. If they still do not fit at the minimum size, they are reported, never squeezed further.
* Greedy line breaking (`text-wrap: wrap`) is used, so a run sliced at a measured line start re-breaks identically.
* Hindi: no uppercase transform, no letter-spacing, no automatic hyphenation; `lang="hi"` everywhere for correct shaping.
* Font stacks list both the Fontsource variable family name ("Source Serif 4 Variable") and the static name, and fall back within the same script.

## Using the designer
1. **Issues & Designer → New issue** (editors): publication, edition, date and template. The issue is built from the template's version in that language and pinned to that version, so later template changes never alter it. Issue numbers continue per edition.
2. Open the issue to see its four pages, each with a count of problems. Open a page to design it.
3. **Select** a block to see it in the inspector. **Drag** to move it; drag the blue corner to resize. Moves snap to column and row lines (toggle *Snap to grid*), otherwise to 0.5 mm. **Arrow keys** nudge 0.5 mm (Shift: 5 mm). **⌘/Ctrl+Z** undoes and **⇧⌘/Ctrl+Shift+Z** redoes moves and edits.
4. **Place a story:** select any block of a story slot (for example the lead headline) → *Place a story* → choose an approved, scheduled or published story in the issue's language. The headline, deck, kicker, byline, photo and caption fill their blocks, and the body flows through the slot's threaded text frames. The page keeps a *snapshot*: if the story is edited later, the page says so and you re-place it deliberately.
5. **Threads:** in a text frame's inspector, *Continues in* links it to another frame; *Columns inside the frame* sets internal columns. Loops are refused. Deleting a middle frame joins its neighbours.
6. **Add** text frames, headlines, photos, captions and rules from the toolbar. Photos come from the media library; the inspector shows the effective resolution at the printed size and warns below 200 ppi.
7. **Checks** (right-hand panel) lists overset text, headlines that do not fit, text beyond its frame, low-resolution photos, stories edited since placement, an incomplete imprint and unverified registration details. Click a check to select the block.
8. Saving is automatic. Every save names the page revision it was based on. If someone else changed the page first, nothing is overwritten: the designer offers to reload.

## Protected zones
Masthead, imprint, advertisement zones, corrections and classifieds come from the template as protected. Without `designer.edit_protected_zones` they cannot be moved, resized, hidden, reordered or deleted. With it, every change is recorded in the audit log (`designer.protected_zone.edit`). New mastheads, imprints and ad zones cannot be created in the designer.

## Locked and editable states
* A locked block cannot be moved until it is unlocked; unlocking and moving can happen in one step.
* Issues can be edited only while *Draft* or *In design*. From review onwards, changes go through issue versions (Phase 8). Issues are versioned rather than overwritten.

## Designs per page, uploads and the reference layer (2026-11-28)
**Choosing designs.** When you create an issue, pick any approved design (designs limited to certain editions only appear for those editions). On the issue page, *Page designs* lets you:
- give one page a page from another design, in English or Hindi (a Hindi page in an English issue takes Hindi stories);
- apply one design to every page;
- move a page, or duplicate a page's layout onto another page (stories are not duplicated);
- save the whole issue as a reusable design (it goes to the Super Admin for approval).
Page 1 always keeps the masthead.

**Uploading a design.** *Design library → Upload a design* takes a PDF (best), PNG, JPEG or SVG.
1. The original is kept unchanged.
2. For PDFs the system reads the real text and image layer and suggests regions (dashed). Images and SVGs have no text layer: draw the regions yourself.
3. In the reconstruction editor, check every region: drag to draw, drag to move, use the corner to resize, and set type, columns, story group, "set over the photograph" and page language. The original stays underneath as a reference layer.
4. *Build editable template* creates the template (frames you can fill and edit). Open it from the library to preview, then *Submit for approval*.
5. The Super Admin approves it; it then appears in the design picker.

**Reference layer.** Pages built from an uploaded design have an *Original artwork* slider in the designer toolbar. It shows the original page faintly under your page for comparison; it is never printed or published.

**Hindi in uploaded PDFs.** Many Hindi newspaper PDFs use legacy fonts (Kruti Dev, Chanakya, 4C…) that store Devanagari as Latin characters. The library detects this and never reuses that text; type or paste stories in Unicode.


## Writing your own story, photo and advertisement on the page
You do not need the Articles module. In the designer:
1. Click a story space on the page (for example the lead headline) → **Write story here**.
2. Type the headline, optionally a label, sub-headline and byline, then the story (a new line starts a paragraph; a line starting `## ` is a small sub-heading).
3. **Upload / choose photo** → **Upload new** picks a file from your computer; add a caption.
4. **Save on the page**. If anything is too long for its space, the page lists it under Checks; shorten it or enlarge the frame. Nothing is cut off silently.
5. Advertisement: click an advertisement space (or **+ Advertisement** to add one), type the advertiser, then **Upload / choose advert image**. It always prints under the ADVERTISEMENT label.
6. Your own text in any frame: **+ Text frame**, then type in **Story text**.
Auto-fill never replaces what you wrote.
