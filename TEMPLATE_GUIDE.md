# Template guide

The library contains **100 original families** (status: complete, Phase 7). Each family has an English and a Hindi variant (200 configurations), and every variant has four complete pages: Front, National & State, City & Regional, Back.

## Distribution (enforced by `CATEGORY_QUOTAS`)
| Category | Code | Families | | Category | Code | Families |
|---|---|---:|---|---|---|---:|
| Traditional Indian | TRI | 15 | | Bold Headline | BLD | 5 |
| Classic English | CLE | 10 | | Business & Financial | BIZ | 5 |
| Modern | MOD | 10 | | Sports | SPT | 5 |
| Premium Editorial | PRE | 10 | | Political & National | POL | 5 |
| Hindi Regional | HRG | 10 | | Minimal | MIN | 5 |
| Hindi Traditional | HTR | 10 | | Weekend & Special | WKD | 5 |
| | | | | Evening | EVE | 5 |

Family keys look like `TT-<CODE>-NNN`, for example `TT-CLE-001`.

## How the library is built
* **TT-CLE-001 "The Ledger"** is hand-built (`families/tt-cle-001-ledger.ts`) and serves as the reference.
* The other **99 families** come from a **newspaper layout grammar**:
  * `families/grammar.ts`: a page is a guillotine partition of the modular grid into editorial *modules*: lead (photo above, below or beside the headline, or a magazine-style overlay), secondary story with or without photo, briefs, opinion, photo, pull quote, data box, index, advertisement, classifieds, corrections, imprint, masthead, folio, breaking strip and promo strip. Partitions cannot overlap, and each module expands into kicker, headline, deck, photo, caption and text blocks following newspaper conventions.
  * `families/archetypes.ts`: front-page ideas (lead with rail, centred lead, banner photograph, twin leads, photo-beside lead, stacked lead, briefs column, magazine cover), inside-page ideas (lead with editorial column, three columns, feature, grid, investigation, photo-led) and back pages (sport plus business rail, classifieds, imprint). Proportions come from a seeded random source; categories bias the choices (sports and weekend are photo-led, political favours twin and centre leads, minimal uses four columns with wide margins).
  * `families/themes.ts`: palette and typography per category, with two or three variants each. Hindi is an adaptation: Devanagari faces only (Noto Serif/Sans Devanagari, Mukta, Hind, Tiro Devanagari Hindi), body leading 1.4×, no tracking or uppercase, and headline modules one row deeper.
  * Headline module heights are calculated from lines × leading at the theme's sizes, so headlines have real room.
* `scripts/generate-library.ts` searches seeds so that every family is valid, passes the design lint (text frames ≥ 3 rows, photos ≥ 4, headlines ≥ 2) and is **< 0.78** similar to every other family, mirror images included (the gate is 0.82). It writes `families/library-defs.ts` (key, name, category, theme, seed). The library then builds deterministically from those definitions.
* Names are original design and craft words (Kalash, Jharokha, Meridian, Atelier, Shilalekh…), not the titles of existing newspapers.
* All typefaces are self-hosted OFL fonts (Fontsource) loaded by the admin and, from Phase 9, the print renderer. `tests/e2e/templates.e2e.cjs` fails if any template face is not installed or not loaded on a rendered page.

## Statutory particulars (not "government templates")
Indian law does not prescribe newspaper layouts or typography. What it requires are particulars, which every family carries as protected zones:
* the registered title (masthead from the publication profile);
* the date and issue details;
* registration details;
* the imprint naming owner, printer, publisher, editor and places of printing and publication (Press and Registration of Periodicals Act, 2023; PRGI), with wording from the publication profile, which counsel reviews;
* clearly labelled advertising.

The compliance engine (Phase 10) checks each issue before print. The templates are **not** described as government-approved.

## Adding a hand-built family
1. Create `packages/template-schema/src/families/<key>-<slug>.ts` exporting a `FamilySpecInput`, using `tt-cle-001-ledger.ts` as the reference.
2. Fill in the `identity` block, mark protected zones, and adapt the Hindi variant as above.
3. Add it to `TEMPLATE_LIBRARY` and run `npm test -w @trieagle/template-schema`. The audit rejects it if it duplicates any existing family.
4. Run `npm run db:seed` to sync it; only changed variants get a new version.

## Automated gates
* `validateFamily` checks schema, page roles and order, grid bounds, overlaps, style and colour references, protected zones, masthead, imprint, ad labels, Hindi typography and thread order.
* `familySimilarity` compares structure only (colour, fonts and text are ignored) and is mirror-aware. A score ≥ **0.82** means the family is a duplicate and is rejected.
* `auditLibrary` → `complete: true` only when 100+ valid families meet every quota with no duplicates.

The admin **Templates** gallery (`/templates`) shows every family with EN/HI previews of all four pages, filters by category and searches, and offers a detail page with typography specimens in the real fonts, the palette and the identity notes. *New issue with this template* starts an issue from it.

## Official design and custom designs (2026-11-28)
- **TT-REF-001 "TriEagle Times — Official"** is the publisher's own design (rebuilt from `reference-designs/trieagle-times-1.pdf`). It ships with the library, outside the 100-family quota, with the masthead composition `trieagle-official` (logo, red-ruled ears, blue issue strip), blue folio bars (`FOLIO.props.variant = 'blue-bar'`), dotted rules (`RULE.props.style = 'dotted'`) and headlines set over photos (`layer: 'overlay'`, `props.textShadow`).
- **Custom designs** (`TT-CUS-####`) come from three places: *Duplicate* in the library, *Save issue as a reusable design* on an issue, and *Build* in the design library. They start as **Draft**. *Submit* → **Awaiting Super Admin approval** → **Approved** (usable for issues) or **Not approved**. Editing an approved design creates a **pending version**; issues keep using the approved one until the Super Admin approves the change.
- Spec additions: optional exact frame `mm: {x, y, width, height}` per block (wins over the grid frame); optional page `language` (bilingual designs); grids up to 24 × 192; custom designs with fewer than four pages are *page designs* that can be applied to individual issue pages.
- `familyFromPages()` (template-schema) turns concrete pages into a valid family, deriving the other language's typography with that script's faces.
- Fonts available to templates: Source Serif 4, Merriweather, Playfair Display, Inter, **Anton, Oswald, Arimo, Tinos** (Latin) and Noto Serif/Sans Devanagari, Mukta, Hind, Tiro Devanagari Hindi (Devanagari). Hindi styles must use a Devanagari face.
