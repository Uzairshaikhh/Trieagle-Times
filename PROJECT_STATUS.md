# PROJECT STATUS — Trieagle Times

_Last updated: 2026-12-16 · all phases built · LIVE at https://trieagletimes.com and https://admin.trieagletimes.com · whole-page translation into 21 Indian languages, automatic Hindi, direct Super Admin publishing, dates, new Shorts layout_

## Photo correction fix (2027-01-02)
- A light blue photo (Welspun story) came out pure white. Cause: `analyse()` in `apps/worker/src/image-pipeline.ts` read `sharp(...).greyscale().stats()`, but sharp's stats() describes the input before the pipeline — it measured the red channel only (brightness 24 instead of 160), so the photo was "underexposed", lifted ×2.4 and washed out. Sharpness (convolve → stats) had the same flaw. Fixed by writing the grey/edge images out before measuring (sRGB, alpha flattened on white). New safety net: if a correction moves average brightness by more than 60 or adds 25 % pure white/black, it is discarded and the photo used as uploaded (warning in the report). Colour balance now only for mild tints (14–40); strong deliberate colour (logos, brand blue) is left alone.
- Immediate fix: the two washed-out photos (76453fbd Welspun, 74c62cfb IPRS story) were switched to their originals, then all 113 photos the faulty measurement had corrected were re-processed (audit `media.reprocess`).

## Masthead v2 (2026-12-31): live
- Publisher's new masthead (the old one misspelt "INVESTIGATION"). Master = their 2764 × 632 file untouched (`brand/masters/trieagle-times-masthead-banner.png`; v1 kept as `.v1.png`). Derived `brand/derived/masthead-banner-v2.jpg` = the sharp design x 529–2234 with 54 px of top decoration and 10 px of the bottom gold line trimmed (no text touched) = 1706 × 568 px, so it fills the existing 234 × 77.84 mm box at its true shape and nothing on any page moves. New file name so no cache shows the old one. TIMES box proportion checked against the previous design (within 2%: not stretched).
- Issue No. 3 had been reopened by the publisher; republishing makes the print PDF and e-paper with v2. The translator container was paused during the urgent deploy and resumes automatically after No. 3 is published.

## More upgrades (2026-12-31): IPR desk, headlines, follow links, listen, ad results, public notices, uptime
- **IPR desk on the homepage.** New section layout "desk" (Admin → Homepage → layout "Big desk"): about 16 stories (lead + 4 photo stories, a row of 4, a two-column headline list) and topic buttons (Trademark, Patent, Copyright & piracy, Counterfeit, GI tags → section search). English IPR section switched to it; the Hindi homepage got an IPR section (it had none) near the top.
- **Website headlines.** Headlines typed in CAPITALS are shown on the website in the house title case (`displayHeadline`, shared): names, brands and abbreviations keep the story's spelling (TIBCON, NCLT, GST). Stored headline and print unchanged.
- **Follow links.** Settings → Social media was empty (no follow buttons anywhere). YouTube (@trieagletimes, verified) and Instagram added by a system step (audit `settings.social.update`); Facebook left for the publisher to paste (Facebook blocks automated checks).
- **Listen to this story.** Story pages read the headline, summary and text aloud with the reader's own device voice (Web Speech API; English and Hindi voices on Android, iPhone, Windows, Mac). Free, no server work; hidden where the device has no voice.
- **Ad results report.** Advertisements → "Results report" per ad (`GET /web-ads/:id/report`): times seen, clicks, click rate, day by day, English/Hindi split; "Print / Save as PDF" for the advertiser.
- **Public notices.** Admin → Public notices (Commercial; ad_bookings permissions): legal notices, change of name, lost documents, tenders; drafts, publish/unpublish, optional end date, delete. Website /en/notices and /hi/notices with kind filter, one page per notice, footer link. Shown exactly as typed, never translated, never in news sections. Table `public_notices` (migration `20261231200000_public_notices`).
- **Site-down alert.** `.github/workflows/uptime.yml`: GitHub checks the website, Hindi site, admin and API every 30 minutes (3 tries); a failed run emails the GitHub account. Free (public repository).
- **Off-server backup: NOT yet running.** Backups (database dumps every deploy and nightly 02:00, 3.2 GB of files) are only on the server. The office pull (`infrastructure/office-backup/`) is ready but its login was never created; needs the publisher at the office computer (see the steps given on 31 Dec).

## Publish fix (2026-12-31)
- Issue No. 3 was published at 12:12 IST, but repeated Publish clicks (publishing takes about a minute) each passed the status check, rebuilt the e-paper and reset it to DRAFT, then failed with "approve_publish is not possible while the issue is published". The e-paper was restored by a system step (audit `epaper.restore`). Fixes: one workflow move per issue at a time (`IssueWorkflowService.busy`, 409 IN_PROGRESS), and `epaperAssets` keeps an already-published e-paper public. The automatic Hindi edition of No. 3 did not start (no log); the publisher can use "Make Hindi edition now" on the issue page.

## Newsroom upgrades (2026-12-30/31): Hindi quality, repeat warning, topic pages, breaking-news alerts
- **Hindi translation quality** (live 31 Dec). Cause found by testing the live engine: IndicTrans2 reads CAPITALS headlines as names and spells them in Devanagari ("रेड ट्रिगर्स मल्टी-स्टेट प्रोब"); the same headline in normal case translates correctly. `unshout()` (`packages/shared/src/translation.ts`) puts shouting text into normal case first, taking each word's spelling from the story (names, brands, abbreviations kept). The glossary was only used for warnings and was empty: `applyGlossaryFixes()` now replaces listed wrong forms (`translations["hi~fix"]`, whole words only) after translation; feeding Hindi into the English input was tested and garbles sentences, so it is never done. `joinInitials()` writes डी. आर. आई. as डीआरआई. Admin → Translation glossary has a "Wrong Hindi forms to replace" field. Starter list of 26 legal/IPR terms added by a system step (audit `glossary.seed`; removable). `AUTO_HINDI_VERSION = 't3'` is stored with each machine copy's hash: untouched automatic Hindi copies made earlier are re-translated in the background, newest first, one at a time (≈205 copies; slugs unchanged; hand-edited copies never touched). Workers (`worker`, `media-worker`) must be recreated when translation code changes: `docker compose up -d --no-deps --force-recreate worker media-worker`.
- **Possible-repeat warning.** `POST /articles/similar` (`articles/similar.ts`): TF-IDF over headline (×3), sub-heading, summary and the start of the text, on this server. Calibrated on the live archive: ≥0.45 "Likely the same story", 0.30–0.45 "Similar". Shown on New story (as you type), in the story editor (unpublished stories) and on Import stories (column "Already covered?"; likely repeats are left out unless "Import anyway" is ticked). Reporters see only published stories and their own drafts. The archive already holds a few repeats (FDA nutrition labels ×2, Bajaj Finance impersonation ×2, Nagpur hospital FIR ×2, Trade Marks Amendment Bill ×2): left as they are for the desk to decide.
- **Topic pages.** Admin → Topic pages (`/topics`, permission tags.create) suggests names that run through several published stories and appear in at least two of their headlines (`taxonomy/topic-suggest.ts`; courts, police, places and common words excluded). "Create topic page" tags the chosen English stories and their Hindi versions (`POST /topics`, audit `topic.create`); the website's /en/topic/… and /hi/topic/… pages list them with a one-line intro. Remove a topic on the Tags page (stories untouched).
- **Breaking-news alerts** (Web Push, own VAPID keys in the server `.env`, generated on the server; `web-push` 3.6.7, MPL-2.0). Website bell "Breaking news alerts" in the top strip (`AlertsButton.tsx`, `public/sw.js`), per language, hidden where the browser can't do it. Editor: "Breaking-news alert" panel on published stories (permission articles.publish) sends by hand, confirm first, at most once per story per 6 hours; gone subscriptions are removed. Tables `push_subscriptions`, `push_alerts` (migration `20261231100000_push_alerts`, additive). Nothing is sent automatically. Deploy script with migration + web: `/root/swap-deploy-migrate-all.sh`.

## Photo watermark (2026-12-30): live
- "TRIEAGLE TIMES" mark over every photo on the public site (`components/news/Watermark.tsx`, CSS `.tt-wm` in `globals.css`): white serif capitals with a shadow, sized to the photo (container units), bottom-right (top-right on shorts, gallery covers and photo tiles, whose text sits at the bottom; fixed corner in the full-screen viewer). It's a layer, not burned into files: print, e-paper, admin, link previews and stored photos stay clean; remove by deleting the component uses. Not on ads, logos, reporter photos or e-paper pages. Hidden when printing.
- Deploy: new `/root/swap-deploy-webonly.sh` swaps only the web container (zero downtime).

## Picture and video protection (2026-12-29): live
- Publisher's request: readers can read, comment and download the e-paper PDF, but not save pictures or videos. `MediaGuard` (web layout) blocks the right-click / long-press menu and dragging on img/video/picture/canvas, Ctrl/Cmd+S, and (best effort, Windows Chrome/Edge) clears the clipboard after Print Screen. CSS turns off the iOS long-press callout and hides media when a page is printed or saved as PDF. Text stays selectable.
- Videos and shorts: `controlsList="nodownload"`. Server: `refuseDirectOpen` (`common/http/direct-open.ts`) answers 403 VIEW_ON_SITE when a picture (`/files/...`) or video (`/public/video-file/...`) address is opened on its own in a tab (Sec-Fetch-Dest document + Sec-Fetch-Site none/cross-site), with `Vary: Sec-Fetch-Dest` so the browser can't reuse its cached copy. Pages, the admin (same-site) and crawlers or link previews (no Sec-Fetch headers) are unaffected. The e-paper PDF download is untouched.
- Limits: device screenshots and screen recording can't be blocked by a website; YouTube embeds follow YouTube's rules. Verified live: 13 checks pass (photos show, video plays, shorts play, e-paper PDF downloads).

## Speed check (2026-12-29): live
- Measured live (simulated slow 4G phone): homepage shows in 0.6 s (LCP 0.58 s), e-paper in 1.0 s, layout shift 0. Server answers in about 0.2 s.
- Video and short tiles now get `thumbnailSrcset` (640/828/1024 px copies) with fitting `sizes` (`public-content.service.ts`, `Blocks.tsx`, `ShortsFeed.tsx`), so a 168 px short no longer downloads the 1024 px picture (~280 KB each, 12 on the homepage).
- English e-paper language tabs use the device font for the Hindi label (`tt-sysfont`), saving a 100 KB Hindi font download on English e-paper pages.

## Delete draft articles (2026-12-28): live
- Articles and My Stories lists have a "Delete draft" button on each draft or rejected story that has never been published (`ArticleList.tsx`, `data-testid="delete-article-{id}"`). It asks first, then calls `DELETE /articles/:id`; the automatic Hindi version goes with it. The Super Admin also sees "Delete" on other stories. Users without `articles.delete` (editors, reporters) see no button. A story placed on a newspaper page must be taken off the page first; the list shows the reason. Tests: `admin-cms.e2e` 37/37.

## Masthead banner (2026-12-24): live
- The publisher's own masthead banner on every front page, English and Hindi. Source: their file 3.0.png (2764 × 632), kept untouched as `brand/masters/trieagle-times-masthead-banner.png`. The page uses only its sharp design (x 430–2330 = 1900 × 632 px; the blurred side filler is left out) as `brand/derived/masthead-banner.jpg` (JPEG q92 4:4:4), drawn full width at its true shape, 234 × 77.84 mm (about 206 dpi), with a 7 mm navy date bar (white text) under it. That was the publisher's choice: option 1. The centred 161 × 53.55 mm version was tried and judged shabby. Masthead block = 77.84 + 7 + 1.5 = 86.34 mm. Live issue No. 3 page 1 was updated (19 elements moved). An earlier file was rejected because it was itself stretched about 49% wider (TIMES box 4.57 : 1 against 3.07 in the logo); check new files the same way. The date bar shows issue, city, date, pages, price and editor.
- `bannerLayout`/`withBanner` (`page-tools.ts`) give the masthead that height and move what lies below it down. Headlines, labels, captions, bylines, rules and ad spaces keep their exact size; only story text frames, photos and boxes give up the room. An even scale had made one headline on issue No. 3 too short for its text. This happens on new issues, Apply design, Change page design and blank front pages; the composer's design boxes move the same way. Older issues: "Use the masthead banner on page 1" (`POST /newspapers/:id/masthead-banner`). Live issue No. 3 page 1 was updated on request (19 elements moved; audit `issue.masthead.banner`). Published issue No. 2 is unchanged until reopened.
- The social corner is hidden while the banner is on (the banner carries the website and handles). Switch: `MASTHEAD_BANNER_ON` in `page-tools.ts`.
- Tests in `compose.e2e`: exact geometry, natural shape, date line, nothing under the masthead, both designs, and the button. All affected suites pass (313 checks).

## Icons and copy / paste in the designer (2026-12-23)
- **+ Icon** (toolbar): Instagram, Facebook, X, YouTube, WhatsApp, Telegram, Threads (Simple Icons, CC0; the marks stay their owners' trademarks), plus website, email, phone and location (drawn for the project). Options: brand colour, black, white or any colour; text beside the icon (e.g. a handle or number); size 5–20 mm. Stored as a BOX with `props.icon / iconColor / label` and drawn as SVG, so it prints as vectors. When an icon is selected, the inspector has an Icon editor. LinkedIn is not offered (removed from Simple Icons at LinkedIn's request).
- **Copy / paste:** ⌘/Ctrl+C copies the selected element; ⌘/Ctrl+V pastes it on any page or issue (kept in this browser's storage). A copy is stand-alone: story links and automatic-layout notes stay behind. An image pasted from the clipboard is uploaded to the Media Library and placed on the page.
- Tests: `compose.e2e` adds a WhatsApp icon with a number, copies it to page 2, and pastes an image from the clipboard.

## Stories are never squeezed to fit (2026-12-23)
- Publisher's rule: when a story is longer than its space, its text keeps the design's size, line spacing and paragraph spacing. The page shows "N lines do not fit"; the way out is to shorten the story or Continue article. Auto fit (`fitGroup`) and Compose page (`composePage`) no longer try smaller or tighter body variants, no longer push the headline to its minimum to make room, and no longer enlarge headlines or add paragraph or line spacing for short stories. Only the photo may give or take room.
- Headlines still fill their own box within the design's size range (part of each design); they are never changed to fit the story text. Column balancing at the foot of the columns is unchanged.
- **The editor's story never vanishes:** `composePage` keeps the story placed in a space even when it is too long, laying it out at full height and reporting the lines that do not fit. Before, it was taken off the page once squeezing was removed. Live issue No. 3, page 4: the story was restored from the audit trail (`issue.story.restore`). Pages 1–3 kept their stories as text edited on the page. Unit test in `compose.test.ts` fails on the old composer; `compose.e2e` places a long story in a lower space and runs Compose page.
- Tests: `autofit.test.ts` (long and slightly long stories keep 9.5/leading/spacing; the overflow is reported, never dropped); `auto-layout.e2e` (placing in Auto mode keeps the design size).

## Fill columns, house text size, fitting fix (2026-12-21)
- **Fill columns** (designer toolbar). Choose any columns, what to fill them with (colour, text box, headline, photo, advertisement space, caption, rule, outlined box), the height (free space, whole column, or from–to mm) and a colour. Neighbouring columns become one element on the exact column grid. Colour and outline blocks are created at layer −5 with `props.background` and do not block Auto mode composition. Text boxes and headlines can carry `props.fill`. The inspector has a Fill colour control. Colours render only as plain #hex. The page sheet is `isolation: isolate`, so blocks behind are drawn on it, not under it.
- **House text size:** text frames (bodyText and bodyOpinion) in every design are 9.5 pt on 11.5 pt in English and 9.5 on 12.5 in Hindi; Devanagari needs at least 1.3× (`houseType`/`HOUSE_BODY`). Text frames drawn in any issue get the same size. Text already on existing pages keeps its size until a design is applied again.
- **Fixes:** converted designs (Ledger, Official) and "change columns" set a text frame's internal text columns to the grid columns it spans, enforced by a design test. Fitted frame heights were rounded down by up to 0.005 mm, losing the last line ("does not fit" with empty space below). Heights now round up and line counting tolerates 0.06 pt; a regression unit test fails on the old code.

## Website speed (2026-12-20)
- Measured on the live site (Chrome, simulated phone): the server answers in about 10 ms (API) and builds a page in about 60–130 ms, so the time went to downloads on phones.
- Phones with ~3× screens fetched 1400 px photos for 358 px boxes. `phoneSizes()` (`apps/web/lib/image-sizes.ts`) asks for two thirds of the width there, so the photo comes at about 2×. It is used for story photos, article images, the photo strip and banner ads. There is a new 828 px on-demand copy (`w828`), and on-demand copies are now WebP q70 (stored as `-w{N}q70.webp`).
- Hindi pages no longer load Mukta 600; semibold uses 700, about 100 KB less.
- Result, largest content shown: home on normal 4G (9 Mbps) about 1.0 s on a phone and 0.7 s on desktop; Hindi home 2.1 s; article 0.5 s. On slow 4G (1.6 Mbps): home 4.2 s (was 5.6 s), Hindi 4.7 s (was 6.9 s). What remains on slow connections is the home page's own size: about 125 KB compressed HTML with every section, plus about 140 KB of framework JavaScript.

## Blank pages, changing a page's columns, continued stories stay put (2026-12-18)
- **Blank page to design by hand:** "Make blank" under each page on the issue screen, or "Make this page blank" in the designer's page settings (`POST /newspapers/:id/pages/:n/blank`). It keeps the masthead, page strip, imprint and corrections box and removes everything else. Stories are taken off and stay available; jump lines pointing to or from removed frames go too; Auto mode is switched off for the page. A booked advertisement on the page is refused. "Blank after" and the "Blank" kind of Add pages now keep the page strip, with Auto mode off.
- **Frames drawn by hand take stories:** select a headline, text, photo or caption frame, then **Use for a story** → New story space / Join a story space. The frames of one space take one story from Articles together.
- **Changing Columns in Page settings re-lays the page** (`apps/admin/lib/relayout-columns.ts`). Each element's column edges move to the nearest edges of the new grid in order; edges off the grid move in proportion. With too many side-by-side parts, only extra threaded text frames are merged away. Locked elements stay. Auto mode then composes the page again. Before this, only the guides changed.
- **Composer:** spaces holding the rest of a story continued from an earlier page are fixed. Other spaces flow around them and never run into them; this showed as overlaps on added Hindi pages at 4 columns. Unit test in `compose.test.ts` fails on the old composer.

## Every page in 4 columns; more headline fonts and text colours (2026-12-18)
- **4 columns on every page of every design** (`HOUSE_COLUMNS` in `packages/template-schema/src/families/scale.ts`). The 99 generated families are built at 4 columns. An arrangement that does not work at 4 columns, or that comes out nearly the same as an earlier family, takes the family's next arrangement (same theme, fonts and category; deterministic; `buildLibrary` in `index.ts`). The hand-built Ledger (6 columns) and Official (10 columns) are converted by `familyToColumns`: column edges move to the nearest of the 4-column edges in order, and where a page has 5 side-by-side parts, one extra frame of a threaded story is merged away. All 101 designs validate; the library audit passes (100 families, quotas, no near-duplicates).
- Existing issues change when a design is applied again ("Apply to all pages", keep the stories).
- **Fonts:** 26 more free, self-hosted faces (static files, so print embeds TrueType). English headline faces: Bebas Neue, Roboto Slab, Libre Baskerville, Lora, PT Serif, Abril Fatface, Archivo Black, Montserrat, Bitter, DM Serif Display, Libre Franklin, Barlow Condensed, Fjalla One, Alfa Slab One, Roboto Condensed, Poppins. Devanagari and English: Teko, Martel, Eczar, Rozha One, Khand, Rajdhani, Baloo 2, Laila, Yatra One, Sarala. The single list is `FONT_LIBRARY` (`packages/template-schema/src/fonts.ts`), with weights and italics; `apps/admin/lib/fonts.ts` loads the same files; `css.ts` has fallback chains with Devanagari.
- **Designer text style:** the font menu is grouped into Headline faces and Reading faces, each name shown in its own face. It adds Weight (only weights the font has), Italic (where the font has one), CAPITALS (English) and Text colour (16 swatches plus any colour).

## Delete an advertisement space in the designer (2026-12-18)
- Select an advertisement space on a page → **Delete advertisement space** (or the Delete key). Anyone who designs the page may do it; it is audit-logged (`designer.protected_zone.edit`). The masthead and imprint stay protected.
- A space holding a **booked** advertisement is refused (`AD_BOOKED`): remove the booking first (Print advertisements).
- In Auto mode the page is composed again straight away, so its stories take the room. A small gap no story fits gets the paper's own house ad, as everywhere. Deleting that filler does not re-compose, so it stays deleted.
- Tests: `designer.e2e` (designer deletes an unbooked ad space; masthead still refused), `issues.e2e` (booked space refused), `compose.e2e` (browser: button, re-compose, stories end below the old ad space, no overset).

## Page size 10 × 15 inches (254 × 381 mm) (2026-12-18)
- **House trim is now 254 × 381 mm** (was 280 × 430 mm), 3 mm bleed, same margins. Set in `packages/template-schema/src/families/scale.ts` (`HOUSE_TRIM`), `DEFAULT_PRINT_SPEC`, the design-library "house trim" target and the image-upload fallback.
- **Every library design and the official design keep their layout** (same columns × rows) and shrink in proportion. Headline modules are still sized on the page they were drawn for (`DRAWN_FOR` 280 × 430), and **display type above 12 pt shrinks by 381/430 ≈ 0.886** (`scaleDisplay`), so headlines keep their line count. Body text, captions, kickers and labels keep their size. On the next seed/migrate run the library gets new template versions automatically.
- Narrowest body column rule lowered from 38 mm to 34 mm: six columns on a 10-inch page are about 36 mm.
- **Existing issues:** "Apply to all pages" may now change an issue's page size (masthead and placed-ad checks run first, so a refusal never leaves mixed sizes). Changing one page alone to another size is still refused, and the message points to "Apply to all pages". New issues are made at 10 × 15 in.
- Designs uploaded to the design library before this change stay at the size they were saved at.
- Tests: `redesign.e2e` gains an issue resized from 280 × 430 to 254 × 381 with its stories kept. Size checks updated in `designer`, `print`, `auto-layout` and `design-library`.

## Reopen, redesign keeping stories, old issues in the e-paper (2026-12-16)
- **Reopen for changes** (Super Admin; reason required; new version): PUBLISHED → IN_DESIGN. Readers keep the published e-paper; republishing replaces the print PDF and e-paper (and remakes an unpublished Hindi edition).
- **Change page design — Keep the stories** (default on, `keepStories`): page's stories back into the new spaces by importance (lead first), continuations re-linked, typed briefs/opinion copied to spaces of the same kind, own advertisements carried to the new ad zones (largest first); what finds no space is listed. "Apply to all pages" does it page by page in order. Used to turn 6-column Toran inside pages into 5-column Ikat pages (front page is Ikat). Future issues: choose Ikat (5 columns on every page).
- **Upload an old issue** (E-paper Archive page; Super Admin): PDF ≤ 65 MB → page images rendered on the server with pdf.js (1800 px + thumbnails), PDF kept for download, page text kept for search (old non-Unicode Hindi pages are images only); listed in the English/Hindi e-paper by the edition with its dates/number; deletable. `POST /epaper-archives/import`, `DELETE /epaper-archives/:id/import`. The same PDF under Design library becomes a design.
- Tests: `tests/integration/redesign.e2e.cjs` (23: reopen rules, 6→5 columns keeping stories, upload/list/images/search/duplicate/delete with the real TriEagle Times 1.pdf). Tests with fixed December dates moved to today's date (auto-fill only uses stories within an issue's dates).

## Automatic Hindi newspaper (2026-12-16)
- **When an English issue is published, its Hindi edition is made and published by itself** (same switch as automatic Hindi stories; IndicTrans2). `apps/api/src/print/hindi-issue.service.ts`:
  1. copy: Hindi publication (same frequency) and edition (same slug, created if missing), same issue number/dates, the design's Hindi variant (same page indexes), every block copied (geometry, threads, ads, photos); styles from the Hindi variant by style key (else Devanagari face, deeper leading); each story → its Hindi version (story group) — a story without one gets an APPROVED automatic Hindi version (`hindiVersionFor`, packages/database), published later with the English story; text typed on the page, box titles and kickers translated (kickers use the section's Hindi name); English continuations dropped (spaces freed).
  2. layout in the server's own browser: admin `/print/[id]/layout` (`lib/issue-layout.ts`) — each page composed like Auto mode with its own stories only (added pages: further approved Hindi stories), overflowing labels set up to ⅓ smaller, stories continued (largest free space; a page added at the end if none). Scoped **layout token** (`x-tt-layout`, `common/layout-token.ts`): that issue only, its page routes only, unpublished only, permissions ⊆ issues.read/update + designer.use of the person who published the English issue.
  3. publish through the normal workflow (preflight, compliance, final PDF, e-paper) → **हिंदी ई-पेपर**. Anything that blocks → the issue stays a draft, state NEEDS_ATTENTION with the reason, Super Admin notified.
- Issue page: "Hindi edition" panel (state, link, "Make Hindi edition now/again" for unpublished); Hindi issue links back. Endpoints `GET/POST /newspapers/:id/hindi-edition`.
- Fixed on the way: server thread head (`threadHead`, page-tools) prefers the frame holding the text (continue/place/autofill picked an empty unlinked frame); composer clamps boxes < 2 mm.
- Migration `20261215100000_auto_hindi_issue` (newspapers.auto_source_id/auto_state/auto_note). Deploy: `/root/swap-deploy-migrate.sh` (runs the migrate container between build and swap; additive, no downtime).
- Hindi publication profiles: Hindi registration line and imprint entered 2026-12-16 at the publisher's request; publisher re-verified registration.
- Test: `tests/integration/hindi-edition.e2e.cjs` (28 checks, stand-in engine: normal and 9× longer Hindi, continuation p.1→3→5→6→7, added pages filled, preflight clean, Hindi e-paper).

## Automatic page composition (2026-12-14): live
- Designer composes a page by itself in Auto mode (page with at least one story opened; story placed/removed; continuation arriving). "Compose page" button re-runs it. Manual mode (Auto mode off) leaves a page alone.
- Engine `packages/layout-engine/src/compose.ts` (`composePage`): keeps the selected design (grid, styles, masthead, adverts, each space's arrangement — photo beside / photo on top / headline-photo-text / text). Lead story complete first (text beside the photo, then across the full width under it; long headline across the top). Remaining spaces start where the space above ended; each gets the best approved story that fits COMPLETELY (never cut; editor's placed story kept if it fits; stable on re-run). Spare room → bigger photos (≤ natural size, ≤ ⅓ cropped), more open setting (≤ +18 % leading, paragraph space), pull quote (a sentence of the story); holes ≥ 15 mm → paper's own house ad (AD_ZONE `composeFiller`). Widow control under photos. Empty narrow spaces are merged into a neighbour.
- Admin `apps/admin/lib/compose-page.ts` (planCompose/applyComposition, remembers each space's design in `props.composeDesign`); API `GET /newspapers/:id/pages/:n/compose-pool` (candidates with full text and photo sizes; stories continued to/from another page excluded).
- Tests: compose.test.ts (9, Kalash p.1 geometry), tests/e2e/compose.e2e.cjs (74 checks: long lead small/large photo, short lead, many stories, nothing else fits, lead longer than page, Hindi; PDF via preflight has no overset).
- 2026-12-15: photos are set at exactly the design's photo frame (`photoBox` from the page template, smart crop; never enlarged beyond it). "Make PDF without watermark" in Print production (Super Admin / print-export permission; PROOF issues too). "+ Folio" button in the designer toolbar (FOLIO is a creatable block type). Fixed: when a lead uses only one text frame, the frame holding the story stays the thread head (was hidden — story silently vanished, no overset shown); "Add a page and continue" now continues from the page where the chain ran out of room (3+ page continuations end complete). auto-layout.e2e 54/54, compose.e2e 74/74.
- 2026-12-15 (evening): **Columns end on the same line** — the story's last frame is balanced (`flowText` option `balance`, default on; widow rules relaxed only when they alone prevent it), then each shorter column is finished with extra space at paragraph breaks (≤ ½ line each) and slightly opened leading (≤ 15 %, `PlacedRun.extraLeadingPt`, rendered by `runCss`). Very short columns (~4 lines) may still differ by one line. **Problems are easy to find:** red problem bar above the designer page with "Show it" (selects + scrolls), larger overset label inside the box, preflight/publish problems link "Show on page N →" (`?block=` opens the designer with it selected). Tests: 421 checks across 9 suites.
- 2026-12-15 (later): PDF download fixed — the admin's Download button now opens a short-lived signed link (`POST /exports/:id/link` → `GET /exports/:id/file?exp&sig`, 10–20 min) so the browser downloads the file itself (progress shown, never blocked as an automatic download). Clean PDFs are named `…-clean.pdf`. Tested: print.e2e 35/35, compose.e2e 75/75 (real browser download, twice), approval.e2e 63/63.
- Live fix same day: production image HOME=/tmp (Chromium print/e-paper PDFs failed to start).
- Deploys now swap api/admin with no downtime (/root/swap-deploy.sh on the server).

## Import stories (admin) and newsroom feed (2026-12-14): done, live
- Admin → Editorial → **Import stories** (/story-import, permission articles.create): load a prepared story file (JSON); each story is created as a DRAFT under the signed-in user with section, summary, sub-heading, body (headings/lists), tags (created if missing), SEO fields, incident date, featured/breaking flags and internal editorial notes. Headlines already in the newsroom are skipped (re-import is safe). Nothing is published.
- Newsroom feed batches (researched, multi-source, verification notes, internal sources) are kept locally in newsroom-feed/ (git-ignored). Batch 1 (National/Politics/Maharashtra, 10) and Batch 2 (World/Business/Legal, 9) are combined in newsroom-feed/drafts-batch-1-2.json.
- Test: tests/e2e/story-import.e2e.cjs (8 checks; also run with the real 19-story file: all drafts correct).

## Newspaper issues cover a date range (2026-12-14): done, live
- Trieagle Times is published twice a month. Each issue has "covers from" (issue_date) and "covers to" (new period_end); default 1–15 or 16–end of month, any range up to two months allowed.
- Masthead, blue folio and folio print "1–15 December 2026" (Hindi: "1–15 दिसंबर 2026"); single-day issues (period_end null) print as before.
- New issue form: from/to dates with quick 1–15 / 16–end buttons and a preview of the printed text. Issue page: "Change dates" until published (PUT /newspapers/:id/period).
- Schedules: "Twice a month" (half_monthly) creates issues on the 1st and 16th; the default in the form.
- Auto-fill only takes stories published up to the last covered day; print ad bookings for any covered date are offered; e-paper list/search/viewer show the range; a date search finds the issue covering it; PDF names carry the range.
- Tests: tests/integration/issue-periods.e2e.cjs (15) + packages/shared issue-period.test.ts (5); newspaper suites re-run green.
- Live note: the one existing issue (Mumbai, 7 Dec, in design) keeps its single date until the newsroom uses "Change dates".

## Website ads: smaller, framed, resized copies, beside-banner places (2026-12-09): done, live
- Banners at most 728 × 130 px on computers (600 × 110 tablets, 90 px tall phones); side-column ads up to 300 × 600. Scaled evenly, never cropped.
- No full-width grey band: each ad is a compact framed card its own size, label "Advertisement" under the corner.
- Ads use the same resized copies as story photos (srcset: thumb/640/1024/1400/web), so phones download small files.
- New places "Homepage — left/right of the top banner" (240 × 130, computers only). The row only renders when an ad exists.

## Logo and favicon from the publisher's high-resolution logo (2026-12-08): done, live
- New master `brand/masters/trieagle-times-logo.hires.master.png` (2172 × 724, supplied by the publisher). Old 851 px master kept untouched.
- `infrastructure/scripts/derive-brand-logos.cjs` rebuilds every derived logo (transparent PNG 2101 × 395 for designer/print, website WebP 1000 px, white-background PNG for search results/sharing); aspect ratio is now 2101 : 395.
- Favicon, browser icon and Apple icon show the whole logo (not just the eagle), scaled evenly and centred on white.
- Verified live: favicon and logo files served match the built files.

## Phase overview
| # | Phase | Status |
|---|---|---|
| 1 | Architecture & foundation | ✅ Complete |
| 2 | Administration & CMS | ✅ Complete |
| 3 | Careers & recruitment | ✅ Complete |
| 4 | Commercial & advertising | ✅ Complete |
| 5 | Public website (+ Videos, Photo stories, Analytics, homepage CMS) | ✅ Complete |
| 6 | Designer foundation + text-layout engine (+ issue creation) | ✅ Complete |
| 7 | 100-family template library | ✅ Complete — **100 / 100** |
| 8 | Issue builder: workflow, versions, approvals, auto-fill, print ads, schedules | ✅ Complete |
| 9 | Print production (preflight, proof/print PDF) | ✅ Complete (RGB; CMYK/PDF-X conversion waits for the printer's ICC profile) |
| 10 | Compliance engine & UI | ✅ Complete (rules await the publisher's legal review) |
| 11 | E-paper & archive | ✅ Complete |
| 12 | Production readiness | ✅ LIVE since 2026-12-04 on the Hostinger KVM 2 (HTTPS, nightly backups with a passed restore test, weekly disk clean-up). Office NAS copy waits for the office PC |

## ⚑ Recorded requirement for Phase 5 — homepage (received 2026-11-26, during Phase 3)
Full verbatim text: [documentation/requirements/PHASE5_HOMEPAGE_REQUIREMENT.md](documentation/requirements/PHASE5_HOMEPAGE_REQUIREMENT.md). **✅ Implemented in Phase 5** (see "Phase 5 — completed modules"). Original design; no aajtak.in assets, code or layouts were used. Print templates untouched.

Summary:
- **Reference:** aajtak.in for homepage structure, news presentation, navigation, content arrangement and UX — study it, but **do not copy** its logo, branding, images, code or exact design. Original design in the Trieagle Times identity (white, navy, brand red, black type, light-grey rules, restrained gold).
- **Header:** official standalone logo; Hindi/English switch; city/regional edition selector; search; E-paper link; horizontal nav with dropdowns — Home, National, Politics, Maharashtra, World, Business, Legal, Investigation, Technology, Sports, Entertainment, Lifestyle, Education, Videos, Photos, E-paper.
- **Breaking & trending:** prominent ticker, latest breaking headlines, trending topics — all admin-controlled and linking to full articles.
- **Top of page:** large lead story with a big photograph, strong headline and standfirst; 2–3 supporting stories; small headlines; secondary image stories — varied sizes, not identical cards.
- **Sections (each with featured stories, supporting headlines, photos, View All):** Big News, Latest, National, State, Maharashtra, Politics, Business & Finance, Investigation, Legal, World, Technology, Sports, Entertainment, Lifestyle, Education.
- **Media:** Latest Videos, Short Videos, Featured Videos, Photo Stories, Photo Gallery, Special Coverage.
- **Regional:** multiple city/regional editions; reader picks a preferred edition and sees local news.
- **Ads:** top banner, between sections, sidebar, in-feed, footer — managed in the admin, clearly labelled (incl. sponsored content).
- **Languages:** separate Hindi and English homepages, each with its own headlines, navigation, articles and edition content; proper Devanagari typography.
- **Homepage CMS:** choose lead stories, pin breaking news, reorder sections, manage trending topics, feature videos, manage photo stories and regional sections, schedule homepage content, configure ad placements. Everything dynamic from the database — no hardcoded news.
- **Responsive:** designed separately for desktop, laptop, tablet and mobile; compact mobile header, accessible nav, readable headlines, correct image crops, no horizontal overflow.
- **Scope limit:** digital website homepage only — do not redesign the four-page newspaper templates or print layouts.
- **Implications to plan in Phase 5:** new categories (Maharashtra, Entertainment, Education, State, World already exists) seeded/created via Categories; the deferred Videos module (now required: latest/short/featured) and photo galleries/stories; a homepage-curation data model (slots, pins, schedules, section order per language/edition); web ad slots (the advertising data model lands in Phase 4, so Phase 5 can reuse it); site search.

## ⚑ Master upgrade brief (received 2026-11-28)
The full brief is the "complete master development, redesign and functionality upgrade prompt". It continues the existing project; nothing is restarted. Audit and order agreed in the session:
1. **Header and navigation fixes**: ✅ done (below).
2. **Separate Normal Admin panel**: `/admin/login` and `/super-admin/login` on the shared auth, plus Super Admin management of admins and their permissions.
3. **Finish Phase 9** (print PDFs; the static-font embedding fix needs verification).
4. **Article and video upgrades:** video upload, Vimeo, playlists, in-article embedded video, duplicate, autosave, preview, version compare; location, photographer credit and source fields; sub-editor stage and a configurable approval chain.
5. **Phase 10 compliance** and **Phase 11 e-paper reader and archive.**
6. **Newsroom extensions:** editorial calendar, reporter assignments and deadlines, live blogs, fact-check centre, breaking-news priority and duration, content types, newsletter, polls, reader corrections, homepage preview, search filters, media folders and cropping, interview scheduling, backups, login history, and optional zero-cost AI assistance (human review always required, no paid services).
7. **Phase 12 production QA**, then the complete sample test newspaper (done 2026-12-03, see Sample data).

### Header redesign (2026-11-28): done and verified
- **Exactly one E-Paper button** (brand row, at every width). It was previously in three places: utility strip, beside search and end of nav.
- **Search** is flexible, 270–440 px between the logo and E-Paper, so the full placeholder is visible. On phones it is an expandable full-width field.
- **Navigation** follows the brief's list. 4 / 6 / 9 sections are shown inline at tablet / laptop / wide widths; the rest go in **More** (Entertainment, Lifestyle, Education, Videos, Shorts, Photos, Opinion, Latest, Team, Careers). **Regional** carries States, City and editions.
- **Dropdowns:** one open at a time; close on outside click, Escape (focus returns) or navigation; keyboard-focusable; touch-friendly.
- **Phones:** hamburger slide-out drawer with backdrop, compact logo that is never cropped, icon E-Paper button with an accessible label, and no scrolling strip.
- **Verified at 1440 / 1280 / 1024 / 820 / 390 px in EN and HI:**
  - one E-Paper link;
  - zero clipped labels and no horizontal overflow;
  - placeholder fits;
  - logo aspect ratio intact, not overlapped, ≥ 160 px wide;
  - dropdown, drawer and search behaviour;
  - no JS errors.

### Separate Super Admin and Normal Admin panels (2026-11-28): done and verified
- **Sign-in:** `/super-admin/login` and `/admin/login` use the shared secure login. The **API refuses the wrong panel** (`WRONG_PANEL`) before issuing tokens: Super Admins sign in only on the Super Admin panel, all other staff only on the Admin panel. `/login` still works generically. Sign-out returns to the panel last used.
- **Super Admin panel:**
  - **Platform control** dashboard: Normal Admin count, active staff, custom roles, privileged accounts without 2FA, locked and suspended accounts, newspapers awaiting approval, recent account and security events, API and database health, tools.
  - **Admin accounts:** create a Normal Admin with an exact permission set (presets plus a per-module grid), edit access later (applies immediately, audit-logged), suspend and reactivate (suspension signs out at once).
- **Normal Admin:** a dedicated per-account role (`NORMAL_ADMIN__…`), always 2FA-required. Normal Admins can never hold `roles.manage`, `settings.update_system` or **final newspaper authority** (`issues.approve`, `issues.publish`, `issues.export_print`, `issues.export_proof`, `epaper.publish`, `epaper.replace`). They cannot change their own access, and the existing escalation guard stops them handing out more than they hold. Their menu shows only granted modules, and the server enforces everything.
- **Categories:** access is per module, not per category, so every category, subcategory and edition the Super Admin creates is automatically available to admins who manage articles. Tested with a category created mid-test.
- Tests: `tests/integration/admin-panels.e2e.cjs` **35 / 35** (API and browser).

### Two-level newspaper approval (publisher's rule, 2026-11-28): done and verified
**Normal Admin creates, uploads, edits, designs and submits. The Super Admin reviews, edits, approves, publishes and downloads.**
- **Statuses:** Draft / In design → **Pending Super Admin approval** → Approved & published, **or** Revision requested (admin edits, then resubmits) **or** Rejected (the Super Admin may allow a corrected resubmission as a new version) → Archived. Migration `20261128000000_two_level_issue_approval` adds the statuses, `newspaper_versions.reference` and `issue_reviews`. The previous multi-stage review statuses are retired (no data used them).
- **Submit:**
  - Issue checks run, then **automatic preflight** on every page: text overflow, headline fit, image resolution, page geometry, fonts, imprint. It must pass.
  - A review proof is produced, and the **exact submitted version is snapshotted** with a gap-free reference `TT/SUB/<FY>/<n>`.
  - The status becomes Pending Super Admin approval; the issue appears in the **Newspaper Approval Centre** automatically and the Super Admin is notified. The queue is the source of truth, so notification failure doesn't matter.
  - The admin sees a confirmation with issue, edition, language, date, submitted time and by whom, status, and reference. No success is shown unless the transaction committed.
- **Review and edit:**
  - The Super Admin can edit a submitted issue (pages, text, images, layout, ads). While it is submitted, admins cannot edit it, and the original stays recoverable as a snapshot.
  - Request corrections needs instructions plus affected pages. Reject needs a reason.
  - Every decision is stored in `issue_reviews` and shown as review history, and the submitter is notified.
- **Approve and publish (Super Admin only):** final checks (including verified registration and all booked ads placed), a fresh preflight, then the **final print PDF is produced before the status changes**. After that: snapshot, PUBLISHED, approved by and when, submitter notified. Published issues are immutable.
- **Downloads:** admins can run preflight and read the report, but cannot create or download **any** PDF (proof or final), not even by direct URL. The Super Admin downloads and regenerates final files, and downloads are audit-logged.
- **Editor-in-Chief, Administrator and Edition Manager** system roles no longer hold final approval, publication, print-file or e-paper-release permissions.
- **Approval Centre:** status tabs (pending, revision requested, rejected, published, archived, all), language, edition and date filters, priority (due today or tomorrow), resubmission flag, last review note, and a pending badge in the menu. Dashboards show "My newspapers" by status for admins and submission counts plus newest submissions for the Super Admin.
- Tests: `tests/integration/approval.e2e.cjs` **58 / 58**. It covers the publisher's acceptance tests 1–6, including direct-API bypass attempts. The issues API, issues UI and print suites were updated to the new flow: **48 / 48, 18 / 18 and 30 / 30**.
- E-paper release on approval: ✅ done (next section).

## ⚑ Publisher reference design and design library (received 2026-11-28): done and verified
The publisher supplied **TriEagle Times 1.pdf** (copied to `reference-designs/trieagle-times-1.pdf`) as the visual reference for the newspaper. Facts read from the file: 4 pages of **260 × 332 mm**; English pages set in Arial, Impact, Bernard MT Condensed, Britannic and Times Bold; **Hindi pages set in legacy, non-Unicode "4C" fonts** (4CTarun, 4CSakshi, 4CLakshmanHed, 4Cbody), so their text cannot be extracted or reused.
- **Official design `TT-REF-001` "TriEagle Times — Official"** (category *Official TriEagle Times design*), hand-built from the reference for the house trim (280 × 430 mm until 2026-12-18; now laid out at 254 × 381 mm). It follows the reference's structure; it is not a stretched copy.
  - **Masthead** as an editable component: the official logo (never distorted), red-ruled section list on the left, red-ruled RNI particulars on the right, spaced tagline, and a **blue issue strip** with Vol, Issue, city and date, page count, **price** (new profile field *Cover price*) and **editor**. Every value comes from the publication profile and the issue; anything missing is left out, never invented.
  - Front page: centred bold lead with deck, photo and two columns on the left; the main headline **set over the lead photograph** with three columns beneath on the right; condensed headline story bottom-left under a dotted rule.
  - Inside pages: **blue folio bar** with the small logo on the inner edge, condensed banner headlines, photos inside the column structure, dotted rules between stories, imprint on page 4.
  - Hindi variant: Unicode Devanagari faces (Noto Sans/Serif Devanagari, Mukta) with HarfBuzz shaping in Chromium, deeper leading, no caps or tracking.
  - Free fonts substitute for the commercial reference fonts: **Anton** (≈ Impact), **Oswald** (≈ Bernard MT Condensed), **Arimo** (Arial metrics), **Tinos** (Times metrics). All are OFL, self-hosted and embedded in the PDF.
- **Template & design library** (`/templates`):
  - Shows the official design, the retained **100-family library**, and custom designs.
  - Filters: search, category, status, origin, edition, language. Each card shows preview, pages, page size, version, languages, creator, date and status.
  - Categories now include *Official TriEagle Times design* and *Custom*. The brief's list maps to: Traditional Indian, Modern, Classic English, Hindi traditional, Hindi modern/regional, Premium editorial, Business, Political/national, Sports, Weekend/special edition, Minimal, and Regional (Hindi regional).
  - Statuses: Draft, Awaiting Super Admin approval, Approved, Not approved, Archived.
  - Duplicate, edit details, version history, edition assignment (none = all editions), archive or reactivate.
  - **New designs, and new versions of approved ones, need Super Admin approval** (new permission `templates.approve`, reserved for the Super Admin). A change to an approved design is stored as a PENDING version, and issues keep using the approved version until it is approved, so nothing silently replaces a master.
- **Design library** (`/design-library`):
  - Upload **PDF, PNG, JPEG or SVG** (60 MB). Files are validated by content.
  - **SVG with scripts, event handlers, external references, foreignObject or entities is refused.** Other formats (InDesign, Word and so on) are refused with advice to export to PDF.
  - The **original is stored unchanged and privately** and can be downloaded.
  - PDFs are read locally with **pdf.js (Apache-2.0) and @napi-rs/canvas (MIT)**. No AI service and no network are involved.
  - Analysis covers page size, page previews, text runs with real font names and sizes, image placements, and legacy-Hindi detection.
  - From that it **suggests** regions:
    - masthead around the logo band;
    - folio and running head;
    - headlines;
    - decks;
    - a headline set over a photo, recognised as an overlay;
    - multi-column text frames;
    - photos;
    - imprint.
  - Suggestions are shown dashed as "check it", and are never presented as a finished editable page.
  - Image and SVG uploads have no text layer, and the UI says so; their regions are drawn by hand.
  - Page layouts can be uploaded one by one (add page, replace page). New uploads create versions with history.
- **Manual reconstruction editor:**
  - Original page as a **reference layer** (toggle and opacity).
  - Draw, move and resize regions: masthead, folio, headline, deck, dateline, article text (n columns), photo, caption, advertisement, imprint, rule, section label, box.
  - Story groups, "set over the photograph", folio and masthead style, page language and role, gutter, and target page size (house trim, original size or printer-specific).
  - The screen explains the three layers: **1. Original artwork** (unchanged, never printed), **2. Reconstructed layout** (only the regions become editable frames), **3. Final newspaper** (issues, print PDF, e-paper).
  - **Build** turns the regions into a real template: exact millimetre frames, text threads, slots, protected masthead and imprint, styles inferred from the measured fonts and sizes, and a Hindi variant with Devanagari faces. The original pages are attached as reference artwork. **Submit** sends it to the Super Admin.
- **Page-by-page design control** (issue page → *Page designs*):
  - Give any page a page from any approved design, **in either language** (pages carry their own language, so an English issue can have Hindi pages 3–4 as in the reference).
  - Apply one design to every page; duplicate a page's layout; move pages. Page 1 must keep the masthead.
  - **Save the issue as a reusable design** (draft, then approval).
  - Auto-fill, story placement and the story picker follow each page's language.
  - The designer shows the **original artwork as a faint reference layer** for pages built from an upload; it is never printed.
- **E-paper = the approved print edition:** the e-paper page images are rendered from the same approved issue, by the same engine, at publication. Test: every e-paper page differs from the final print PDF rendering by a **mean of 3.7–5.9 / 255** (differences come from image compression only).
- Templates' schema: optional exact `mm` frames, page-level `language`, grids up to 24 columns × 192 rows, single-page "page designs" (custom only), `familyFromPages` converter (round-trip tested).
- Migration `20261128100000_design_library`: categories OFFICIAL_REFERENCE and CUSTOM; template statuses PENDING_APPROVAL and REJECTED; review fields; `template_versions.review_status`; `newspaper_pages.language`; `publication_profiles.cover_price`; `template_design_references.page_index` and `.language`; `template_edition_assignments`; `design_uploads`; `design_upload_pages`. Additive only.
- **Acceptance test with the publisher's own PDF:** `tests/integration/design-library.e2e.cjs` **88 / 88**, covering all 17 steps of the brief:
  1. Upload; original kept byte for byte; legacy-Hindi pages 3–4 flagged.
  2. Four previews.
  3–4. Reconstruction with masthead, folios, headlines, columns, photos, overlay headline, imprint and Hindi pages, plus manual edits; build; approval.
  5. English (bilingual) issue.
  6. Hindi issue from TT-REF-001.
  7. Page design change, page moves and masthead protection.
  8. A second design from hand-drawn image pages.
  9. An issue from the second design.
  10. Preview in the browser, with the reference layer and the page-design panel.
  11–12. Normal Admin submits (preflight passes); the issue is in the Super Admin queue.
  13. Super Admin edits a headline.
  14–15. Approve and publish; final PDF with Arimo, Anton, Oswald, Tinos and Noto Devanagari embedded.
  16–17. E-paper pages match the print pages.
  Also covered: the accessible text version and the reader.
- **Honest limits:**
  - Automatic reconstruction is a starting point: complex pages need a few minutes of checking regions by hand.
  - Legacy-font Hindi text in an uploaded PDF cannot be reused; stories must be in Unicode.
  - The reference's exact commercial fonts are not used, only the free equivalents above.
  - No AI is used for layout recognition. A free local model could be added later under the free-AI rules; the manual editor does not need one.

## Phase 10 — Compliance centre and grievances (2026-11-28): done
- **Engine:** evaluates the 20 seeded rules (validators for imprint block and particulars, registration verified, "RNI" wording for counsel, masthead on page 1, protected zones, advertisement labels, sponsored labels, visible corrections, bleed, image resolution and text overflow from the latest preflight, and seven editorial-risk prompts in English and Hindi: sexual-offence survivors, juveniles, communal content, defamation, sub judice, privacy, unsupported headlines). Outcomes: pass / fails / needs an editor's review / not applicable / not run. Reports are stored per issue or story.
- **In the workflow:** a compliance report is produced on submit and on approval. At approval an open **mandatory** BLOCKER/ERROR failure blocks publication unless the Super Admin records an **override with a written justification** (audit-logged; carried to later checks of the same issue while the rule still fails). Editorial-risk prompts never block; they ask a person to review. This closed a real gap: an *approved but unlabelled sponsored story* could be placed in print; now publication stops on it.
- **Rule library:** every rule shows its reference, source, severity, obligation and legal status. All 20 are **pending legal review**; the Super Admin marks a rule "legally reviewed" with a note (who, on what basis), and every change is kept as a new version. Nothing claims government approval.
- **Grievance desk** (`/grievances`): reader complaints from the website form with ticket numbers and due dates (15 days by default; timelines to be confirmed by counsel), acknowledgement, assignment, decision text required to resolve or reject, overdue flags, audit trail.
- Tests: `tests/integration/compliance.e2e.cjs` (results below).

## Free AI only (publisher's rule, 2026-11-28): implemented
- **Built in, always on, no AI service:** duplicate / near-duplicate story check (word-pair shingles, Jaccard similarity over the last 600 stories), tag suggestions (existing tags found in the story) and section suggestions (word statistics of each section's recent stories). English and Hindi. Article editor → *Assistant* panel. Cost: none; no data leaves the server.
- **Optional local model, OFF by default:** headline ideas from an open-source model served by **Ollama** on the publisher's own computer or office network (Settings → *AI assistance — free and local only*, Super Admin). Suggested models: `llama3.2:3b` (Llama 3.2 Community Licence, free for this use), `qwen2.5:3b` (Apache-2.0). Cost: ₹0 (runs on own hardware; ~4 GB RAM for a 3B model). **Only loopback/private addresses are accepted, so no paid or external API (OpenAI, Anthropic, Google…) can be configured.** If the model is off or unreachable the editor simply shows no headline ideas — there is no paid fallback.
- AI only suggests (each suggestion needs a click and carries a "check every fact" notice). It never edits, approves or publishes, and the designer and design-library reconstruction work entirely without AI.
- Tests: `tests/integration/assist.e2e.cjs` (results below).

## Phase 11 — E-paper (2026-11-28): done and verified
- **Release on approval:** Approve & publish renders e-paper page images (1800 px WebP and 360 px thumbnails) and a reader PDF (trim size, no marks) from the approved issue with the print engine, extracts each page's text, and releases the archive. **Nothing is reachable before approval.** Withdrawn archives return 404 everywhere, direct image and PDF URLs included.
- **Public:**
  - `/[lang]/epaper` shows today's paper per edition, the archive with edition and date filters, an empty state, and a Hindi/English switch.
  - `/[lang]/epaper/[id]` reader:
    - page images, zoom (buttons, ± keys, double-click), full screen;
    - thumbnails, previous and next, keyboard and swipe;
    - deep links `#page=N`, share (system share or copy link);
    - free PDF download (Super Admin switch), earlier issues of the edition;
    - **accessible text version** of each page (the original images are unchanged).
  - Views and downloads are counted.
- **Admin** `/epaper`: archive list with views and downloads. The Super Admin withdraws (reason required, audited) or restores, and switches PDF download on or off.
- Tests: `tests/integration/epaper.e2e.cjs` **44 / 44**, covering empty state, no release before approval, release, filters, images, PDF, policy, withdraw and restore, the reader on desktop and phone, and the admin list.
- **Bug found and fixed by the tests:** page images were clipped to the viewport (1800 × 1680 and mostly blank); the screenshots now use document coordinates.

## Hosting kit and website visual refresh (2026-11-29)
- **Deployment kit** ([DEPLOYMENT.md](DEPLOYMENT.md), `infrastructure/production/`):
  - One Docker image for api, worker, web and admin, including Chromium for print PDFs.
  - Compose stack with Postgres, Redis, MinIO (private buckets) and Caddy (free automatic HTTPS).
  - A `migrate` one-shot job runs migrations and the base seed before the API starts.
  - `generate-secrets.sh` (fills empty secrets, never overwrites), `backup.sh` (database dump plus files, 14 days), firewall and go-live checklist.
  - Only ports 80 and 443 are public.
  - **Not run on a real server yet:** Docker isn't available on the development Mac, so the image build is unverified.
- **Fixed for hosting:**
  - The API trusted one proxy hop; production has two (Caddy, then Next.js), so every visitor would have shared one rate-limit bucket. Now `TRUST_PROXY_HOPS` (2 in Docker).
  - Production boot now also refuses a placeholder `FIELD_ENCRYPTION_KEY` and identical JWT secrets.
  - Generated secrets were checked against the API's production validation (accepted; placeholders refused).
- **Website look:**
  - Navy section bar with a red active tab and a red top accent line.
  - Tab-style section headings; category chips on lead photos; gentle photo zoom on hover.
  - Timeline "Latest News" rail with a live pulse; rounded trending chips.
  - Alternating tinted bands, and a dark navy band for Investigation.
  - Short sections (one or two stories) now sit two or three across instead of leaving half-empty rows.
  - Footer with column headings and a navy bottom bar.
  - Checked in English and Hindi, desktop and 390 px phone: no sideways scroll, no page errors.
- **compliance.e2e fixed:** the six failures were test data. The test headlines overflowed the lead slot, so preflight blocked submit (correct behaviour), and five checks cascaded from that. Shorter headlines that the story text supports: 26/26.

## Complete redesign and media-platform brief (received 2026-12-01): in progress
The publisher's brief covers 37 parts. Work is delivered in order of priority; this section tracks it.

### Done: Part 2, the video platform (direct uploads, not just links)
- **Resumable direct uploads** (`/video-uploads`):
  - 8 MB chunks; pause, resume (also after a page reload, by choosing the file again), automatic retry ×3, cancel; several files at once; drag and drop; live progress and speed.
  - The limit is `VIDEO_MAX_UPLOAD_MB` (default 4 GB), checked before upload. Chunk size is checked; a half-written chunk never counts.
  - Abandoned uploads are swept after 48 h.
- **Content validation:** the file is identified by magic bytes (MP4, MOV, M4V, WebM, MKV), never by its name. A renamed file is rejected with a clear reason.
- **Preserved originals:** kept in the private bucket with a SHA-256 checksum. Duplicates are detected and warned about.
- **Media worker** (`apps/worker/src/media-worker.ts`): a separate process that polls the database (no Redis needed), so it is never inside a web request.
  - ffprobe reads metadata: duration, size, codecs, fps, rotation and audio.
  - It makes a poster frame and stores it as a library image (thumb and web).
  - H.264/AAC MP4 renditions at 1080p, 720p and 360p by the short side, never upscaled, with faststart.
  - Stale jobs are re-queued. Three attempts, then FAILED with the reason; editors can retry.
  - A replacement file keeps the published video playing until the new renditions are ready.
  - Scheduled videos are published at their time.
  - FFmpeg is open source: `ffmpeg-static` locally, the Debian `ffmpeg` package in Docker. No paid service.
- **Streaming:** `GET /public/video-file/:id/:rendition` with HTTP Range (206, at most 8 MB per range), so seeking never downloads the whole file.
  - Public only when published; staff preview uses signed, expiring links.
  - HLS adaptive streaming is not implemented. Progressive MP4 with ranges and a quality menu is the safe equivalent on one VPS; HLS can be added if a CDN is used.
- **Workflow (database-backed):**
  - File processing: Uploading → Queued → Processing → Ready / Failed.
  - Editorial: Draft → Pending review → Approved → Scheduled / Published → Unpublished → Archived (restore → Draft).
  - Approving, scheduling, publishing, unpublishing and archiving need the new permission `videos.publish`. Sending back needs a note. Nothing publishes before processing is complete. Audited.
- **Metadata:** title, description, full/short (and "also a short"), category, edition, reporter, location, tags (de-duplicated), copyright, source, SEO title and description, listed/unlisted, featured, breaking, custom thumbnail, duration, technical info, views.
- **YouTube** (privacy-enhanced) **and Vimeo** (do-not-track) links, validated.
- **Deletion rules:** a published video cannot be deleted. Neither can a video used in a published or approved article; the newsroom lists the articles using it.
- **Articles:** the editor has ▶ Video (choose, upload, or YouTube/Vimeo link, with caption and credit), 🖼 Image and ▦ Gallery buttons.
  - The body allow-list gained `video`, `image` and `gallery` reference nodes: ids only, never URLs or HTML.
  - The website resolves them to a real player, a figure or a gallery card, showing only published media.
- **Website:**
  - The video page has a real player (quality menu, keeps the video's own shape), breadcrumb, reporter, location, views, tags, share buttons, copy link, VideoObject structured data and related videos.
  - **TRIEAGLE SHORTS** (`/[lang]/shorts`): a vertical snap feed; autoplay muted; mute, play/pause, full screen, share, open; next/previous buttons, arrow keys, swipe; shareable `?start=` links; infinite loading; landscape clips letterboxed on a blurred backdrop.
- **Articles also gained:** reading time, editions, copy link and related videos.
- **Deployment:** Debian `ffmpeg` in the image; a `media-worker` service; an upload volume; `VIDEO_MAX_UPLOAD_MB` and `FFMPEG_PRESET` settings.
- **Tests:**
  - `integration/videos.e2e` **56/56**: real MP4, MOV, WebM and a 25 MB multi-chunk 1080p file generated with FFmpeg.
  - `e2e/videos.e2e` **26/26** in a real browser: multi-file upload, processing, editing and publishing, real playback with 206 ranges, the article embed, Shorts navigation and unmute, phone layout with no overflow.
  - Unit tests: Vimeo parsing (6), video sniffing (6), article embeds (21 validation).
- **Local stack fix:** macOS cleared the temporary folder holding the local database program. PGlite is reinstalled in `.local-demo/pg-server` (0.6.1, PostgreSQL 19, matching the demo data, which was backed up first to `.local-demo/pgdata-backup-20261201`). The start scripts are copied to `.local-demo/scripts`.

### Done: homepage, media library, dashboard, assignments (2026-12-02)
- **Homepage:**
  - New **Opinion & editorial** section type: a columnists' row with bylines on a warm band. It was added once to existing homepages.
  - Drag-and-drop ordering (⠿ handle) in the homepage editor, alongside ↑/↓.
  - The Shorts rail opens the Shorts player.
  - **The newsletter was removed at the publisher's request** (not used); nothing reached the database.
- **Media library:**
  - Folders (nested, with counts; deleting a folder keeps its files) and bulk "move to folder".
  - Organisation fields (asset type, tags, language, category, reporter, edition) with filters for each, plus a date range.
  - **Where it is used:** featured images, images embedded in stories, galleries, video thumbnails and posters, newspaper pages, ad creatives, reporter photos and brand assets. Deletion is blocked while a file is in use.
  - **Replace file in place:** same id, so every use updates; same kind only.
  - **Audio** (MP3, M4A, AAC, WAV, OGG) recognised by content, with a signed playback link.
  - Uploads now keep their automatic asset type: empty form fields no longer overwrite it.
- **Dashboard:** real counts for scheduled stories, breaking news in the last 24 h, reporter submissions, videos, Shorts, videos processing or failed, videos awaiting review, library files, uploads in 30 days, and issues awaiting approval or in design.
- **Story assignments** (`/assignments`, new `assignments.*` permission):
  - The desk briefs a reporter: beat, section, edition, priority, deadline.
  - The reporter accepts, starts and files the story they wrote. The desk completes it, returns it with feedback (required) or cancels it.
  - Overdue assignments are flagged. Reporters see and move only their own. Audited.
- **Reporter profiles:** type (reporter, editor, photographer, videographer, contributor) and regions covered. **History** shows stories and assignments by status, deadlines met and latest work.
- **Tests:** `media-library.e2e` **27/27**; `assignments.e2e` **18/18**.

### Done: live blogs and article tools (2026-12-02)
- **Live blogs** (`/live` in the newsroom, `/[lang]/live` and `/[lang]/live/[slug]` on the website; `liveblogs.*` permission):
  - DRAFT → LIVE (needs a first update) → ENDED (stays readable) → ARCHIVED.
  - Timestamped updates with headline, photo, video link, pinned and key-event flags; edit, and remove (hidden from readers, kept for audit).
  - The reader page polls every 20 s for only what changed and offers a "Show N new updates" button, so it never jumps. It has a key-events side list and LiveBlogPosting structured data.
  - A red **LIVE** strip on the homepage, also when no stories exist yet.
  - The media worker ends a live blog after 48 h with no update. Audited.
  - Test `liveblogs.e2e` **17/17**.
- **Article tools:**
  - **Duplicate:** a new draft copying text, section, tags, editions and photo, credited to the person duplicating it.
  - **Preview:** a signed one-hour link opening the saved story on the real website with a "Preview — not published" banner, noindex and no caching.
  - **Compare:** any two saved versions, with headline, sub-headline and summary changes and a paragraph-level diff. Restore already existed.
  - Test `article-tools.e2e` **11/11**.

### Done: search everywhere (2026-12-02)
- **Results:** stories, plus videos, Shorts, photo galleries, live blogs (matching update text too) and **e-paper pages** (matching the printed page's text, with a snippet and a link to that page).
- **Filters:** section and date range. Tabs per type with counts and their own pagination. The website search page was rebuilt around this.
- **Bug fixed during testing:** the "to" date was ignored, because the end date was overwritten by "now".
- **Compatibility kept:** older video clients may send `youtube` instead of `url` and call `/videos/:id/publish` and `/unpublish`, which now go through the workflow. The Editor role gained `videos.publish`, matching its article publishing.
- **Test expectations updated for intended changes:** Vimeo links are now accepted; the Shorts heading is "TRIEAGLE SHORTS".
- **Tests:** `search.e2e` **13/13**; site **68/68**; website UI **77/77**; approval **58/58**.

### Done: homepage redesign and automatic photo editing (2026-12-02)
- **Homepage redesign** (the publisher said the site still looked like the old one):
  - Navy **hero band** with the lead headline over its photo, two more top stories, and a numbered **Top stories** panel.
  - A red **Latest** ticker that always runs.
  - Sections as white panels on a warm grey page, each desk with its **own accent colour** on tabs, labels and chips.
  - Single-story and two-story sections use compact photo-beside-headline cards (no giant empty photos). Most-read row.
  - **Navy footer** with the logo on a white plate (the logo itself is unchanged).
  - Headline semantics kept (h2/h3) for accessibility.
- **Automatic photo pipeline** (publisher's mandatory addition), in the media worker; free tools only (sharp/libvips), no generative AI:
  - **Stages:** Uploaded → Analysing → Editing → Resizing → Optimising → Completed / Failed, shown live in the Media Library. Retries ×3. The original is always kept; basic renditions work at once.
  - **Analysis:** size and orientation, exposure, contrast, colour cast, blur (Laplacian), noise (median residual), JPEG blockiness (8×8 borders), main subject (libvips attention).
  - **Corrections only when needed:** exposure lift (×≤2.4), highlights, gentle contrast pivoting on the mean, grey-world colour balance (±12 %), median denoise or compression clean-up, restrained sharpening. A good photo passes through untouched (verified: tone within 3/255).
  - **Destination versions** cropped on the subject: lead 1600×1000, article 1600×1067, card 800×500, social 1200×630, video 1280×720, Shorts cover 1080×1920, gallery 2400, web 2000 and thumb 480 (WebP).
  - The website centres every crop on the detected subject (focal point).
  - **Warnings:** low resolution and print sizes at 300/200 ppi. Every enlargement is reported as interpolation.
  - **Newsroom:** original vs processed side by side, every destination version, Restore original / Use processed, Process again.
  - Existing library photos are queued once by the migration. Video poster frames go through the same pipeline.
  - **Print:** when a photo needed corrections, a corrected **full-resolution** master is also made (JPEG q95, no chroma subsampling, never resized) and the printed newspaper uses it. Restoring the original switches print back to the untouched original. Newspaper pages keep their ppi checks and preflight.
- **Tests:** `image-pipeline.e2e` **20/20** (the brief's 11-step acceptance test: dark, low-resolution and high-resolution photos; article and newspaper placement; restore original). Website UI suites run after the redesign.
- **Test housekeeping:** the UI checklist moved into the repository (`tests/e2e/ui-checklist.e2e.cjs`) after macOS cleared the temporary copy.

### Done: reader polls, comments, podcasts, media analytics (2026-12-02)
- **Polls** (newsroom → Polls; `engagement.read` / `engagement.manage`):
  - One question with 2–8 different answers, created as a **draft** and shown to readers only after "Open for votes". Optional closing time.
  - A poll attached to a story appears under that story. The newest open poll **without** a story appears on the homepage.
  - One vote per reader, using a keyed hash of IP and browser. No IP address, name or cookie is stored.
  - Results appear after voting or once the poll is closed. Closed polls refuse votes.
- **Reader comments** (newsroom → Reader comments; `engagement.moderate`):
  - Readers give a name and a comment (no email or account). **Every comment is held** until a moderator approves it.
  - Honeypot field: bots get "accepted" and nothing is stored. Limit of 5 comments per hour per reader.
  - Comments containing links are flagged. Approve and reject are audited.
- **Report an error:** a link on every story opens the grievance/correction form pre-filled with the story title and link (only this site's own links are pre-filled).
- **Podcasts & audio** (newsroom → Podcasts; `podcasts.*`):
  - Audio (MP3, M4A, AAC, WAV, OGG) is uploaded to the Media Library; an episode is created as a draft (show, title, description, cover, duration), then published or archived.
  - Website: `/en/podcasts` and `/hi/podcasts`, listed by show, and episode pages with a player (seeking through HTTP range requests) and more episodes of the same show.
  - Plays are counted once per page view. Header menus link to Podcasts.
- **Analytics → "Video, audio and ads"** (daily counters, both languages or each one separately):
  - video views, Shorts views and podcast plays, with the top items of each;
  - **website ad views and clicks** per booking, with click rate. An ad counts as viewed when at least half of it is on screen for one second. Bots and non-website bookings are ignored.
  - Counts only; readers are not tracked.
- **More website ad positions** (brief part 26): besides the five homepage positions, bookings can now target **story pages** (after the text, sidebar), **the top of section pages** and **video pages** (below the player). Served from `GET /public/ads/:lang?slots=`, always labelled "Advertisement", links marked sponsored. Ad counting honours Do Not Track and Global Privacy Control, like page views.
- **Tests:** `engagement.e2e` **40/40** (API, website and newsroom pages); `website.e2e` extended with story, section and browser-counted ad views.

### Full regression (2026-12-02/03)
- All 34 suites were run, each on a freshly seeded stack. 30 passed first time.
- Fixed after the run:
  - `issues.e2e`: its expectations depended on the calendar date (the issue dated 9 December now fell inside the "next seven days"). Test corrected; 48/48.
  - `cms.e2e`: expected the old usage count where the media-library work now returns a list. Test updated; 93/93.
  - **Real bug:** deleting a photo did not remove its auto-processed versions from storage. `remove()` now deletes nested rendition sets too.
  - `templates.e2e`: building 202 issues outlasts the 15-minute access token; the test now signs in again with 2FA every 10 minutes.
  - `website.e2e`: extended for the new ad positions (story, section, video) and ad views counted from a real browser.
- Print uses the corrected photo: `image-pipeline.e2e` is now **22/22**.
- **Real bug found by `templates.e2e`: editors could be signed out by the rate limiter.**
  - Every newsroom page load refreshes the session. After about 30 quick page changes in a minute from one IP address (a whole office shares one), `/auth/refresh` returned 429, and the newsroom treated any failed refresh as "signed out".
  - Fixes:
    - The refresh limit is now 120 per minute per IP. The refresh token is a long random secret in an httpOnly cookie, so the limit is not a guessing defence.
    - The newsroom signs out only when the server refuses the session (401/403). On 429, server errors or network blips it waits (honouring `Retry-After`) and retries up to three times.
  - `templates.e2e` now records every refresh response, so any future sign-out can be explained. After the fix: `templates.e2e` **17/17**, `auth.e2e` **40/40**, `admin-cms.e2e` **34/34**.
- **Result: all 34 suites pass on the current code** (first-run passes plus the fixes and reruns above).
- **Test environment notes:**
  - The Mac went to sleep on battery during the overnight run, which expired tokens mid-test. Long runs now use `caffeinate`.
  - The stack readiness checks now have 90-second timeouts.
- **Open item:** once, a React hydration warning (#418) was reported in the website suite, on a different page each time. It was not reproduced in 52 page loads or in the next full website run (81/81). It is being watched.

### Done: ad enquiries, genuine reader figures, all requested AI tools (2026-12-03)
- **"Advertise with us"** (`/en/advertise`, `/hi/advertise`, linked in the footer):
  - The publisher's own text from Pages & Policies ("advertise") when published; otherwise a short factual list of the options.
  - An enquiry form: name, company, email, phone, website/newspaper/both, editions, budget, message, consent, a honeypot spam trap, and 5 enquiries an hour per connection.
  - Each enquiry gets a reference (TT/ENQ/2026-27/00001) and notifies everyone with `advertisers.read`.
  - Newsroom → **Ad enquiries**:
    - statuses New → Contacted → Converted / Closed;
    - internal notes, email/phone links;
    - **Create advertiser** in one click, then book under Ad bookings.
  - The dashboard shows the number of new enquiries.
- **Genuine reader figures** (dashboard → **Readers — today**, refreshed every minute, `analytics.read`):
  - Shows:
    - reading now (distinct readers in the last 5 minutes);
    - page views and readers today vs yesterday, English/Hindi split;
    - a 7-day chart and today's most-read stories;
    - video, Shorts, podcast, e-paper, ad views and ad clicks.
  - **A view now counts once per reader per page per day**, so reloads don't inflate figures. Crawlers, headless browsers, newsroom previews and Do-Not-Track/GPC readers are not counted. All of this uses cookie-less daily-rotating hashes.
  - **Bug fixed:** e-paper reads and PDF downloads were shown on the dashboard but never recorded (always 0). Reads are now counted through the page-view beacon, and downloads daily.
- **AI tools — every item from the brief's AI list now exists, free only:**
  - Built in, always on, no model or network:
    - **grammar and style checks** in English and Hindi: repeated words, spacing, punctuation, common misspellings, "could of", long sentences, Hindi danda use, headline punctuation;
    - **summaries** made only of the story's own sentences, so nothing can be invented;
    - **SEO checks** with a score, advice and suggested search title and description;
    - plus the existing duplicate, tag and section suggestions.
  - Optional local Ollama model (off by default; local or private addresses only):
    - **Hindi ↔ English translation drafts**: creates a linked draft in the other language with an editorial note. Every number is checked, and incomplete output is refused. Never submitted automatically.
    - **Caption ideas** from a local vision model, told to describe only what is visible and never to name people.
    - Headline ideas, as before.
  - **Audio and video transcription:**
    - The media worker converts audio to 16 kHz mono and sends it to a local Whisper server (OpenAI-compatible `/v1/audio/transcriptions`, e.g. faster-whisper-server; off by default).
    - Editors correct the draft; a publisher approves it. Only approved transcripts appear under videos and podcast episodes. Editing an approved transcript hides it until it is approved again.
    - Retries ×3, then FAILED with the reason. YouTube and Vimeo links cannot be transcribed, because there is no file here.
  - Settings → AI assistance covers the text model, the photo model and transcription, with connection status.
  - **Bug caught by the new test:** one grammar rule could loop forever and freeze the API. It is fixed, and every scan now has a progress guard.
- **Tests:** `enquiries-readers.e2e` **26/26**; `ai-tools.e2e` **32/32**; `assist.e2e` **15/15**; `site.e2e` **69/69** (updated for one view per reader); `website.e2e` **81/81**.
  - `ai-tools.e2e` uses **stand-in** local model servers started by the test. It proves the pipeline end to end, not the quality of real models.
  - Real models were not run here: Ollama and Whisper are not installed on this Mac, and installing a new speech-to-text package was not permitted in this session.

### Done: office NAS backup (WD My Cloud EX2 Ultra) for the publisher's own VPS and domain (2026-12-03)
- **Decision, with the publisher's hardware:** the VPS hosts the live site; the office NAS keeps the nightly backup.
  - The EX2 Ultra (1.3 GHz ARM, 1 GB RAM, no script scheduler) cannot host the site, serve live media or run AI models.
  - The AI models need the VPS (16 GB) or an office PC.
- **[OFFICE_BACKUP.md](OFFICE_BACKUP.md)** and `infrastructure/office-backup/`:
  - `vps-setup-backup-login.sh`: a `trieagle-backup` login that can only read database dumps (chrooted, read-only SFTP) and tunnel to the storage port. No shell and no password login. The SSH configuration was validated with `sshd -t`.
  - `office-pull.ps1` (Windows) and `office-pull.sh` (Mac/Linux): an always-on office PC connects out over SSH and copies only new or changed files with rclone, as a **read-only** storage user.
    - Changed or deleted files are kept for 30 days in `files-history`; database dumps for 90 days.
    - `LAST_BACKUP.txt` reports OK or PROBLEM, and a run is flagged if no database dump from the last 30 hours arrived.
  - Restore steps for the database alone and for a whole new server, plus a quarterly restore drill.
- **Server changes:**
  - MinIO is published on `127.0.0.1:9000` only (never on the internet).
  - `minio-init` creates the read-only `office-backup` user.
  - `generate-secrets.sh` fills `MINIO_BACKUP_PASSWORD`.
  - `backup.sh` writes the nightly dump atomically and copies it to `/srv/trieagle-backups/db`. The full nightly file archive is now optional (`BACKUP_FILES_ARCHIVE=1`), because the office copies files incrementally.
  - The deploy bundle never includes office secrets, keys or `samples/`.
- **Not yet run end to end:** rclone, PowerShell and Docker are not available on this Mac. To check on the real server and office PC: run the dry run, then the first copy, then read `LAST_BACKUP.txt`.

### Done: AI models on an office PC, and a hosting fix for AI (2026-12-03)
- **Hosting decision:** the publisher's current Hostinger "Unlimited" plan is shared web hosting (PHP/MySQL, no root, no PostgreSQL, no background workers), so it cannot run the platform.
  - Recommended: keep the domain `trieagletimes.com` (and the plan's mailboxes); add a Hostinger **KVM VPS** in India with plain Ubuntu 24.04.
  - KVM 4 (16 GB) is recommended; KVM 2 (8 GB) is the minimum.
- **Bug fixed in the production setup:** the API and media worker were only on the sealed `internal` Docker network, so they could not reach any AI model (office PC or the server itself).
  - They now also join an outbound-only `ai` network with `host.docker.internal`.
  - The app still accepts only private/loopback model addresses (now including `host.docker.internal`).
- **[OFFICE_AI.md](OFFICE_AI.md)**, with `infrastructure/office-ai/vps-setup-wireguard.sh`:
  - Ollama (qwen2.5 text and vision models) and a Whisper server (speaches) run on an office PC with 16 GB.
  - A WireGuard link connects server 10.88.0.1 and office PC 10.88.0.2. The PC connects out, nothing is opened on the office router, and only server-to-PC traffic uses the link.
  - A Windows firewall rule lets only the server reach the AI ports.
  - A variant for running the models on a KVM 4 server keeps them off the public internet: Docker port bound to 172.17.0.1, ufw rules, and a check that the ports time out from outside.
- `ai-tools.e2e` **32/32** after the change.
- **Not run here:** WireGuard, Ollama and Whisper themselves are not installed on this Mac.

### Hosting decision (2026-12-03)
- The publisher is buying a **Hostinger KVM 2** VPS (2 vCPU, 8 GB, 100 GB, India) and cancelling the shared "Unlimited" plan.
- The domain is **trieagletimes.com**. The plan's mailboxes must be moved first (Zoho free, Cloudflare routing or Hostinger email); a grievance email address is required.
- Setup tuned for KVM 2: the video converter is capped at 1 CPU (`MEDIA_WORKER_CPUS`, set 3 on KVM 4) so the site stays fast. AI models go on an office PC. Live files stay on the VPS; the nightly office backup goes to the WD NAS.
- Supabase was considered and advised against: it would mean a rewrite, it cannot run FFmpeg, Chromium or the workers, and video bandwidth is metered. Moving just the database or storage remains possible later by configuration.

### Final pre-launch cross-check (2026-12-04): all green
- **End-to-end:** **36 suites, 1,300 checks, 0 failures.** Each suite ran on a freshly migrated and seeded stack, with the Mac kept awake.
- **Unit tests and type checks:** all 31 tasks pass (177 unit tests). The production build of all 11 packages and apps succeeds.
- **Fixed during the check (tests only, no product bugs):**
  - Both issues suites booked print ads on fixed dates that had passed; the API correctly refuses past dates. Dates are now computed from today.
  - A typing slip in a template test file.
  - The PDF package now allows having no unit tests of its own; PDFs are covered by the print suite.
- **Hosting package:**
  - The bundle is 4.9 MB, has no secrets, demo data or keys, and includes the logo sources (copied into place at build time).
  - The compose file parses; every required API setting is provided.
  - All 6 server scripts pass a syntax check.
  - The secrets generator fills every password and creates `.env` readable only by its owner.
- **Still to verify on the real VPS:** the Docker image build, PostgreSQL 17 instead of PGlite, MinIO storage, HTTPS, the office backup and the AI link (Docker, rclone and the models are not on this Mac). Follow DEPLOYMENT.md §9, OFFICE_BACKUP.md and OFFICE_AI.md.

### Done: multi-page e-newspaper, two-language e-paper, free website translation (2026-12-04)
**Multi-page newspaper**
- **Any page count:** a new issue can have 1 to 96 pages (default from the publication). The plan is front page, inside pages and back page, using the existing templates. Issues can also be marked as **special editions**.
- **Page operations in the issue screen:**
  - add N pages after any page, as designed or blank pages;
  - duplicate, insert or delete pages (delete needs two clicks and refuses the front page, pages with booked ads, and pages with content unless forced);
  - reorder by drag and drop;
  - name each page (e.g. "Sports"); auto-fill uses the name to choose stories.
  - "Preview whole newspaper" shows every page in order.
- **Designer tools:**
  - text style editor;
  - photo crop;
  - page settings (columns, gutter, margins, validated);
  - layers;
  - rulers;
  - move a block to another page (with its whole story; protected blocks, ad placements and threaded text are refused).
- **Layout checks** before submission:
  - blocks off the page;
  - overlapping text;
  - empty pages;
  - pages with no name.
  - Checked against all 808 template pages (14,762 blocks) with no false warnings.
- **Print settings** (Super Admin): page count must be a multiple of 1, 2, 4, 8 or 16 (default 4, warning only); fold margin (default 6 mm).
- **PDFs for any page count.** Tested with 24- and 40-page proofs at 280 × 430 mm. Page size comes from the template; there is no automatic scaling.
- **Migration:** `20261204100000_multipage` (page `label`, issue `is_special_edition`).

**E-paper: English and Hindi only**
- `EPAPER_LANGUAGES = ['en','hi']`. The e-paper page has **English E-Paper | हिंदी ई-पेपर** tabs.
- Translated website languages redirect e-paper routes to English. Translation never creates or changes e-paper issues.

**Free, self-hosted website translation** (full guide: [TRANSLATION.md](TRANSLATION.md))
- **Engines:**
  - **IndicTrans2** (MIT) for English ↔ 22 Indian languages;
  - **Ollama Qwen2.5-7B** (Apache-2.0) for international languages;
  - **LibreTranslate** is optional and stays blocked until the Argos model licence is recorded (NC licences are refused).
  - Qwen 3B and smaller (qwen-research licence) are refused.
  - Only local or private-network addresses are accepted. No paid service and no fallback.
- **Languages:**
  - a catalogue of 31 (23 Indian including en/hi, plus 8 international);
  - a language goes live only after its pair is **tested and verified** by a reader of that language;
  - right-to-left layout for Urdu, Kashmiri, Sindhi and Arabic;
  - Noto fonts for every script (OFL).
- **What can be translated:** stories, videos, galleries, website pages, section names and interface words. Requests can be for selected items or a whole section.
- **Workflow:**
  1. a machine draft, with automatic checks for numbers, quotes, glossary terms and length;
  2. human review side by side (every edit is a new version);
  3. approval, with a **second person required** for legal, political, investigative and breaking stories;
  4. publishing.
  - When the original changes, the translation is marked **Outdated**.
  - English ↔ Hindi becomes a linked **article draft** instead, which goes through the normal workflow.
- **Glossary** per language pair. **Subtitles:** SRT or VTT upload or built from the transcript, translated, edited, approved, played in the player and downloadable as VTT.
- **Permissions:**
  - `translations.read/create/review/approve/publish`;
  - `languages.manage` (Super Admin only);
  - Editors can read, create and review; the Editor-in-Chief has all translation permissions.
- **Migration:** `20261204110000_translation` (7 tables). The worker job is `translationTick`.
- **Translation server:** `infrastructure/translation-server/` (FastAPI and IndicTransToolkit 1.1.1, pinned versions, Docker).
- **Hosting:** too large for KVM 2. Run it on the office PC over WireGuard, or use KVM 4.
- **Limitations:**
  - bold and links inside a paragraph are not carried into translations;
  - there is no dubbing;
  - subtitles work only on uploaded videos (not YouTube or Vimeo);
  - real IndicTrans2, Ollama and LibreTranslate were not run on this Mac (the tests use stand-in servers).

**Tests:** new suites `multipage.e2e` (44/44), `translation.e2e` (54/54) and shared `translation.test` (11/11). The issues suites were updated for the new page tools.
**Full regression (2026-12-04): 38 suites, 1,399 checks, 0 failures.** Each suite ran on a freshly migrated and seeded stack.

### Done: light and dark mode across the whole digital platform (2026-12-04)
- **One central system:**
  - The design tokens in `packages/ui/src/styles/tokens.css` have light values (the originals, unchanged) and dark values under `<html data-theme="dark">`. Every component reads the tokens, so there are no per-component dark styles.
  - Hard-coded colours were replaced by tokens: 78 files, including new status tints, `navy-solid`, `brand-navy-fg`, `brand-red-fg` and `shade`.
  - The theme manager is `packages/ui/src/theme.ts`; the ☀️/🌙 toggle is `ThemeToggle`.
- **Dark palette:**
  - dark navy and charcoal surfaces (`#10161e` / `#18202b`), never pure black;
  - warm light text;
  - brand red kept on filled surfaces and lightened only where it is used as text;
  - section accents lifted toward white so they stay readable.
  - Every text colour passes WCAG AA (lowest 5.98:1). Chart series pass 3:1.
- **The logo is never altered:** in dark mode it sits on a small warm-white plate.
- **Toggles:**
  - website header, phone menu and translated-language header;
  - e-paper reader controls;
  - newsroom login and the Normal Admin and Super Admin header;
  - designer toolbar.
- **Persistence:**
  - The choice is saved and applied before the first paint (an inline head script, so there is no flash).
  - It survives refresh and navigation, follows open tabs, and follows the device setting until a choice is made.
  - In the newsroom, each staff member's choice is remembered separately on that browser.
- **Print protection:**
  - newspaper pages (designer canvas, previews, thumbnails, template wireframes, reconstruction canvas, print route) are pinned to the original print colours (`.tt-print-scope`);
  - the `/print` route is never themed;
  - the PDF renderer forces a light colour scheme;
  - printing any newsroom page (invoices etc.) uses light colours.
  - Tested: the designer page is **pixel-identical** in light and dark (0 of 536,665 pixels differ).
  - The e-paper's text version follows the reading theme; page images and PDFs never change.
- **Test:** new suite `tests/e2e/theme.e2e.cjs` (155 checks). It covers:
  - first paint for each device setting;
  - instant switching without a reload;
  - persistence across refresh, pages and tabs;
  - per-person choice;
  - phone, tablet and desktop;
  - an automatic contrast audit of every visible text on 17 website pages and 20 newsroom pages in both themes (no text below 3:1);
  - no stray white panels in dark mode;
  - no hydration errors;
  - the print route is always light.
- **Full regression after dark mode (2026-12-04): 39 suites, 1,554 checks, 0 failures.** Type checks and 188 unit tests pass, and the production build succeeds. The only fix needed was one test selector that used a renamed colour class.

### Done 2026-12-08: IPR section, incident date, more photos, disclaimer, advertisements, delete everywhere, site icon
- **IPR section** (`ipr`, Hindi "आईपीआर"): in the menu right after Legal, in the seed (created on the live site by the deploy's seed run) and in newspaper auto-fill (trademark, copyright, patent, counterfeit).
- **Incident date** (`articles.incident_date`, migration `20261208100000_incident_photos_webads`):
  - Set in the story editor (never in the future).
  - The story page shows "Incident date: 5 December 2026" (Hindi "घटना की तारीख") *instead of* the publishing date.
  - Copied to the automatic Hindi version.
- **More photos** (`article_photos`):
  - The editor's "More photos" panel: add from the library, caption, reorder, remove.
  - The website shows a sideways-scrolling strip after the story; a click opens a photo full size with its caption, and arrows or keys move between photos.
  - Also offered first as the story's extra photos on the newspaper page.
  - Copied to the automatic Hindi version, with captions translated.
- **After every story** (Pages & policies → "After every story", `site.articleFooter`):
  - Optional note per section (default: consumer advisory for IPR), the disclaimer, and "Stay informed. Stay alert. / stay connected" with the website and the general email from Contact details (only if filled in).
  - English and Hindi drafts are provided; the publisher edits them (legal review advised).
- **Advertisements** (new menu entry, Commercial):
  - **Website:** a newsroom ad (image, link, one or more of 10 places, English and/or Hindi, optional dates, pause) is stored in `web_ads`; there is no booking needed.
    - The public ads feed merges these with booked ads. Views and clicks are counted per day.
    - New place "Story pages — after the story".
    - **A place without an ad renders nothing on the website** (no box, no label, no gap; tested).
  - **Newspaper:** every ad space of an issue is listed; "Put an ad here" or Remove.
    - An empty newspaper ad space prints a **house ad** (logo, "Advertise here", trieagletimes.com) instead of a blank or hatched box. Print only, never on the website.
- **Delete everywhere:**
  - `DELETE /delete/:type/:id` covers editions, issues, schedules, reporters, live blogs, podcasts, polls, rate cards, ad bookings, job posts, own newspaper designs and design uploads. It is permission-checked per type, explains refusals, and is audited.
  - Delete buttons were added on all those newsroom pages and on Advertisers.
  - **Stories:** the Super Admin can delete any story, including published ones; its automatic Hindi copy goes too, unless an editor edited it.
  - **Refused with a reason:** an edition with issues, archives or bookings; a reporter with bylines (switch off instead); a built-in design; a booking on an invoice or a page; a job with applications; a published issue unless Super Admin.
  - Users stay "deactivate" (their names stay on the work they did).
- **Site icon:**
  - `favicon.ico` (16/32/48 px) was missing and Google showed a globe. The icon is now a square crop of the eagle-and-E mark from the master logo (cropped and scaled evenly only), as `icon.png`, `apple-icon.png` and `favicon.ico`; the script is `infrastructure/scripts/make-site-icons.cjs`.
  - The homepage now has `NewsMediaOrganization` structured data with the logo.
  - Google refreshes icons on its own schedule (days to weeks). A sharper icon needs a high-resolution or vector master.
- **Tests:** `tests/e2e/site-extras.e2e.cjs` (35 checks), `tests/integration/deletions.e2e.cjs` (23). **Full regression (2026-12-08): 48 suites, 1,857 checks, 0 failures** (cms now expects 16 sections, IPR included).
- **Also fixed:** the ClamAV config (`LogFile /dev/stdout` made clamd restart 68 times; logs now go to the container log, with a health check by `clamdscan --ping`).
- **AI on the server, tested with the real model:** Llama 3.2 3B added speculation ("expected to improve", "highest in history"). The fact check removed it, and is now stricter: prediction and opinion words not in the sources are removed, the new-word limit is 30 %, and apostrophes are no longer mistaken for quotation marks.

### Done 2026-12-07: virus scanning, extra photos on the page, AI expansion from verified sources
**Virus scanning (ClamAV, GPL-2.0, free):**
- **Setup:** the optional `clamav` service (profile `security`, `CLAMAV_HOST=clamav`; config in `infrastructure/production/clamav/clamd.conf`). `VirusScanService` speaks clamd INSTREAM over TCP, with no extra package.
- **On upload:** files up to 50 MB (media library, job-application CVs, design uploads) are scanned *before* they are stored, and malware is refused (422 `VIRUS_FOUND`, logged).
- **Larger files and scanner outages:** videos, or anything uploaded while the scanner is down, are recorded `NOT_SCANNED` (never "clean"). `VirusSweepService` scans them every 5 minutes; malware found later is quarantined (file deleted, record `INFECTED`, never served).
- **Admin:** `GET /media-security/status` (counts and reachability) and `POST /media-security/sweep` (Super Admin).

**Extra photos on the newspaper page:**
- **Placing:** placing a story (or Auto-fill) stores its other photos on the text frame (`props.extraPhotos`): library images inside the body, excluding the featured photo, at most 4, never infected ones.
- **Auto fit:** extra photos go into the room a short story leaves (at least 35 mm). They sit across the bottom of the text columns, one or two side by side, each shown whole (`imageFit: fit`, proportions kept) with its caption.
- **Engine:** `fitGroup` supports `pinned` blocks; text frames stop 2 mm above them.
- **Inspector:** **Add extra photos** makes room (up to 40 % of the text height) only if no text is pushed out; **Remove extra photos**. Undo removes placed photos; removing or replacing the story deletes them. The blank-area warning counts them as filling the space.

**AI expansion from verified sources ("Expand with AI" in the story editor):**
- **Source material:** `article_sources` (migration `20261207090000_ai_sources`). The person who added a source cannot verify it; the Super Admin may verify their own.
- **The model:** free and local, **llama.cpp server** (MIT, CPU-only image 1.2 GB; the Ollama image was 8.6 GB of GPU libraries) running **Llama 3.2 3B Instruct Q4_K_M** (about 2 GB; Llama 3.2 Community Licence: commercial use allowed, "Built with Llama"; English and Hindi).
  - Runs on the server as profile `ai` (1 CPU, 3 GB).
  - The API speaks both Ollama and OpenAI-compatible servers (`ai.policy.api`).
  - Small Qwen models stay refused for their non-commercial licence.
  - The AI address may be a single-label service name on the server's private network (`http://llm:8080`).
- **Generating:** the model is given only the story and the *verified* material, with no-invention rules.
- **Fact check (`checkExpansion` in `@trieagle/shared`):** removes every sentence with a number, date, quotation or English proper name not found in that material, sentences that are mostly new words (speculation), and repeats.
- **Proposal and adding:** the result is a proposal; nothing is saved until "Add to story". Adding is checked again, saved as a new version, and recorded in `articles.ai_expansion` (paragraphs, model, sources, who, when).
- **Approval:** a publishing blocker (`AI_REVIEW`) stops publication until a second editor approves. Allowed only before approval (draft, submitted, under review, returned).
- **Not enough material:** with too little verified information nothing is added and the story is laid out as it is.

**Tests:**
- `tests/integration/scan-and-expand.e2e.cjs`: 31 checks, with a stand-in clamd (EICAR signature) and a stand-in model that invents a name, a number and a quotation, all removed.
- `tests/e2e/extra-photos.e2e.cjs`: 15 checks.
- Unit tests: layout-engine 26, shared 75 (8 fact-check), API 47.

**Full regression (2026-12-07): 46 suites, about 1,800 checks, 0 failures.** It ran with scanning on and the scanner unreachable, which proves uploads still work when it is down.
- **Bug found and fixed:** the newsroom analytics overview defaulted to the *UTC* date, while views are counted per *India* day. Between midnight and 05:30 IST, today's views were missing.
- **Same bug, also fixed:** the advertising report's default range, "running today" for ad bookings, and the invoice issue date.

### Done 2026-12-06 (evening): automatic newspaper layout in the E-Newspaper Designer
**Why placed stories did not resize before:** the designer already measured text exactly (browser text engine, Devanagari shaping) but only *reported* problems ("story overset by N lines", "headline does not fit"). Template blocks had fixed sizes. Headlines were resized only when a template style had a size range. Nothing re-arranged the story space or continued a story onto another page.

**How it works now:** `packages/layout-engine/src/autofit.ts` → `fitGroup()` fits one story space. The design's outer frame is kept, and inside it:
1. **Hidden:** what the story lacks (no photo → no empty photo box or caption; empty deck, byline or pull quote).
2. **Sized and stacked:**
   - Headline: the largest size that fits, between 72 % and 100 % of the design size (never under 11 pt EN / 12 pt HI); a long headline gets more height, never cut.
   - Caption, deck and byline: sized to their real line count.
   - Then everything is stacked again with the template's spacing, and the text frames take the remaining height.
   - A text frame next to a hidden photo widens into its columns.
3. **Too long:**
   - First: paragraph spacing to 0, then leading −0.25 pt steps (≥ 1.12× size EN, 1.28× HI).
   - Next: the photo gives up to 20 % of its height, then body size −0.25 pt steps down to design − 1.5 pt (never under 8 pt EN / 8.5 pt HI), then the photo down to 60 %.
   - What still does not fit is reported for continuation, never cut.
4. **Short:**
   - The photo grows up to its uncropped height (max 1.6×); the headline may grow up to 1.15×; paragraph spacing grows up to +2 pt; then the columns are balanced.
   - Body text is never enlarged.
   - If the story still leaves more than 20 mm empty, a warning says so (designer and preflight: BLANK-AREA). Nothing is padded with invented text.
5. **Locked or protected blocks** are never moved, resized or restyled.

**Designer (`apps/admin/lib/auto-layout.ts`, page designer):** results become ordinary page operations with inverses, so undo/redo, autosave, revision locking and the PDF all behave as for manual edits.
- `autoBase` / `autoApplied` / `autoStyle` in block props make re-runs stable and respect later manual changes.
- Headline sizes are pinned (`fit` min = max) so the renderer draws what was measured.
- Controls:
  - **Toolbar:** Auto mode (per page, saved; on by default: a story is fitted as soon as it is placed or written), **Auto layout page**, **Balance newspaper** (every page in order: fit, then continue what does not fit), **Reset auto layout** (restores the page from before the last automatic layout, saved server-side; undo brings it back).
  - **Inspector:** **Auto fit article**, **Continue article on another page**, Stop continuation, **Lock element**, and photo fit (**Smart crop** on the photo's focal point / **Fill** / **Fit entire photo**).

**Continuation across pages:**
- The story's thread head stores `continuation { toBlockId, split }`; the continuation's head stores `{ fromBlockId }`.
- **Text:** the API always serves the continuation's text as "the rest after the split", so nothing is copied and it re-flows when the first page changes.
- **Where it goes:** the next later page, in the same language, with a free story space (most text area first); chains continue automatically. With no room, the designer offers "Add a page at the end and continue there".
- **Jump lines:** "Continued on page X" / "Continued from page X" (Hindi: "शेष पृष्ठ X पर" / "पृष्ठ X से आगे") use live page numbers, so they update when pages are inserted, removed or moved.
- **Cleanup:** placing another story in the space or removing it ends the continuation cleanly.
- **Print:** the renderer (`/print/[id]`) re-derives every continuation from its own layout (`resolveContinuations`). Line breaking can differ slightly between the editor's browser and the print Chrome; this way the PDF never repeats or drops words.

**Preflight additions:** CONTINUATION (broken or out-of-date link), OVERLAP (two stories or a story and an ad share space), EMPTY-PHOTO, BLANK-AREA. Overflow, fonts, images, resolution, safe area and print-ready gating were already there.

**API and database:**
- Migration `20261206160000_auto_layout` adds `newspaper_pages.auto_layout` and `auto_layout_backup`.
- Endpoints: `PUT pages/:n/auto-mode`, `POST pages/:n/auto-backup`, `POST pages/:n/continue`, `POST pages/:n/stop-continuation`.
- Page data adds `jump` and the photo's `focal` point.
- Issue auto-fill now also weighs story length against the space.

**Tests:**
- `packages/layout-engine/src/autofit.test.ts`: 11 unit tests.
- `tests/e2e/auto-layout.e2e.cjs`: 54 browser checks, covering long, short and no-photo English stories, a large photo, mixed stories on one page, a page with advertisements, multi-page continuation including adding a page, jump lines after a page insert, lock, reset/undo, manual mode, photo fit modes, Hindi Balance with Devanagari cluster checks, and preflight plus proof PDF in both languages (trim 280 × 430 mm, fonts embedded, continuations agree).
- The old designer suite now runs its pages in manual mode, because it covers manual editing.

**Full regression (2026-12-06, evening): 44 suites, 1,752 checks, 0 failures; unit tests 212 passed.** It also found and fixed a real bug in the photo-description editor: text typed before the saved description had loaded was overwritten. That bug made admin-cms fail intermittently.

**Limitations (honest):**
- **AI expansion of short stories is not built.** There is no store of verified source material to draw facts from, and the self-hosted AI is not configured on the server. The rules (no invented facts, quotes, names or numbers) cannot be guaranteed. Short stories are laid out as they are and flagged instead.
- **One photo per story in print:** an article's featured photo goes in the story space. Extra photos inside the article body are not placed on the page automatically.
- **Whole-page composition keeps the template's story spaces:** stories are not moved between spaces, and the grid is not redesigned (by design: "do not replace my layout"). Balance fills, fits and continues; empty spaces still need a story, or Auto-fill.
- **Short text over many columns:** a very short story in a wide multi-column space is balanced into short columns, and a warning suggests a smaller space.
- **Line breaks:** the designer preview uses the editor's browser; Safari or Edge can break a line a word differently from the print Chrome. Continuations are re-derived at print time, so content is never lost, but the exact break may differ by a few words from the preview.

### Done 2026-12-06 (afternoon): speed, State/City, English + Hindi only — live and tested
- **Speed:** each photo now has 640, 1024 and 1400 px copies, made on first request and offered through `srcset`.
  - Video posters and gallery covers use the 1024 px copy.
  - Photos are cached by the browser (stale-while-revalidate), and Caddy sends `/api/v1/files` straight to the API.
  - The logo is now a lossless WebP: every visible pixel is identical, at half the size.
  - English pages no longer download the Hindi font. Hindi pages skip Mukta 500 (about 125 KB less).
  - Homepage on a computer: 2.9 MB → 1.0 MB. Main content appears at 0.6 s instead of 0.9 s. Phone (English): 2.3 s → 0.9 s.
- **State / City filing:** stories and videos are filed under the states and cities named in their text, in addition to their own section.
  - Place list: `packages/shared/src/places.ts` (36 states/UTs and 92 cities, English and Hindi; conservative matching).
  - The worker's `placesTick` re-files a story or video whenever it changes. A "New Delhi:" dateline alone does not count, and lists of many venues are ignored.
  - Migration `20261206120000_places` adds `article_places` and `video_places`.
  - The State and City pages show tabs only for places that have content, plus a Videos row.
  - The story editor shows where each story was filed.
  - Live results: 76 story placements and 19 video placements.
- **Website in English and Hindi only:** addresses of the other languages redirect permanently (308) to English.
  - Removed: the language menu, the page translator, the translation panels and the other scripts' fonts.
  - The admin Languages page is now "Hindi translation" (automatic Hindi plus the engine setting). Automatic Hindi still runs on IndicTrans2.
  - Live data removed after a backup (15:31): 295 string translations, 303 content translations, 303 versions and 10 jobs. 21 languages and 21 pairs were switched off. English and Hindi content was untouched (82 articles, 8 videos and 56 media before and after).
- **Reader views:** browsers signed in to the newsroom get a `tt_staff` cookie on `.trieagletimes.com`, so staff visits are not counted. Views were already counted once per visitor per page per day, and bots and headless browsers are excluded.
- **Disk:** 32% used (66 GB free) after removing build cache. Content uses 880 MB.

### Done after go-live (2026-12-04 to 2026-12-06): all live and tested
**Newsroom live:** admin.trieagletimes.com, with HTTPS once the publisher added the DNS record.

**Themes:** light is the default for everyone; dark mode applies only when chosen (the device setting is no longer followed).

**Website languages (whole-page translation)**
- **Language menu:** a scrolling drop-down lists all 31 languages in their own scripts. Switched-on languages link to that version; the others show "coming soon".
- **Engine on the live server:** IndicTrans2 (MIT) runs on the KVM 2 as the optional `translation` service.
  - Limits: 1 CPU, 3 GB, one request at a time, after an out-of-memory incident under parallel requests.
  - Token: the free Hugging Face token was added on the server by the publisher (never through chat).
  - Languages: all 21 Indian languages are tested and switched on.
- **How translated pages work:** `/mr`, `/gu`, `/ta` … serve **the full English site design** (same header, homepage, sections and footer). Every visible text is translated by the engine, once per language (`string_translations`, migration `20261205120000`), and remembered in the browser.
  - Links stay in the language.
  - A machine-translation note with a "read in English" link appears on every translated page.
  - The e-paper stays English and Hindi.
  - The earlier story-by-story translated pages were retired.
- **Automatic Hindi version of every English story** (on by default, switchable):
  - created and published within about a minute, in the same section, with the same photo and date, linked "Read in Hindi";
  - the photo's Hindi description is filled automatically;
  - it follows edits, unpublish, archive and date changes;
  - a Hindi version edited by a person is never overwritten, and its machine note disappears;
  - spacing around quotation marks is fixed for Indian-script output.
  - Migration `20261205140000_auto_hindi`.

**Approvals and publishing**
- **Super Admin publishes directly:** articles, videos, and newspapers they prepared themselves; all safety checks still run.
- **Admins' work:** must be submitted first; their unfinished drafts can't be published over their heads.
- **One Approvals page** (articles, videos, newspapers) with one-click Publish now, and a menu badge counting everything waiting.

**Dates**
- **Website:** a News by date page (`/en/date`, `/hi/date`, and translated languages). Story cards show the full date and time.
- **Newsroom:** the Articles list filters by published, created or last-edited date range.
- **Choosing the date:** publish with an optional date (a past date backdates, a future date schedules), and change the date of a published story (publishing right; audited; never in the future).

**Editor safety:** photo descriptions (alt text) are edited inside the story editor. Leaving any editor with unsaved changes asks first (stories, translations, video uploads). This fixed text being lost via the old media-library link.

**Shorts on computers:** details · vertical player · Up next, with no full-width dark panel. Next and previous switch in place; phones keep the swipe feed. Autoplay was made robust.

**Full regression (2026-12-06): 42 suites, 1,679 checks, 0 failures.** One older test was updated for the new in-editor photo description.

**Live server health (2026-12-06)**
- Nightly backups ran (5 and 6 December); all services up, no restarts or out-of-memory kills, no errors in 24 hours.
- Certificate valid to March 2027.
- **Restore test passed (2026-12-06):** the 02:00 dump was restored into a temporary database on the server. Errors: none. Counts match the live database for everything created before the dump (11 articles, 2 videos, 9 media, 1 user, 95 tables). The temporary database was deleted.
- **Backup dumps made private:** they were world-readable (644). `backup.sh` now uses `umask 077` and writes dumps 600, or 640 with group `trieagle-backup` once the office login exists. `vps-setup-backup-login.sh` fixes existing dumps the same way. Verified with a manual run at 13:47.
- The office-backup SFTP login is not created yet: it is set up together with the office PC (OFFICE_BACKUP.md).
- Disk cleaned with the publisher's go-ahead (2026-12-06): only unused Docker build cache removed, 65% → 30% (68 GB free). Content counted before and after; nothing lost. A weekly cron (`/etc/cron.d/trieagle-docker-cleanup`, Sundays 03:30 IST) removes only unused build cache and keeps 8 GB. It never touches volumes, images in use or `/srv/trieagle-backups`.

**Lessons**
- MinIO images are gone: production uses disk storage.
- `.gitignore` had hidden `packages/storage`: fixed.
- Turbo strict environment mode dropped `API_INTERNAL_URL`: fixed.
- Website server-side calls were rate-limited as one visitor: fixed with `INTERNAL_SSR_TOKEN`.
- Macro-load on the developer Mac (macOS services, load around 22) made browser tests fail randomly; verifying on the live server is the fallback.

### LIVE: trieagletimes.com deployed on the Hostinger KVM 2 (2026-12-04)
- **Server:**
  - Hostinger KVM 2 in **Mumbai** (2 vCPU, 8 GB, 96 GB), Ubuntu 26.04 LTS, Docker 29.10.
  - Firewall allows only 22/80/443; automatic security updates; 4 GB swap; time zone IST.
  - Access for setup was via a dedicated SSH key (`~/.ssh/trieagle_vps` on the publisher's Mac); the publisher can remove it in hPanel.
- **Site:** https://trieagletimes.com is live with Let's Encrypt HTTPS (auto-renewing). `www` and `http` redirect.
- **Newsroom:** `admin.trieagletimes.com` is **waiting for its DNS A record** (→ 200.97.177.170).
- **Live verification:**
  - all 57 header/footer links work (EN + HI);
  - unpublished policy pages stay hidden;
  - forms reach the API, and invalid input is rejected without storing anything;
  - 400 page loads in parallel bursts, all 200;
  - only ports 22/80/443 are reachable (database, Redis, API and app ports closed);
  - security headers present (HSTS, CSP, nosniff, frame options, referrer policy).
- **Clean start, as required:**
  - only the base seed: roles, the first Super Admin (the publisher’s Gmail address; password in a root-only file on the server), publications, categories, compliance rules, templates, and the 18 page drafts (unpublished);
  - no demo content.
- **Backups:** nightly database dump at 02:00 IST (tested: 785 KB), also exported to `/srv/trieagle-backups/db` for the office NAS pull.
- **Fixes found during deployment (all fixed, tested and in git):**
  1. **MinIO no longer publishes Docker images** (`minio/minio` "repository does not exist"). Production now stores files on the server disk (`STORAGE_DIR=/srv/trieagle-backups/files`, mounted into the containers; a one-shot `storage-init` prepares it).
     - The API still refuses relative storage paths in production.
     - The office backup now reads `files/` over the same read-only SFTP login as the database dumps (no tunnel, no storage password).
     - Local development no longer uses MinIO either.
  2. **`packages/storage` and `apps/api/src/storage` had never been in git** (`.gitignore` rule `storage/` also matched them), so a clean checkout could not build. The rule is now `/storage/`.
     - `make-bundle.sh` now builds its file list from git rather than loose exclude patterns, which on macOS also matched those folders.
  3. **Website → API rate limit:** server-side page rendering shared one internal address, capped at 120 API calls a minute for the whole site.
     - The website server now sends a private `INTERNAL_SSR_TOKEN` (GET only, constant-time check) and is not throttled; visitors' own requests still are.
  4. **Turbo's strict environment mode dropped `API_INTERNAL_URL`** at build time, so form submissions (proxied `/api/v1/public/*`) failed. It is now declared in `turbo.json`.
  5. **The Next.js cache folder was not writable** by the app user in the image. Fixed in the Dockerfile.
- **Regression after these fixes:** the affected suites (site-pages, careers, media-library, auth, website: 261 checks) pass, and type checks and unit tests pass.

### Done: website About, contact and policy pages (2026-12-04)
- **Nine pages, in English and Hindi:** About Us, Contact Us, Advertise with Us, Editorial Standards, Corrections and Complaints Policy, Grievance Redressal, Privacy Policy, Terms and Conditions, Disclaimer. They are professionally written starting drafts, created by the seed as **drafts only** (never published automatically, and existing pages are never overwritten).
- **Nothing invented:**
  - Publisher details appear as `{{field}}` placeholders, filled from **Pages & policies → Contact details**, so they can be updated without code.
  - Text only the publisher can write is marked `[[TO PROVIDE: …]]`.
  - The drafts contain no names, emails, phone numbers, addresses, registrations or officers.
- **Publish safeguards:**
  - Publishing is refused while a required detail is empty or a `[[TO PROVIDE]]` note remains.
  - Legal pages (Privacy, Terms, Disclaimer, Grievance, Corrections, Editorial Standards) also need a confirmed legal review, recording who reviewed the text and when. The confirmation is stored and audit-logged.
  - Publishing pages and editing contact details are **Super Admin only** (new permission `pages.publish`). The Editor-in-Chief and Administrator can edit and save drafts.
- **The Privacy Policy matches the real data handling:**
  - readership counted with a daily-rotating hash deleted after two days; Do Not Track and Global Privacy Control respected;
  - only the `tt_edition` cookie, plus the theme choice and session video view stored in the browser;
  - YouTube/Vimeo privacy modes and the thumbnail caveat;
  - first-party ads with daily totals only;
  - what the contact, grievance, ad-enquiry, comment, poll and careers forms collect;
  - consent records;
  - local AI;
  - DPDP Act 2023 rights and the Data Protection Board.
- **Grievance Redressal** follows the IT Rules, 2021 timelines (acknowledgement within 24 hours, decision within 15 days). If no appeal body is set, it says so honestly.
- **Forms:**
  - The contact/grievance form now has a request type (complaint, correction, privacy request, other); a link can preselect it, e.g. `/en/contact?type=privacy`.
  - The Grievance and Corrections pages include the form.
  - Every form shows a privacy notice and link, with a consent checkbox.
  - The newsroom grievance list shows the request type.
- **Footer:** Contact Us and Advertise with Us always appear; the other pages appear once published, in a fixed order. `/page/contact` and `/page/advertise` redirect to their dedicated pages.
- **Advertise with Us** lists only placements the site really has:
  - five homepage positions;
  - after-story and sidebar on article pages;
  - top of section pages;
  - below the player on video pages (no ads inside videos);
  - print and e-paper ads;
  - labelled sponsored content.
- **Migration:** `20261205100000_site_pages` (legal review fields, `published_at` and `source` on pages; `category` on grievances).
- **Test:** new suite `tests/integration/site-pages.e2e.cjs` (62 checks). It covers:
  - drafts unpublished and free of invented details;
  - the required topics;
  - permissions and the publish safeguards;
  - placeholder filling and live updates;
  - footer links, redirects and forms;
  - phone, tablet and desktop layout;
  - every header and footer link in English and Hindi.
- **Full regression (2026-12-04): 40 suites, 1,616 checks, 0 failures.** Type checks, 188 unit tests and the production build pass. Two older tests were updated: one now confirms the legal review when publishing, and the other matches the new consent wording.

### Still to do from this brief
- The publisher fills in Contact details, completes the `[[TO PROVIDE]]` note on About Us, has the legal pages reviewed, and publishes the pages.

## Social media links and favicon (2026-11-30)
- **Settings → Social media links** (Super Admin, `settings.update_system`): Facebook, X, Instagram, YouTube, WhatsApp channel, LinkedIn, Telegram, Threads.
  - Each link must be https on that network's own domain, otherwise it is refused (`INVALID_URL`). Empty links are dropped.
  - Stored as system setting `site.social`; audit `settings.social.update`.
  - Public endpoint: `GET /public/social`.
- **Website footer:** "Follow us" / "हमसे जुड़ें" round icons, shown only for links that are set.
  - Links open in a new tab with `rel="noopener noreferrer me"`.
  - The links are cached for one minute.
- **Favicon:** a navy "T" monogram with a red rule (`app/icon.png` 512 px, `apple-icon.png` 180 px), for both the website and the newsroom.
  - Replaces the old favicon, which squeezed the full logo into a square.
  - The owner can supply a square logo or eagle mark to replace it.
- **Tests:** `social.e2e` 12/12 (bad links refused, footer shows the links in English and Hindi, favicon served and declared, audit); admin CMS UI 34/34.
- **Owner request document:** `~/Desktop/TrieagleTimes-Information-Needed-From-Owner.pdf` (and `.html`). Sections A–N cover everything needed to launch.

## Full regression reg16 (2026-11-30): all green
All 24 suites on freshly seeded stacks, plus the UI checklist.
- New and recent work:
  - own content 21/21
  - compliance 26/26
  - AI assistant 15/15
  - design library 88/88
  - e-paper 44/44
- Issues and print:
  - approval 58/58
  - admin panels 35/35
  - print 30/30
  - issues API 48/48
  - issues UI 25/25
- Designs and designer:
  - templates 17/17
  - layout engine 17/17
  - designer API 48/48
  - designer UI 26/26
- Sign-in and modules:
  - auth 40/40
  - CMS 93/93
  - careers 51/51
  - commercial 70/70
- Website and admin:
  - site 69/69
  - admin CMS UI 34/34
  - careers UI 17/17
  - commercial UI 18/18
  - website UI 77/77
  - UI checklist 29/29
- **Test-only change:** the e-paper archive check now expects "Latest edition" for an issue not dated today.
- **Earlier site failures explained:** the 3 analytics failures in reg15 came from a real browser visit hitting the test stack. With no browser open, site passed 69/69.

## Website review and polish (2026-11-30)
Every public page was screenshotted (desktop and 390 px phone, English and Hindi): no page errors and no sideways scroll.
- **Section pages:** the right column was empty. It now shows a sticky Latest News timeline and a free e-paper card (`SideRail`).
- **Article share:** WhatsApp, X, Facebook and LinkedIn are now coloured buttons; the "Related stories" heading matches the site style.
- **E-paper:**
  - "Today's paper" appears only when an issue is dated today (IST); otherwise "Latest edition".
  - The archive no longer repeats the latest issue ("Earlier issues will appear here").
  - The phone toolbar groups page and zoom controls, so nothing wraps alone.
- **Contact:** the form takes a single centred column until the publisher publishes contact or grievance text, and it explains that every request gets a ticket number.
- **Empty states:** Videos and Photos say "No videos / photo stories have been published yet" instead of "No stories".
- **404 page:** brand logo, bilingual message, search, and links back (Home, Latest, E-paper in English and Hindi).
- **Designer:** empty blocks show greyed sample text in the design's own fonts and colours, so templates are distinguishable before content is placed. It is editor-only and hidden from print and the e-paper. Requested after the publisher reported that every template looked the same; the data confirmed each issue used its chosen template.

## Own content directly on the page (2026-11-30)
The publisher asked to write stories, upload photos and add advertisements straight on the newspaper page, without the Articles, Media Library or Ad Bookings modules.
- **Write story here** (designer → click a story space): label, headline, sub-headline, byline, the full story (a new line starts a paragraph; "## " starts a sub-heading), upload or choose a photo, caption.
  - Saved straight into the slot through `POST /newspapers/:id/pages/:n/write`, with no Article. Audit: `issue.story.write`.
  - The same fit checks and preflight apply, so overflow is flagged, never clipped.
  - The text goes into the e-paper's text version.
- **Free text frames** (+ Text frame) get a large "Story text" box.
- **Your own advertisement:** + Advertisement adds a space anywhere; in any advert space, type the advertiser and upload the image (`POST /newspapers/:id/own-ads/place`, no booking or invoice).
  - The ADVERTISEMENT / विज्ञापन label is stamped automatically, so the AD-IDENTIFIED compliance rule passes.
  - Remove it with the same unplace endpoint. Empty advert spaces show a warning.
- **Auto-fill** never overwrites a slot that already has text, paragraphs or a photo.
- **New issue form:** a publication without editions (English and Hindi Weekly) now offers "Add edition and use it" in place. Before, the form showed "No editions" with no way forward.
- **Lead headline minimum 40 pt → 28 pt** (TT-CLE-001 and the 100 themed families; the official TT-REF-001 is unchanged).
  - A 30-character headline did not fit TT-CLE-001's one-line lead box, so normal own headlines were blocked at preflight.
  - Lowering only the minimum keeps every previous fit unchanged. The seed created new template versions; existing issues keep theirs.
- **Sign-in race fixed:**
  - Reloading a page or using a second tab while a token refresh was in flight presented the just-rotated refresh token. That was treated as theft and signed the user out everywhere.
  - Fix: a 20-second rotation grace period that continues from the live successor, and concurrent refreshes of one token both succeed.
  - Reuse after the grace window still revokes the whole session family (unit and integration tested).
- **Tests:**
  - New `own-content.e2e` 21/21.
  - Issues UI 25/25 (edition quick-add, write story with photo upload, own advertisement in a real browser).
  - Designer UI 26/26, designer API 48/48, compliance 26/26, print 30/30, approval 58/58, auth 40/40, templates 17/17.
  - Auth unit tests 13/13 and template unit tests 39/39.
  - **Not rerun after these changes:** website, site, CMS, careers, commercial, admin CMS, e-paper, design library, admin panels, layout engine, issues API, assist, UI checklist. Next full regression.

## Regression reg12 (2026-11-29)
Compliance **26/26**, assist **15/15**, issues UI **18/18**, designer UI **26/26**, approval **58/58**, site **69/69**, e-paper **44/44**, website UI **77/77**, admin CMS UI **34/34**, UI checklist **29/29**. All green. The website test now matches the "View all" link by name; the arrow became an icon.

## Full regression reg10 (2026-11-28)
21 suites on freshly seeded stacks: design library **88/88**, e-paper **44/44**, approval **58/58**, admin panels **35/35**, print **30/30**, issues API **48/48**, layout engine **17/17**, designer API **48/48**, auth, CMS **93/93**, careers **51/51**, commercial **70/70**, site **69/69**, admin CMS UI **34/34**, careers UI **17/17**, commercial UI **18/18**, website **77/77**, UI checklist **29/29** — all green. Three browser suites failed on outdated expectations after the gallery change (100 → 101 designs, "Back" → "Page 4") and an ambiguous label in the new page-design panel ("1. Front page" → "Design page 1 — Front page"); the tests and label were fixed and re-run (below).

## Phase 8 — completed modules
- **Issue workflow:** draft → in design → editorial review → design review → compliance review → approved → ready for print → published → archived.
  - Returns and reopens need a reason; reopening an approved issue starts **version N+1**.
  - Every review/approval/print/publish step stores an **immutable snapshot**, viewable read-only in the admin.
  - Pages are locked outside draft and in-design.
- **Server issue checks, used as gates:**
  - Errors: imprint completeness, masthead and imprint blocks present, protected zones visible, stories withdrawn from the website after placement.
  - At final approval, also errors: registration verified, every booked ad placed.
  - Warnings: stories edited since placement, empty slots.
  - **"Ready for print" requires the latest preflight of the current version to have passed** (Phase 9).
- **Assignment** of designer, editor and deadline, with notifications; approvers are notified when an issue waits for review.
- **Pages:** add or remove inside pages in fours, built from the template's inside designs. The back page stays last, and pages with placed ads cannot be removed.
- **Auto-fill:** fills empty slots only. The front-page lead goes first (featured, then breaking); then section pages by role, with the city page preferring the edition's stories; then the rest of the front. No duplicates, never sponsored, prefers photos where a slot has one.
- **Print advertisements:** confirmed bookings for the edition and date are placed into ad zones (approved creative only, once per booking, size and page warnings). The booking becomes PLACED, and the creative renders on the page.
- **Publication schedules:** days, template and deadline per edition. The worker creates draft issues daily at 06:00 IST for the next seven publishing days (idempotent); a manual "create now" is available.
- **Shared code:** the materializer moved into `template-schema`; issue-page writing and schedule generation live in `database` jobs shared by the API and the worker.

## Phase 8 test results (2026-11-27)
| Suite | Result |
|---|---|
| Unit: shared 39 (+ issue workflow 4), template-schema 28 | ✅ |
| `tests/integration/issues.e2e.cjs` (assignment, auto-fill, pages, print ads, full workflow with gates and snapshots, withdrawn stories, schedules) | **49 / 49** ✅ |
| `tests/e2e/issues.e2e.cjs` (browser: checks, auto-fill, ±4 pages, ad placement, approvals, print-ready refused without preflight, reopen, snapshot viewer, schedules) | **17 / 17** ✅ |
| **Full regression** (16 suites, fresh stacks) | issues 49 + 17, templates 17, layout 17, designer 48 + 26, auth 39, cms 93, careers 51, commercial 70, site 69, admin-cms 34, careers UI 17, commercial UI 18, website 77, checklist 29 — **all ✅ (671 checks)** |

Found and fixed during Phase 8 QA:
- **Auto-fill window:** auto-fill excluded stories published before "issue date − 3 days", so a future issue got nothing; the window now counts back from whichever is earlier, today or the issue date.
- **Auto-fill ranking:** edition-local stories outranked the featured story for the front-page lead.
- **Withdrawn stories:** an unpublished story returns to APPROVED and was still treated as printable; it is now flagged as withdrawn after placement.
- **Error messages:** the issue page refreshed after showing its message, and error text was duplicated.

## Phase 7 — completed modules
- **100 original template families** (13 categories, quotas met), each with EN and HI variants of all four pages:
  - TT-CLE-001 is hand-built; 99 come from a **newspaper layout grammar** (guillotine partitions into editorial modules), category archetypes and category themes. Hindi is an adaptation: Devanagari faces, 1.4 body leading, deeper headline modules, no tracking or uppercase.
  - An offline seed search (`scripts/generate-library.ts`) accepted only valid, linted families with < 0.78 structural similarity to every other family, mirror images included. The highest pairwise score is 0.777; the audit gate is 0.82.
  - **`auditLibrary` → complete: true**: 100 valid, quotas met, 0 duplicates, 0 warnings.
- **Fonts:** Merriweather, Playfair Display, Hind, Tiro Devanagari Hindi and Noto Sans Devanagari added (self-hosted, OFL). The `@scarf/scarf` telemetry install script stays blocked.
- **Template sync and API:** templates sync into the database through the seed. `GET /templates` returns lightweight previews (~170 KB vs 4 MB); `GET /templates/:id` returns full specs.
- **Admin Templates gallery:**
  - Category filter, search, EN/HI and page switcher.
  - Family detail with all four pages, typography specimens in the real fonts, palette and identity notes.
  - "New issue with this template".
- **Legal framing:** the templates carry the statutory particulars as protected zones (see TEMPLATE_GUIDE.md). They are not described as government-approved, because Indian law prescribes particulars, not layouts or typography.
- **Fixed:** the admin `Select` linked its label only via `name`, so unnamed selects had no accessible label (now `useId`).

## Phase 7 test results (2026-11-27)
| Suite | Result |
|---|---|
| Unit: template-schema 28 (library audit: 100 valid, quotas, no duplicates, deterministic, no warnings, HI headline room; materializer EN/HI) | ✅ |
| `tests/e2e/templates.e2e.cjs` (100 seeded, 13 categories, previews, detail; **all 200 variants build four-page issues**; gallery filter/EN-HI/back-page; detail specimens; designer for one family per category in both languages; **every template typeface installed and actually loaded**; no JS errors) | **17 / 17** ✅ |
| **Full regression** (14 suites, fresh stacks) | templates 17, layout 17, designer API 48, designer UI 26, auth 39, cms 93, careers 51, commercial 70, site 69, admin-cms 34, careers UI 17, commercial UI 18, website 77, checklist 29 — **all ✅ (605 checks)** |

## Sample data (requested 2026-11-27)
- `npm run db:seed:demo` adds **optional, clearly labelled sample content** through the real services. It includes:
  - 14 English and 8 Hindi fictional civic stories (no real people), by the "Sample Desk" reporter and tagged "Sample content".
  - 10 photos watermarked SAMPLE IMAGE.
  - Homepage lead, supporting stories and trending topics; EN and HI photo stories.
  - A "SAMPLE ADVERTISEMENT" web banner.
  - A sample Mumbai issue built from TT-CLE-001 with stories placed.
  - A sample vacancy.
  - City editions, if missing.
- `npm run db:unseed:demo` removes exactly what was added (tracked in the `demo.manifest` setting), including stored files. Verified: every count returns to zero, and 33 → 0 stored files.
- Never part of the normal seed. **No demo data can reach the live server (publisher's rule, 2026-12-04):**
  - The tool refuses in production mode and for any database that is not on the same computer. There is no override.
  - It is deleted from the server image.
  - `samples/` and `reference-designs/` are excluded from the image and the bundle.
  - Legal and policy pages are deliberately not created.
- **Complete sample newspaper (final deliverable): done, regenerated 2026-12-03** with `npm run db:seed:demo-epaper`.
  - Made through the real workflow, on the publisher's official design (TT-REF-001): 4 pages, with pages 1–2 in English and pages 3–4 in Hindi.
  - Every story slot is filled. Compliance checks passed; the issue was submitted (TT/SUB/2026-27/00003) with **preflight passed**, then approved and published.
  - The print PDF and e-paper pages were rendered by the print pipeline, and the e-paper is public at `/en/epaper/<id>`.
  - A copy of the PDF is in `samples/trieagle-times-sample-newspaper.pdf`.
  - Imprint particulars are clearly SAMPLE; nothing claims registration or government approval.
  - Fixes made while preparing it:
    - The masthead strip said "Page 4" for the total page count; it now says "Pages 4" ("कुल पृष्ठ 4").
    - Sample stories now have 6 paragraphs, so frames are filled.
    - The seed could attach the sample Mumbai issue to the sample e-paper publication; it now always picks the real dailies.
    - Re-running reuses the sample publication when other issues use it.
    - Removing sample photos also removes their auto-processed versions.
  - Checked: the PDF and the e-paper image both show every line, with no clipping.
  - Remaining white space on some pages comes from short sample stories in large frames (most visible on the Hindi pages). It is a sample-content limitation, not a layout fault.

## Phase 6 — completed modules
- **`@trieagle/layout-engine`:** newspaper text layout over a pluggable measurer.
  - Fixed leading and column capacity.
  - Threads across frames and across columns inside a frame.
  - Widow/orphan control (minimum 2 lines); sub-headings kept with their text.
  - Drop caps.
  - Headline fitting within the style's min/max size.
  - Fixed-size block checks.
  - **Overflow is always reported (words, characters, lines), never clipped.**
- **Chromium as the single text engine:** `DomMeasurer` reads line breaks from the browser itself (HarfBuzz shaping, English hyphenation) by binary search over grapheme boundaries, so Devanagari clusters are never split. The designer renders with the same CSS (`textCss`, `runCss`, `paragraphStyle`) and Phase 9 will print through the same engine. Screen and paper therefore share one implementation (see NEWSPAPER_DESIGNER_GUIDE.md for why the Phase 1 Konva + glyph-engine plan was replaced).
- **Template library sync:** templates are kept in code and synced to the database by the seed (`syncTemplateLibrary`). The sync is idempotent and writes a new immutable version only when a spec changes.
- **Issues:**
  - Built from a template in the publication's language: four pages, blocks in mm, text styles copied, threads linked, protected zones flagged.
  - Pinned to the exact template version.
  - Automatic issue numbers per edition; edition must belong to the publication.
- **Designer:**
  - Page canvas in real mm/pt with guides.
  - Drag, resize, grid snapping, arrow-key nudges, undo/redo; add text, headline, photo, caption and rule blocks.
  - Inspector (geometry, lock/hide, text, threading, internal columns, photo with effective-PPI warning).
  - Story placement into slots (snapshot; flags stories edited after placement).
  - Checks panel: overset text, headline that does not fit, text beyond its frame, photo under 200 ppi, incomplete imprint, unverified registration. Problem blocks are drawn on top, so overflow is never hidden.
  - The logo keeps its aspect ratio.
- **Safety:**
  - Atomic batched edits with optimistic page revisions (no lost updates).
  - Protected zones (masthead, imprint, ads, corrections, classifieds) need `designer.edit_protected_zones` and are audit-logged; locked blocks stay put.
  - Blocks stay within page plus bleed.
  - Threads cannot loop, and deleting a middle frame re-joins the thread.
  - Issues are editable only in Draft/In design.

## Phase 6 test results (2026-11-27)
| Suite | Result |
|---|---|
| Unit: layout-engine 14 (flow, threading, widows/orphans, headings, drop cap, overflow, fitting), validation 18 (+ print paragraphs), api 48 (+ materializer EN/HI) | ✅ |
| `tests/e2e/layout-engine.e2e.cjs` (real Chrome: predicted vs rendered lines for EN, EN drop cap, EN hyphenated narrow columns, EN sub-heads/quotes, HI; headline fitting EN/HI; 1,600-word flow in 22 ms) | **17 / 17** ✅ |
| `tests/integration/designer.e2e.cjs` (templates, issue creation rules, pages, revisions, protected zones + audit, locks, bounds, threads, placement rules, snapshots) | **48 / 48** ✅ |
| `tests/e2e/designer.e2e.cjs` (designer role in the browser: issues, thumbnails, story placement, fitting, overset flag, frames contain their text, drag + snap, nudge, undo/redo, protected masthead, inspector edit, Hindi page, imprint check) | **26 / 26** ✅ |
| **Full regression** (13 suites on fresh stacks) | layout 17, designer API 48, designer UI 26, auth 39, cms 93, careers 51, commercial 70, site 69, admin-cms 34, careers UI 17, commercial UI 18, website 77, checklist 29 — **all ✅** |

Found and fixed during Phase 6 QA:
- **Font names:** Fontsource registers variable fonts as "<Name> Variable", so font stacks now list both names; otherwise measurement would have fallen back to Georgia.
- **Sub-headings and quotes:** they were rendered bold/italic but measured in roman; one `paragraphStyle()` now serves both.
- **Hidden overflow:** a headline that did not fit spilled under the photo; problem blocks are now drawn on top.

## Phase 5 — completed modules
- **Homepage (EN and HI, separate)**, rendered per request and assembled by the API, which caches it until the next staff change:
  - Header: utility strip (date, edition picker, language switch, E-paper); logo; search; sticky section nav with Regional and More dropdowns. On phones, a compact header with a full-screen menu.
  - Breaking ticker (pinned stories plus anything marked Breaking in the last 24 h; pauses on hover; respects reduced motion) and trending-topic chips.
  - Top of page: lead story with a large photo, a supporting column (feature plus thumb rows), and a rail with Latest and Most-read.
  - Special Coverage band.
  - Configurable sections: Big News, Latest, every category (National, State, Maharashtra, Politics, Business, Investigation, Legal, World, Technology, Sports, Entertainment, Lifestyle, Education), Topic sections, Videos, Short videos, Photo stories, and a Regional section that follows the reader's chosen edition. Each has a "View all" link.
  - Layouts adapt to how much is published, so a young section never leaves empty columns.
  - Labelled ad slots (top banner, sidebar, in-feed, between sections, footer) are served from Phase 4 bookings only when the booking is confirmed, the creative is approved, and the current time is within the window. Ad links use `rel="sponsored"`.
- **Homepage CMS** (`/homepage` in the admin), per language:
  - Lead, supporting, breaking-pin and special-coverage slots, with a story picker, optional schedule window and optional edition.
  - Section order, visibility and titles.
  - Trending topics.
  - Changes go live immediately.
- **Article pages:**
  - Canonical URL `/<lang>/<section>/<slug>`; a wrong section in the URL gets a 308 redirect.
  - Byline, dates, photo and credit, public corrections, tags, related stories (editor-linked first, then same section, then latest; never sponsored; never unpublished) and the other-language version.
  - Sponsored banner; share links; `NewsArticle` JSON-LD (`isAccessibleForFree`); Open Graph.
- **Listings:** section (with subsections), topic, edition, author, latest, team, and search (EN and HI, including Devanagari).
- **Videos** (`/videos` in the admin): YouTube only, by link or id in any common form. Embedded via youtube-nocookie. Standard or short; featured; optional library thumbnail.
- **Photo stories / galleries** (`/galleries`): ordered photos with captions. Publishing requires at least 2 photos, all with alt text.
- **Pages & policies** (`/pages`): About, Contact, Advertise, Privacy, Terms, Disclaimer, Corrections, Grievance, Ethics, in EN and HI, each Draft or Published. The footer lists published pages only; drafts return 404.
- **Grievances:** the contact form issues a gap-free ticket `TT/GRV/<FY>/<n>` and tells the reader the 15-day response date. It records consent, notifies grievance officers, and has a honeypot whose reply is indistinguishable from a real one. The admin grievance desk is Phase 10.
- **Website analytics** (`/analytics`), cookie-less:
  - Daily-salted hashes; crawlers and headless browsers excluded; DNT/GPC respected.
  - Page views, visitors, devices, sources, most-read, sections, editions and languages, with CSV export.
  - Most-read feeds the homepage.
- **Feeds:** `sitemap.xml`, Google News sitemap, RSS per language, `robots.txt`.
- **Production hardening found in Phase 5 QA:**
  - **Rate limiting is now per signed-in user** (600/min, `STAFF_RATE_LIMIT_PER_MIN`) and per IP for anonymous traffic (120/min). Before, an entire newsroom behind one office IP shared 120 requests a minute.
  - **Takedowns are immediate:** any successful staff write invalidates the public cache, and website pages fetch content fresh (no stale-while-revalidate). A withdrawn story disappears from the homepage, related stories and sitemaps on the next request.
  - **Editor-linked related stories are filtered to published only** (a draft or withdrawn story could otherwise have leaked).
  - **Sponsored content** is labelled in every card type, including compact lists, and is never auto-picked for the lead, supporting, Big News or breaking slots.
  - **Link policy shared** by the API, admin editor and website: http(s), mailto, tel, or a path on this site. Protocol-relative and script links are refused.
  - **Accessible gold** (`gold-ink`, 5.8:1) for small sponsor text.
  - **Unique landmark names** (footer nav no longer duplicates "Sections").

## Phase 5 test results (2026-11-26)
| Suite | Result |
|---|---|
| Unit: shared 35, validation 17 (+ link policy), template-schema 18, ui 3, database 7, storage 3, api 42 | ✅ all pass |
| `tests/integration/site.e2e.cjs` (roles, staff rate limit, curation rules, **immediate takedowns**, videos, galleries, pages, grievances, analytics privacy, public API hygiene) | **69 / 69** ✅ |
| `tests/e2e/website.e2e.cjs` (real newsroom built through the API; homepage EN/HI; desktop 1440, tablet 820 and phone 390 with no horizontal overflow; article, section, search, video, photo story, policy page, grievance form; homepage CMS reorder and topics; analytics; feeds; every image request succeeds; no JS errors) | **77 / 77** ✅ |

**Full regression after Phase 5** (each suite on its own freshly seeded stack): auth 39/39, cms 93/93, careers API 51/51, commercial API 70/70, site API 69/69, admin-cms UI 34/34, careers UI 17/17, commercial UI 18/18, website UI 77/77, Phase 1 checklist 29/29 — all ✅. Two older tests needed updating for Phase 5: cms expected 12 seeded categories (now 15) and created `education` (now seeded); the checklist's language-switch link became ambiguous once the new footer added a second one.

Bugs found and fixed during Phase 5 QA:
- **Staff rate limit:** the limit was shared by the whole office IP, so a busy desk got 429s.
- **Withdrawn content stayed live:** up to 30 s on the API homepage cache, and longer in the website's stale-while-revalidate fetch cache, which also survived restarts.
- **Related stories:** editor-linked related stories were not filtered to published.
- **Sponsored stories:** they were auto-filled into the supporting column and unlabelled in compact lists.
- **Section reorder:** saving section order failed (the admin sent read-only fields).
- **Links:** site-relative links (`/en/contact`) were refused in rich text.
- **Accessibility:** footer nav duplicated the "Sections" landmark name; sponsor text in gold was below AA contrast.
- **Layout:** sparse sections left empty columns.
- **Grievances:** the honeypot reply looked different from a real ticket, and readers weren't told the response date.

## Phase 4 — completed modules
- **Billing identity** (GSTIN with check-digit validation, SAC code, default GST, terms, bank details) in Settings.
- **Editions management** (pulled forward from Phase 8; bookings need editions).
- **Advertisers** with GSTIN/PAN validation, state and PAN derived from GSTIN, duplicate protection, outstanding balance.
- **Rate cards** (per column-cm or flat, GST, validity; retire-don't-edit).
- **Bookings** for print (edition, dates, page, placement, columns × cm, colour) and website slots; exact paise pricing with discount and GST; linked repeat series; gap-free booking numbers; **race-free space reservation** (transaction-scoped advisory locks — 5 parallel attempts on one slot → exactly 1 succeeds); lifecycle with cancellation reasons; versioned creatives with approval, required before placing.
- **GST invoices**: drafts → issue with gap-free `TT/INV/<FY>/<n>` numbering, frozen supplier/buyer snapshots, CGST+SGST vs IGST by place of supply, SAC per line, amount in words (lakh/crore), printable invoice and receipt (A4 print CSS), payments with numbered receipts (row-locked: no over-collection), void (unpaid only) frees bookings.
- **Reports**: revenue booked / invoiced / received by advertiser, edition, publication or month; CSV export (formula-injection safe); receivables ageing; dashboard commercial figures.

## Phase 4 test results (2026-11-26)
| Suite | Result |
|---|---|
| `packages/shared` commercial maths (paise, pricing, GST split, GSTIN checksum, FY, words) | ✅ |
| `tests/integration/commercial.e2e.cjs` | **70 / 70** ✅ |
| `tests/e2e/commercial.e2e.cjs` (browser: rate card → advertiser → booking → creative → invoice → payment → receipt → report) | **18 / 18** ✅ |
| Full regression of all earlier suites | see "Full regression" below |

Bugs found and fixed during Phase 4 QA: resizing a booking re-ran the availability check and was wrongly refused when a classified legitimately shared its position (now only a position change is checked); booking space checks were not race-safe (now advisory-locked inside the transaction); invoices showed only the numeric place-of-supply code (now with the state name).

## Phase 3 — completed modules
- **Vacancies (HR):** create (draft), edit, publish, close, reopen; English or Hindi adverts with Unicode slugs; URL frozen once advertised; deadline handling (closes automatically after the deadline, end of day IST); experience range validation; application counts.
- **Public careers pages** (`/en/careers`, `/hi/careers`, vacancy pages): bilingual chrome, Devanagari typography, schema.org JobPosting, rendered per request so new vacancies appear immediately; footer Careers link now live.
- **Application form:** resume PDF/.docx detected by content (legacy .doc, macro documents, other zips and executables refused), ≤ 5 MB, honeypot (bots get a normal-looking reply, nothing stored), consent tied to a **versioned privacy notice** (outdated version refused), duplicate check (30 days), per-IP rate limit, HTTPS-only portfolio links.
- **Applicant data protection:** resumes stored privately under RESUME scope (never in the media library), original file names not kept, IPs on consent records HMAC-hashed, every view and download audit-logged, audit entries contain no personal data, erasure on request (consent kept without email), configurable retention with a **daily purge job** in the worker (active stages exempt).
- **Review pipeline:** stages Received → Screening → Shortlisted → Interview → Offered → Hired / Not selected / Withdrawn, with history (who, when, note), internal notes, HR notifications for new applications.
- **Platform:** new `@trieagle/storage` package (shared by API and worker — also needed for Phase 9 PDFs); `media.scope`; `applications.delete` permission; worker cron job.

## Phase 2 bug-fix round (requested with CONTINUE)
Found by code review and proven fixed by 11 new regression checks in `cms.e2e.cjs`:
1. Every save created a new version listing all fields as changed (class-transformer `undefined` keys) — now only fields actually sent are compared/saved.
2. Article bodies stored editor-only link attributes (`target`, `rel`, `class`) unvalidated and caused permanent "unsaved changes" — bodies are now stored in one canonical, sanitised form shared by editor and server.
3. JSONB key reordering made unchanged bodies/lists count as edits — structural comparison (`sameJson`) on the API too.
4. A scheduled or published story could be edited or restored into an unpublishable state — now refused (422) and rolled back.
5. Version restore ignored section, subsection, byline, labels and sponsor label — full restore; unavailable references kept and reported.
6. Re-sending the same section cleared the subsection.
7. The byline picker exposed staff email addresses to every writer.
8. A media file used as a reporter photo could be deleted.
9. The upload-size limit ignored `.env` (env loaded after modules read it) — `.env` now loads first.
Also fixed in Phase 3 QA: careers pages cached an "API unavailable" state from build time (now rendered per request); resume size shown as "0 KB" for small files.

## Phase 3 test results (2026-11-26)
Full regression, every end-to-end suite on a freshly migrated and seeded database:

| Suite | Result |
|---|---|
| Unit tests + typecheck (`turbo run typecheck test`, 25 tasks) | ✅ |
| `auth.e2e.cjs` (auth & RBAC) | **39 / 39** ✅ |
| `cms.e2e.cjs` (Phase 2 CMS + 11 bug-fix regressions) | **93 / 93** ✅ |
| `careers.e2e.cjs` (vacancies, applying, privacy, HR review, erasure, retention, rate limit) | **51 / 51** ✅ |
| `tests/e2e/admin-cms.e2e.cjs` (newsroom in the browser) | **34 / 34** ✅ |
| `tests/e2e/careers.e2e.cjs` (candidate applies on the website; HR reviews in the admin) | **17 / 17** ✅ |
| Phase 1 user checklist in the browser | **29 / 29** ✅ |
| Retention purge against the real database and storage | ✅ |
| Production builds: api, worker, web, admin | ✅ |

## Phase 2 — completed modules
- **Users:** list/search, create with one-time temporary password, edit, suspend/deactivate (revokes sessions), temporary-password reset, 2FA reset. **No privilege escalation** (cannot grant or manage beyond your own permissions; applied to RBAC endpoints too). Forced password change on first sign-in; self-service password change.
- **Editorial workflow:** shared state machine (Draft → Submitted → Under review → Approved → Scheduled → Published; Returned, Rejected, Archived, Unpublish, Restore, Reopen), separation of duties (no self-approval unless policy allows), mandatory comments on return/reject/unpublish, publish-readiness checks, ownership scoping (reporters see only their own stories; others' drafts return 404).
- **Articles:** language-specific stories linked as counterparts (never auto-translated), allow-listed rich-text body (TipTap ⇄ server schema), Unicode/Devanagari slugs, optimistic locking (409 on stale saves), version snapshot on every save + restore-as-new-version, corrections/clarifications/right of reply, tags (per language), related stories, editions, byline, featured image, SEO fields, breaking/featured/sponsored labels, internal notes.
- **Scheduled publishing:** worker job every minute; claim-once semantics; attributed to the scheduling editor; author notified.
- **Media library:** magic-byte type detection (SVG refused), size/pixel limits, checksum dedupe, private full-quality originals, metadata-stripped WebP renditions via signed expiring URLs, bilingual alt text/captions, credit & rights, print-quality indicator, in-use protection. Storage driver: S3-compatible or local (dev only).
- **Taxonomy & bylines:** bilingual categories and subcategories (deactivate when in use), language-specific tags, reporters linked to logins or external contributors.
- **Notifications:** in-app, for submissions (to reviewers) and editorial decisions (to authors); header bell + page.
- **Audit log viewer**, **Settings** (masthead, registration with evidence-backed verification that resets on change, imprint particulars and legal-wording template with live preview, editorial policy), **dashboard chart** (stories per day by language; palette validated for colour-vision deficiency; table view).
- **Admin UI** for all of the above, with English/Hindi-aware inputs (Devanagari fonts and leading in Hindi fields).

## Phase 1 — completed modules
- **Monorepo:** npm workspaces + Turborepo, 4 apps and 5 packages, strict TypeScript.
- **Database:** Prisma schema (62 tables, 33 enums) covering every Section 20 entity, initial migration, idempotent seed.
- **Authentication:** Argon2id, lockout, JWT access tokens bound to session families, refresh rotation with reuse detection, absolute session lifetime, CSRF header, TOTP 2FA (encrypted secrets, replay protection, recovery codes), 2FA enforced for privileged roles, session management, audit logging, rate limiting.
- **RBAC:** 103-permission catalogue, 9 system roles, custom roles (Super Admin), deny-by-default guard, sensitive permissions force 2FA, last-Super-Admin protection.
- **API:** NestJS with global validation, centralised exception filter, helmet, CORS, request IDs, Swagger, health, public publication profile, live dashboard overview.
- **Worker:** BullMQ worker with a repeatable heartbeat. Queue names are shared with the API.
- **Brand:** masters preserved, transparent derivative (lossless over white), `Logo`, editable bilingual `Masthead`, `ImprintLine`, brand colours sampled from the artwork.
- **Design system:** Tailwind v4 token set (white/warm-white, navy, gold, brand red), self-hosted OFL fonts (Source Serif 4, Inter, Noto Serif Devanagari, Mukta), language-scoped font stacks.
- **Web shell:** `/en` and `/hi` with hreflang/canonical, masthead from the API, section navigation, footer, honest empty state.
- **Admin shell:** login with a 2FA challenge, enforced 2FA enrolment, dashboard (live data), account security (2FA and sessions), roles & permissions editor, brand/design-system reference, permission-filtered navigation showing the phase for each module not yet built.
- **Template architecture:** zod schema, mm/grid geometry, structural validator, mirror-aware duplicate detector, library audit with quotas, reference family TT-CLE-001 "The Ledger" (EN + Devanagari-adapted HI, four pages each).
- **Compliance architecture:** categorised rule model, validator-key registry contract, versioning, overrides, 20 seeded rules marked pending legal review, disclaimer constant.

## Phase 2 test results (2026-11-26)
| Suite | Result |
|---|---|
| Unit tests, all workspaces (`turbo run typecheck test`, 22 tasks) | **103 / 103** ✅ (shared 19 · validation 14 · template-schema 18 · ui 3 · database 7 · api 40 · admin 2) |
| `tests/integration/auth.e2e.cjs` — auth & RBAC over HTTP | **39 / 39** ✅ |
| `tests/integration/cms.e2e.cjs` — users, workflow, scoping, locking, versions, corrections, Hindi, media, taxonomy, settings, audit | **81 / 81** ✅ |
| `tests/e2e/admin-cms.e2e.cjs` — browser (Playwright + Chrome): reporter → editor → publish, Devanagari typing, upload, conflict, corrections, users, settings | **34 / 34** ✅ |
| Scheduled publishing against the real database (not early, exactly once, attributed, author notified) | ✅ |
| Phase 1 user checklist in the browser (2FA enrolment, custom role, TOTP + recovery sign-in, `/en` ↔ `/hi`, 390 px phone, design system) | **29 / 29** ✅ |
| Production builds: api, worker, web, admin (19 routes) | ✅ |

All database tests ran on PGlite (PostgreSQL 19 engine in WASM), each end-to-end suite on a freshly migrated and seeded database. Repeat them on the Docker Postgres 17 image during setup.

## Phase 1 test results (2026-11-26)
| Suite | Result |
|---|---|
| `@trieagle/shared` unit | 10 / 10 ✅ |
| `@trieagle/validation` unit | 3 / 3 ✅ |
| `@trieagle/template-schema` unit | 18 / 18 ✅ |
| `@trieagle/ui` unit | 3 / 3 ✅ |
| `@trieagle/database` seed-data unit | 7 / 7 ✅ |
| `@trieagle/api` unit | 24 / 24 ✅ |
| Auth/RBAC end-to-end over HTTP (`tests/integration/auth.e2e.cjs`) | 39 / 39 ✅ (lockout check re-run in a separate rate-limit window; see Known issues) |
| Migration applied → live DB vs schema diff | No difference ✅ |
| Seed run ×3 | Idempotent ✅ |
| `turbo run typecheck test` (22 tasks) | ✅ |
| Typecheck (all workspaces) and production builds (api, worker, web, admin) | ✅ |
| Visual check (headless Chrome): web EN/HI desktop + 500/640 px, admin login, design system | ✅ after fixes below |

Database tests ran on PGlite (a PostgreSQL 19 engine compiled to WASM) because Docker isn't available on the build machine. Repeat them on the Docker Postgres 17 image during setup.

## Architecture decisions
1. Pinned proven majors (Next 15, Nest 11, Prisma 6, TS 5.9, Zod 3, Vitest 3) instead of the newest majors.
2. One article per language, linked by `story_groups`. Publication = language × frequency.
3. Access tokens in memory, refresh token in an HttpOnly SameSite=Strict cookie. The admin proxies the API on its own origin.
4. System roles live in code; custom roles live in the DB.
5. Compliance validators are code referenced by key; rules are versioned data.
6. Templates are grid-based specs with structural duplicate detection; branding is referenced, never copied.
7. Self-hosted fonts instead of `next/font/google`. The Google loader failed at build, and print needs local font files anyway.

## Database changes
- `20261126000000_init` — initial schema (includes `users.mfa_last_used_step`, `website_analytics_daily.language_scope`).
- `20261126100000_phase2_cms` — `users.must_change_password`, `articles.scheduled_by_id`, `media.renditions`, index `media(uploaded_by_id)`. Additive only.
- `20261126200000_phase3_careers` — `MediaScope` enum + `media.scope`, job post `positions`/`salary_range`/`closed_at`, applicant `experience_years`/`current_role`/`portfolio_url`, `job_application_events`, indexes. Additive only.
- `20261126300000_phase4_commercial` — `document_sequences` (gap-free numbering), booking `rate_card_id`/`discount_percent`/`cancel_reason`, invoice supplier/buyer snapshots, per-line GST. Additive only.
- `20261128100000_design_library`: see the design library section above. Additive only.
- `20261128000000_two_level_issue_approval`: issue statuses PENDING_APPROVAL, REVISION_REQUESTED and REJECTED; `newspaper_versions.reference`; `issue_reviews`. Additive only.
- `20261127100000_phase8_issue_builder`: `publication_schedules.template_id`. Additive only.
- `20261127000000_phase6_designer`: `newspaper_pages.revision` (optimistic locking). Additive only.
- `20261126400000_phase5_public_site` — video `kind`/`provider`/`external_id`/`thumbnail_media_id`/`duration_sec`/`is_featured`; `ad_bookings.click_url`; `photo_galleries` + `photo_gallery_items`; `homepage_slots` (zone, edition, schedule window); `homepage_sections`; `trending_topics`; `static_pages`; `visitor_days` (daily-salted visitor hashes, purged after 2 days). Additive only.

## Template progress
**100 / 100 families**, all valid, quotas met, no near-duplicates (`auditLibrary().complete === true`), **plus the official design TT-REF-001** (outside the quota) and any approved custom designs.

## Compliance progress
Framework and 20 rules seeded, all `PENDING_LEGAL_REVIEW`. Rule evaluation engine and UI: Phase 10.

## Print-production progress
Specs, defaults and the export/preflight data model are defined. Pipeline: Phase 9.

## Blocked / needs publisher input
1. **Print-grade logo:** the supplied logo is 851 px wide (~100 ppi at masthead size). Need vector or ≥ 3000 px artwork before Phase 9.
2. **Registration details:** verify `MHBIL/26/A8510` against the certificate. Counsel should review the "RNI" wording, since PRGI is the authority under the 2023 Act.
3. **Imprint wording and particulars:** need legal-approved wording. The reference PDF's own imprint reads "Printed by Published by Mohammed Azad Saheb on behalf of Mohammed Azad Saheb, printed at and published at Room No.106, 1st floor, Bldg No. R-6, Aman SRA CHS, R. M. Road, Gulshan Nagar, Jogeshwari West editor Mohammed Azad Saheb." **The printer's name and the printing press are missing from it**, and those are required particulars. They were not filled in for the publisher: enter the complete, legally checked particulars (and the cover price) in Settings → Publication profile. The imprint check blocks submission until they are complete.
4. **Hindi labels:** sign-off on draft Hindi tagline, section and category names.
4a. **Applicant privacy notice:** the careers notice (EN + HI, `CAREERS_NOTICE` in `apps/web/lib/careers.ts`) is a draft describing what the system does; legal review against the DPDP Act 2023 and rules is needed before go-live. Bump `CAREERS_NOTICE_VERSION` whenever it changes. Also confirm the retention period (default 12 months).
5. **Printer specification:** PDF/X level, ICC profile, ink limit.
5a. **Tax set-up:** confirm with the tax adviser the SAC code (pre-filled suggestion only when entered), the GST rate(s) for print and digital advertising, and the invoice wording; enter the publisher's real GSTIN and bank details in Settings → Billing identity.
6. **Website pages:** starting drafts for all nine pages (EN + HI) are in Pages & policies. The publisher must enter real Contact details (legal name, registration, address, emails, Editor, an appointed Grievance Officer resident in India, hosting and email providers, retention periods, courts' city), write the About Us history paragraph, have the legal pages reviewed by counsel, and publish. Until then the pages stay hidden.
7. **Website ad creatives:** real campaigns and click-through URLs come from the sales team (the Phase 4 booking flow).

## Known issues / limitations
- RBAC permission cache is per-process (30 s TTL), and the rate limiter is in-memory. Both move to Redis before running multiple API instances (Phase 12).
- Site search uses case-insensitive substring matching over headline, summary, body text and tags. It is correct for EN and HI, but at archive scale it needs a `pg_trgm` GIN index (Phase 12).
- The public-content cache and its invalidation are per process. With several API instances, move the generation counter to Redis or set the cache TTL to 0 (Phase 12).
- Video cards without a library thumbnail load YouTube's thumbnail from `i.ytimg.com`, which reveals the reader's IP to Google. Uploading a library thumbnail avoids it; the video player itself uses youtube-nocookie.
- The e2e suite enrols the seeded Super Admin in 2FA, so run it on a freshly seeded database.
- Malware scanning of uploads is not configured (`scan_status = NOT_SCANNED`); uploads are type-verified and images are re-encoded. A ClamAV (or cloud AV) hook is planned for Phase 12.
- Notifications are in-app only; email delivery comes with the notification worker (later phase). Applicants therefore receive their reference on screen but no confirmation email yet.
- Article editor saves explicitly (Save / Ctrl+S, unsaved-changes warning); autosave is reserved for the page designer.
- **Fixed during Phase 2 QA:** credentials could appear in the URL if Sign in was clicked before the page hydrated; a malformed article body crashed the API with 500 (now 400); TipTap's `setEditable` plus JSONB key reordering made stories look edited and created spurious versions on every workflow action; chart axis labels overlapped.
- **Fixed during Phase 1 QA:** access tokens could survive logout after a token rotation (now bound to the session family); mirror-image templates escaped duplicate detection (now mirror-aware); fixed-width logo overflowed narrow screens (now responsive); Hindi utilities fell back to system fonts (font variables now language-scoped).
