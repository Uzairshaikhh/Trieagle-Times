# API documentation

Base URL `/api/v1`. Interactive OpenAPI docs are at `/api/docs` (non-production). Errors share one shape: `{ statusCode, error, message, code?, details?, requestId }`.

## Auth
| Method & path | Auth | Description |
|---|---|---|
| `POST /auth/login` | public, 10/min | `{email,password}` → `AUTHENTICATED` / `MFA_ENROLLMENT_REQUIRED` (`accessToken`, refresh cookie) or `MFA_REQUIRED` (`challengeToken`) |
| `POST /auth/mfa/verify` | public, 10/min | `{challengeToken, code}`; code is a TOTP or recovery code |
| `POST /auth/refresh` | cookie + `X-TT-CSRF: 1` | rotates the refresh token → `{accessToken}` |
| `POST /auth/logout` | cookie + `X-TT-CSRF: 1` | revokes the session family |
| `POST /auth/logout-all` | bearer | revokes all of the user's sessions |
| `GET /auth/me` | bearer | profile, roles, permissions, 2FA state |
| `POST /auth/mfa/setup` | bearer | → `{otpauthUrl, secret, qrCodeDataUrl}` |
| `POST /auth/mfa/enable` | bearer | `{code}` → new 2FA-verified tokens + 10 recovery codes (shown once) |
| `POST /auth/mfa/disable` | bearer | `{code}`; refused when the role requires 2FA |
| `GET /auth/sessions` · `DELETE /auth/sessions/:id` | bearer | list and revoke own sessions |

## RBAC
| Method & path | Permission |
|---|---|
| `GET /rbac/permissions` | `roles.read` |
| `GET /rbac/roles` | `roles.read` |
| `POST /rbac/roles` · `PATCH /rbac/roles/:id` · `DELETE /rbac/roles/:id` | `roles.manage` (custom roles only) |
| `PUT /rbac/users/:userId/roles` | `roles.manage` |

## Other
| Method & path | Auth |
|---|---|
| `GET /health` | public |
| `GET /public/publications` · `GET /public/publications/:slug` | public |
| `GET /admin/overview` | `dashboard.read`; commercial block needs `ad_bookings.read` or `ad_invoices.read`; activity needs `audit.read` |

Error codes include `INVALID_CREDENTIALS`, `ACCOUNT_LOCKED`, `ACCOUNT_INACTIVE`, `MFA_REQUIRED`, `MFA_ENROLLMENT_REQUIRED`, `MFA_CODE_INVALID`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `PERMISSION_DENIED`, `NO_POLICY`, `CSRF`, `SYSTEM_ROLE_READONLY`, `LAST_SUPER_ADMIN`, `UNIQUE_VIOLATION`.

---

# Phase 2 — Administration & CMS

All routes require a bearer token. "any-of" means one listed permission suffices; the service then scopes data (e.g. `read_own` → only your stories). A user with a temporary password gets `403 PASSWORD_CHANGE_REQUIRED` everywhere except Account-security endpoints.

## Account
| Method & path | Notes |
|---|---|
| `POST /auth/password` | `{currentPassword, newPassword}` · policy: ≥ 12 chars, not common, not reused · signs out other sessions · 5/min |

## Users (`users.*`)
| Method & path | Permission | Notes |
|---|---|---|
| `GET /users?q&status&roleId&page&pageSize` | `users.read` | |
| `GET /users/:id` | `users.read` | |
| `POST /users` | `users.create` | `{email, displayName, roleIds[], preferredLanguage?}` → `{user, temporaryPassword}` (shown once) |
| `PATCH /users/:id` | `users.update` (+ `users.deactivate` for status) | `{displayName?, status?, roleIds?, preferredLanguage?}` |
| `POST /users/:id/reset-password` | `users.update` | → `{temporaryPassword}`; revokes sessions |
| `POST /users/:id/reset-mfa` | `users.reset_mfa` | clears 2FA; revokes sessions |

**No privilege escalation:** `PRIVILEGE_ESCALATION` if a role would grant a permission the actor lacks; `TARGET_OUTRANKS_ACTOR` if the target holds permissions the actor lacks. Also `SELF_ROLES`, `SELF_STATUS`, `LAST_SUPER_ADMIN`. The same rule now applies to `/rbac` role creation and assignment.

## Articles
| Method & path | Permission | Notes |
|---|---|---|
| `GET /articles?status&language&categoryId&reporterId&q&mine&sort&page` | any-of `articles.read`, `articles.read_own` | includes `statusCounts` |
| `POST /articles` | `articles.create` | `{language, headline, categoryId, reporterId?, counterpartOf?}` → DRAFT v1 |
| `GET /articles/:id` | any-of read | includes `permissions.actions`, `permissions.canEdit`, `publishBlockers`; others' drafts → 404 for `read_own` users |
| `PATCH /articles/:id` | any-of `articles.update`, `articles.update_own` | **`expectedVersion` required** → `409 VERSION_CONFLICT` if stale. `body` must satisfy the allow-listed rich-text schema (`400 INVALID_BODY`). `SLUG_LOCKED` after first publication |
| `POST /articles/:id/transitions` | any-of read (state machine enforces the rest) | `{action, comment?, scheduledFor?}` — actions: submit, start_review, return*, approve, reject*, schedule, unschedule, publish, unpublish*, archive, restore, reopen (*comment required). Errors: `INVALID_TRANSITION`, `PERMISSION_DENIED`, `SELF_APPROVAL`, `COMMENT_REQUIRED`, `INVALID_SCHEDULE`, `422 PUBLISH_BLOCKED` (with `details[]`) |
| `GET /articles/:id/versions` · `GET /articles/:id/versions/:v` | any-of read | |
| `POST /articles/:id/versions/:v/restore` | any-of update | `{expectedVersion}`; creates a new version |
| `GET /articles/:id/history` | any-of read | workflow events with comments |
| `POST /articles/:id/corrections` | `articles.correct` | `{kind: CORRECTION\|CLARIFICATION\|UPDATE\|RIGHT_OF_REPLY, note}`; published articles only |
| `DELETE /articles/:id` | `articles.delete` | only never-published DRAFT/REJECTED |

Publish blockers: headline ≥ 5 chars, body ≥ 30 words, summary ≥ 20 chars, active category, sponsor label on sponsored content, featured image must be an image with alt text in the article language.

## Media
| Method & path | Permission | Notes |
|---|---|---|
| `POST /media` (multipart `file` + metadata fields) | `media.upload` | type detected from magic bytes (JPEG, PNG, WebP, TIFF, GIF, PDF; SVG refused); ≤ `MEDIA_MAX_UPLOAD_MB`; ≤ 120 MP; duplicate checksum → `{deduplicated: true}` with the existing item |
| `GET /media?kind&q&mine&page` · `GET /media/:id` | `media.read` | items carry signed `urls.thumb` / `urls.web` and `printPpi` |
| `PATCH /media/:id` | `media.update` or own upload | alt text / caption (EN, HI), credit, source |
| `DELETE /media/:id` | `media.delete` | `409 MEDIA_IN_USE` if referenced |
| `GET /media/:id/original` | `media.read` | untouched master (may contain EXIF/GPS); audit-logged |
| `GET /files/:id/:rendition?exp&sig` | public, signed | WebP renditions, metadata stripped, 1 h expiry |

## Taxonomy, reporters, notifications, audit, settings
| Method & path | Permission |
|---|---|
| `GET/POST /categories`, `PATCH/DELETE /categories/:id` | `categories.*` (`CATEGORY_IN_USE` → deactivate instead) |
| `POST /categories/:id/subcategories`, `PATCH/DELETE /subcategories/:id` | `categories.*` |
| `GET /tags?language&q`, `POST /tags`, `PATCH/DELETE /tags/:id` | `tags.*` (tags are per language) |
| `GET /reporters` | any-of `reporters.read`, `articles.create` |
| `POST /reporters`, `PATCH /reporters/:id` | `reporters.create` / `reporters.update` |
| `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` | `notifications.read` |
| `GET /audit?action&actorId&entityType&entityId&from&to&page` | `audit.read` (read-only; no write endpoints exist) |
| `GET /settings/publications` | `settings.read` |
| `PATCH /settings/publications/:id/profile` | `settings.update_publication` (changing registration fields resets verification) |
| `POST /settings/publications/:id/verify-registration` | `settings.update_publication` · `{evidence}` |
| `GET /settings/editorial` · `PUT /settings/editorial` | `settings.read` · `settings.update_system` · `{allowSelfApproval}` |

`GET /admin/overview` now also returns `editorial.publishedPerDay` (30 days, IST, by language).

---

# Phase 3 — Careers & recruitment

## Public (no login; proxied by the website at `/api/v1/public/*`)
| Method & path | Notes |
|---|---|
| `GET /public/careers/jobs?language` | Open vacancies whose deadline has not passed |
| `GET /public/careers/jobs/:slug` | Vacancy (open or closed; drafts → 404) with `acceptingApplications` and the current `noticeVersion` |
| `POST /public/careers/jobs/:slug/apply` | multipart: `fullName, email, phone?, city?, experienceYears?, currentRole?, portfolioUrl? (https), coverLetter?, consent="true", noticeVersion, website (honeypot, must be empty)` + `resume` file (PDF or .docx by content, ≤ 5 MB) → `201 {reference}`. Errors: `NOTICE_OUTDATED`, `RESUME_REQUIRED`, `RESUME_TYPE`, `413 RESUME_TOO_LARGE`, `409 DUPLICATE_APPLICATION` (same email + vacancy within 30 days), `410 JOB_CLOSED`, `429` (per-IP limit `CAREERS_APPLY_LIMIT_PER_HOUR`, default 5). Honeypot hits receive a normal-looking 201 and are not stored. |

## Admin
| Method & path | Permission |
|---|---|
| `GET /careers/jobs?status&q` · `GET /careers/jobs/:id` | `careers.read` |
| `POST /careers/jobs` | `careers.create` (creates DRAFT; slug from title, Unicode-aware) |
| `PATCH /careers/jobs/:id` | `careers.update` (URL frozen once advertised) |
| `POST /careers/jobs/:id/publish` · `POST /careers/jobs/:id/close` | `careers.publish` · `careers.close` |
| `GET /careers/applications?jobPostId&status&q` | `applications.read` |
| `GET /careers/applications/:id` | `applications.read` — **each view is audit-logged** |
| `PATCH /careers/applications/:id/status` `{status, note?}` | `applications.update_status` (writes history event) |
| `PATCH /careers/applications/:id/notes` `{internalNotes}` | `applications.update_status` |
| `GET /careers/applications/:id/resume` | `applications.download_resume` — audit-logged, `Cache-Control: no-store` |
| `DELETE /careers/applications/:id?reason=` | `applications.delete` — erases application, resume and history; consent record kept without email |
| `GET /careers/settings` · `PUT /careers/settings` `{retentionMonths 1–36}` | `careers.read` · `settings.update_system` |

---

# Phase 4 — Commercial & advertising

Money is exchanged as rupee strings with two decimals (`"9450.00"`); all arithmetic is done in integer paise.

| Method & path | Permission | Notes |
|---|---|---|
| `GET /publications` | any-of `editions.read`, `ad_bookings.read`, `articles.create`, `issues.read` | publications with their editions |
| `POST /editions` · `PATCH /editions/:id` | `editions.create` · `editions.update` | cannot deactivate an edition with upcoming bookings |
| `GET/POST /advertisers`, `GET/PATCH/DELETE /advertisers/:id` | `advertisers.*` | GSTIN validated incl. check digit; state code and PAN derived; duplicates refused; delete only without bookings/invoices |
| `GET /ad-rate-cards?all` · `POST` · `PATCH /:id` | `ad_bookings.read` · `ad_bookings.update` | exactly one of `ratePerColumnCm` / `flatRate`; prices are retired, never edited |
| `GET /ad-bookings?advertiserId&editionId&status&channel&from&to&uninvoiced` · `GET /:id` | `ad_bookings.read` | |
| `POST /ad-bookings` | `ad_bookings.create` | PRINT: `editionId`, `publishDates[]` (one booking per date, linked series), page/placement/columns/height; WEB: `webSlot`, `webStartAt`, `webEndAt`. Price from `rateCardId` or manual rate; `discountPercent` or `discountAmount`; GST from card/default. `409 SPACE_TAKEN` if the position/slot is sold (advisory-locked, race-free) unless `allowOverlap` |
| `PATCH /ad-bookings/:id` | `ad_bookings.update` | reprices; availability re-checked only when the position changes; `409 INVOICED` once on a live invoice |
| `POST /ad-bookings/:id/status` `{status, reason?}` | `ad_bookings.update` (`ad_bookings.cancel` to cancel) | ENQUIRY→RESERVED→CONFIRMED→PLACED→PUBLISHED; PLACED needs an approved creative; cancelling needs a reason and no live invoice |
| `POST /ad-bookings/:id/creatives` (multipart `file`) | `ad_bookings.update` | new version supersedes the previous; a placed ad returns to confirmed |
| `POST /ad-creatives/:id/review` `{decision: APPROVE\|REJECT, reason?}` | `ad_bookings.approve_creative` | |
| `GET /ad-creatives/:id/original` | `ad_bookings.read` | |
| `GET /ad-invoices?advertiserId&status&overdue` · `GET /:id` | `ad_invoices.read` | includes `balance`, `overdue`, `amountInWords` |
| `POST /ad-invoices` `{advertiserId, bookingIds[], paymentTermsDays?, notes?}` | `ad_invoices.create` | DRAFT; CGST+SGST if supplier state = place of supply, else IGST; needs billing identity and advertiser place of supply |
| `POST /ad-invoices/:id/issue` | `ad_invoices.create` | assigns `TT/INV/<FY>/<n>` gap-free, freezes supplier & buyer |
| `DELETE /ad-invoices/:id` | `ad_invoices.update` | drafts only |
| `POST /ad-invoices/:id/payments` `{amount, method, reference?, paidAt}` | `ad_invoices.record_payment` | receipt `TT/RCT/<FY>/<n>`; overpayment refused; row-locked |
| `POST /ad-invoices/:id/void` `{reason}` | `ad_invoices.void` | only without payments; frees the bookings |
| `GET /ad-payments/:id/receipt` | `ad_invoices.read` | |
| `GET /ad-reports/revenue?from&to&basis=booked\|invoiced\|received&groupBy=advertiser\|edition\|publication\|month&format=csv` | `ad_invoices.read` | CSV is formula-injection safe |
| `GET /ad-reports/outstanding` | `ad_invoices.read` | ageing buckets |
| `GET /billing/supplier` · `PUT /billing/supplier` | `ad_invoices.read`/`settings.read` · `settings.update_system` | legal name, GSTIN, PAN, address, SAC, default GST, terms, bank details, footer |

---

# Phase 5 — Public website, homepage CMS, videos, photo stories, pages, analytics

## Public (no login; read endpoints are fetched server-side by the website)
`:lang` is `en` or `hi` (anything else → 404). Lists return `{items, total, page, pageSize, pages}`; `page` is clamped to 1–500 and a non-numeric value means page 1. Only published content whose publish time has passed is ever returned. Images are signed URLs (`/api/v1/files/:id/:rendition?exp&sig`, 7-day validity) of library photos only.

| Method & path | Notes |
|---|---|
| `GET /public/home/:lang?edition=<slug>` | Assembled homepage: `breaking`, `trending`, `lead`, `supporting`, `latest`, `popular`, `specialCoverage`, `sections[]` (typed: `BIG_NEWS`, `LATEST`, `CATEGORY`, `STATE`, `TAG`, `VIDEOS`, `SHORT_VIDEOS`, `PHOTOS`, `REGIONAL`), `ads[]` (only CONFIRMED/PLACED bookings with an approved creative, inside their window), `editions`, `edition`. Cached in the API until the next staff change or for 30 s. Automatic picks never use sponsored stories. |
| `GET /public/editions/:lang` | Active city/regional editions of the daily |
| `GET /public/latest/:lang` · `category/:lang/:slug?sub` · `topic/:lang/:slug` · `edition/:lang/:slug` · `author/:lang/:slug` | Paged listings |
| `GET /public/search/:lang?q` | Headline, summary, body text and tags (case-insensitive, Unicode-normalised); queries under 2 characters return nothing |
| `GET /public/article/:lang/:slug` | Full article, including canonical `path`, `related` (max 4), `corrections`, `tags`, `counterpart` (other-language version), `sponsored` |
| `GET /public/team/:lang` | Active reporters |
| `GET /public/videos/:lang?kind=short` · `GET /public/video/:lang/:slug` | `embedUrl` is always `https://www.youtube-nocookie.com/embed/<id>` |
| `GET /public/photos/:lang` · `GET /public/photo/:lang/:slug` | Galleries with ordered, captioned photos |
| `GET /public/pages/:lang` · `GET /public/page/:lang/:key` | Published static pages only |
| `GET /public/sitemap/:lang` | Articles, categories, videos, galleries and pages, for the XML sitemaps and RSS |
| `POST /public/analytics/pv` | `{path:/^\/(en\|hi)/, language, articleId?, section?, edition?, referrer?}` → 204. No cookies; visitor = daily-salted HMAC of IP and user agent; bots and headless browsers ignored; 300/min per IP |
| `POST /public/grievances` | `{name, email, phone?, subject (5–200), details (20–5000), relatedUrl? (http/https), consent: true, website (honeypot)}` → `201 {ticket: "TT/GRV/<FY>/<n>", dueBy}`. Gap-free ticket, response due in 15 days, consent recorded, holders of `grievances.read` notified. 5/hour per IP. Honeypot hits get an identical-looking reply and nothing is stored. |

## Admin
| Method & path | Permission | Notes |
|---|---|---|
| `GET /homepage/:lang` | `homepage.manage` | `{slots (with live flag and article), sections, topics}` |
| `POST /homepage/slots` · `PATCH /homepage/slots/:id` · `DELETE` | `homepage.manage` | `{language, zone: LEAD\|SUPPORTING\|BREAKING\|SPECIAL_COVERAGE, articleId, position?, editionId?, startsAt?, endsAt?}`. Errors: `INVALID_ARTICLE` (other language), `NOT_PUBLISHED` (only published/scheduled stories), `INVALID_EDITION`, `INVALID_WINDOW` |
| `PUT /homepage/sections` | `homepage.manage` | `{language, sections: [{type, categoryId?, tagId?, title?, layout?: lead-list\|grid\|strip\|text, isVisible}]}`, saved in the given order. `CATEGORY_REQUIRED`, `TAG_REQUIRED`, `INVALID_TAG` |
| `POST /homepage/topics` · `PATCH /:id` · `DELETE /:id` | `homepage.manage` | Trending topic → tag page or search query; optional schedule window |
| `GET /videos?language&kind&status` · `POST /videos` · `PATCH /videos/:id` | `videos.read` · `videos.create` · `videos.update` | `youtube` accepts watch, youtu.be, shorts, embed, m. links or a bare 11-character id; anything else → `INVALID_VIDEO_LINK`. `thumbnailMediaId` must be a library photo (`INVALID_MEDIA`) |
| `POST /videos/:id/publish` · `/unpublish` · `DELETE /videos/:id` | `videos.update` · `videos.delete` | |
| `GET /galleries` · `GET /galleries/:id` · `POST` · `PATCH /:id` · `PUT /:id/items` `{items:[{mediaId, caption?, credit?}]}` | `galleries.*` | Library photos only (`INVALID_MEDIA`) |
| `POST /galleries/:id/publish` · `/unpublish` · `DELETE` | `galleries.update` · `galleries.delete` | Publishing needs ≥ 2 photos (`TOO_FEW_PHOTOS`), all with alt text in the gallery's language (`ALT_TEXT`) |
| `GET /pages` · `PUT /pages/:lang/:key` `{title, body, status: DRAFT\|PUBLISHED}` | `pages.read` · `pages.update` | `key` ∈ about, contact, advertise, privacy, terms, disclaimer, corrections, grievance, ethics (else 404). Body uses the article-body schema (`INVALID_BODY`) |
| `GET /analytics/overview?from&to&language=all\|en\|hi&format=csv` | `analytics.read` | Totals, daily series, top articles, sections, sources, devices, editions, languages. Range ≤ 2 years (`INVALID_RANGE`). CSV is UTF-8 with BOM |

**Links in rich text** (articles and pages): `https://`, `http://`, `mailto:`, `tel:` or a path on this site (`/en/contact`). Protocol-relative (`//host`), `javascript:`, `data:` and other schemes are refused. Only `href` is kept.

**Rate limits:** requests that carry a valid access token are counted per user (default 600/min, `STAFF_RATE_LIMIT_PER_MIN`); other requests per IP (120/min). Route-specific limits (login, MFA, applications, grievances, analytics beacon) still apply.

**Cache:** every successful staff write (any authenticated non-GET request) invalidates the public-content cache, so publishing, withdrawing or editing shows on the next public request.

---

# Phase 6 — Issues and the page designer

| Method & path | Permission | Notes |
|---|---|---|
| `GET /templates?language&category` | any-of `templates.read`, `issues.create` | Active families: summary, current EN/HI version ids, and a compact `preview` (page size, palette, per-page grid and block geometry) in `language` (default EN). About 170 KB for all 100 families |
| `GET /templates/:id` | any-of `templates.read`, `issues.create` | Full current EN and HI specs (typography, palette, identity) and `usedBy` (issue count) |
| `GET /newspapers?editionId&status&language` | `issues.read` | Latest 200 issues |
| `POST /newspapers` | `issues.create` | `{publicationId, editionId, issueDate: YYYY-MM-DD, templateId, issueNumber?, volumeNumber?, title?}`. Builds every page from the template's current version in the publication's language (blocks in mm, styles copied, threads linked, protected zones flagged). Issue number defaults to the next in the edition. Errors: `INVALID_EDITION`, `INVALID_TEMPLATE`, `LANGUAGE_MISMATCH`, `409 DUPLICATE_ISSUE_NUMBER` |
| `GET /newspapers/:id` | `issues.read` | Issue, edition, pinned template version, pages (revision, block count), `editable` |
| `GET /newspapers/:id/pages/:n` | `issues.read` | `{issue, page (incl. grid and revision), palette, typography, profile, blocks[]}`. Each block has its geometry, style, content, thread link, placed `article` (with `changedSincePlacement`) and `media` (signed screen URL, pixel size for the PPI check) |
| `PATCH /newspapers/:id/pages/:n` | `designer.use` + `issues.update` | `{expectedRevision, ops[]}`, applied atomically. Ops: `update {id, patch: {name, xMm, yMm, widthMm, heightMm, zIndex, isLocked, isHidden, style (partial text style), content {text, paragraphs, props, crop}, mediaId}}` · `create {type (text/photo/rule/box types only), name, xMm, yMm, widthMm, heightMm, styleKey?, content?}` · `delete {id}` (thread re-joined) · `link {id, nextId}` (text frames only, no loops). Errors: `409 REVISION_CONFLICT {currentRevision}`, `409 ISSUE_LOCKED`, `403 PROTECTED_ZONE`, `409 BLOCK_LOCKED`, `OUT_OF_BOUNDS` (beyond page + bleed), `INVALID_MEDIA`, `THREAD_CYCLE`, `ALREADY_THREADED`, `INVALID_OPERATION` |
| `GET /newspapers/:id/stories?q` | `issues.read` + `articles.read` | Approved, scheduled or published stories in the issue's language, with `onPages` |
| `POST /newspapers/:id/pages/:n/place` | `designer.use` + `issues.update` | `{group, articleId, expectedRevision}` fills a story slot (headline, deck, kicker, byline, caption, photo, and body paragraphs into the head of the slot's text thread) as a snapshot. Returns the page plus `warnings` (no photo; already on page N). Errors: `NOT_APPROVED`, `LANGUAGE_MISMATCH`, `GROUP_NOT_FOUND` |
| `POST /newspapers/:id/pages/:n/unplace` | `designer.use` + `issues.update` | `{group, expectedRevision}` |

Protected-zone edits by users holding `designer.edit_protected_zones` are audit-logged as `designer.protected_zone.edit`. Issue creation and story placement are audit-logged too.

---

# Phase 8 — Issue builder

| Method & path | Permission | Notes |
|---|---|---|
| `GET /newspapers/:id/workflow` | `issues.read` | `{status, currentVersion, deadlineAt, assignedEditor, assignedDesigner, actions (allowed for you), versions[], checks[]}` |
| `GET /newspapers/:id/checks` | `issues.read` | Server checks: errors `IMPRINT_INCOMPLETE`, `MASTHEAD_MISSING`, `IMPRINT_BLOCK_MISSING`, `PROTECTED_HIDDEN`, `STORY_WITHDRAWN` (story unpublished after placement, or no longer approved); `REGISTRATION_UNVERIFIED` and `AD_NOT_PLACED` (errors at final approval, warnings before); warnings `STORY_CHANGED`, `EMPTY_SLOTS`. Text overflow is measured by the layout engine (designer and Phase 9 preflight). |
| `POST /newspapers/:id/transitions` `{action, comment?}` | per action (below) | `submit` (issues.submit; gate: no errors) → EDITORIAL_REVIEW → `approve_editorial` → DESIGN_REVIEW → `approve_design` → COMPLIANCE_REVIEW → `approve` (gate: compliance-stage checks) → APPROVED → `mark_ready` (issues.export_print; **requires a passed preflight for the current version**: `PREFLIGHT_REQUIRED`) → READY_FOR_PRINT → `publish` → PUBLISHED → `archive`. `return` (comment required) sends a review back to IN_DESIGN; `reopen` (comment required) turns APPROVED/READY_FOR_PRINT into version N+1 in IN_DESIGN. Every review/approval/print/publish step stores an immutable snapshot. Errors: `INVALID_TRANSITION`, `FORBIDDEN`, `COMMENT_REQUIRED`, `ISSUE_CHECKS_FAILED` (with `details`), `STATUS_CONFLICT`. Assignees and approvers are notified. |
| `PATCH /newspapers/:id` | `issues.update` | `{assignedEditorId?, assignedDesignerId?, deadlineAt?, title?, volumeNumber?}`; the designer must be able to use the designer (`INVALID_ASSIGNEE`) |
| `GET /newspapers/:id/versions/:v` | `issues.read` | Immutable snapshot (pages and blocks as they were) |
| `POST /newspapers/:id/pages` `{count}` · `DELETE /newspapers/:id/pages?count=` | `designer.use` + `issues.update` | Adds inside pages before the back page from the template's inside designs, or removes the last added ones. Multiples of 4, 4–64 pages; never front, back or original pages, never pages with placed ads (`PAGE_COUNT`, `PAGE_ROLE`, `ADS_ON_PAGE`) |
| `POST /newspapers/:id/autofill` | `designer.use` + `issues.update` | Fills **empty** story slots only. Order: front-page lead (featured, then breaking), then section pages by role (national/state, city/region preferring the issue's edition, back = sport/business/tech), then the remaining front slots. Never places a story twice or sponsored content; prefers stories with photos where a slot has one. Returns `{placed[]}` |
| `GET /newspapers/:id/print-ads` | `issues.read` | Confirmed/placed PRINT bookings for the issue's edition and date, plus the issue's ad zones |
| `POST /newspapers/:id/print-ads/place` `{blockId, bookingId}` · `/unplace` `{blockId}` | `designer.use` + `issues.update` | Approved creative only (`CREATIVE_NOT_APPROVED`); once per booking (`ALREADY_PLACED`); zone free (`ZONE_OCCUPIED`). Booking moves to PLACED (back to CONFIRMED when removed). Size/page mismatches are returned as `warnings` |
| `GET /schedules` · `POST /schedules` · `PATCH /schedules/:id` | `schedules.read` · `schedules.manage` | `{publicationId, editionId, templateId, daysOfWeek (ISO 1–7), deadlineTime "HH:mm" IST (evening before), effectiveFrom, effectiveTo?, isActive?}` |
| `POST /schedules/generate` `{days}` | `schedules.manage` + `issues.create` | Creates DRAFT issues for scheduled days (idempotent). The worker runs this daily at 06:00 IST for 7 days ahead |

## Template & design library (2026-11-28)
| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/template-library?status&category&language&q&editionId&origin` | templates.read or issues.create | All statuses; metadata, preview geometry |
| GET | `/template-library-pending` | templates.approve | Designs and changes awaiting approval |
| GET | `/template-library/:id` | templates.read or issues.create | Versions (with review status), reference artwork (signed URLs), editions |
| GET | `/template-library/:id/family` | templates.read | Full family spec (current versions) |
| POST | `/template-library/:id/duplicate` | templates.create | `{name?}` → draft custom copy |
| PATCH | `/template-library/:id` | templates.update | Name, description, category, tags (custom only) |
| PUT | `/template-library/:id/spec` | templates.update | `{family, note}`; draft: new current version; approved: PENDING version |
| POST | `/template-library/:id/submit` | templates.update | Draft/rejected → awaiting approval |
| POST | `/template-library/:id/review` | **templates.approve** | `{decision: APPROVE|REJECT, note}` (note required to reject) |
| POST | `/template-library/:id/status` | templates.archive / templates.approve | `{status: ARCHIVED|ACTIVE}` |
| PUT | `/template-library/:id/editions` | templates.update | `{editionIds}` (empty = all editions) |
| GET/POST | `/design-uploads` | templates.read / templates.create | multipart `file`, `name`, `category`, `language`, `target?`, `widthMm?`, `heightMm?`, `notes?` |
| GET | `/design-uploads/:id` · `/design-uploads/:id/original` | templates.read | Detail with page previews and analysis; original file download |
| POST | `/design-uploads/:id/pages` · `/design-uploads/:id/pages/:n` | templates.update | Add pages / replace page n |
| POST | `/design-uploads/:id/versions` | templates.create | New version (keeps the reconstruction if the page count matches) |
| PUT | `/design-uploads/:id/reconstruction` | templates.update | `{pages: [{pageNumber, language, role, gutterMm, regions}], target?}` |
| POST | `/design-uploads/:id/build` · `/submit` · `/archive` | templates.update / templates.archive | Build the editable template; submit to the Super Admin |
| POST | `/newspapers/:id/pages/:n/design` | designer.use + issues.update | `{templateId, language?, pageIndex}` |
| POST | `/newspapers/:id/design` | designer.use + issues.update | `{templateId, language?}` apply to all pages |
| POST | `/newspapers/:id/pages-copy` · `/pages-move` | designer.use + issues.update | `{from, to}` |
| POST | `/newspapers/:id/save-as-design` | templates.create | `{name, category?, description?}` |
| GET | `/newspapers/:id/stories?language=` | issues.read + articles.read | Stories for a page's language |

## E-paper (public, published archives only)
`GET /public/epaper/:lang?edition&date&page`, `GET /public/epaper-issue/:id`, `GET /public/epaper-page/:id/:n/full|thumb`, `GET /public/epaper-pdf/:id` (if allowed), `GET /public/epaper-text/:id` (accessible text). Staff: `GET /epaper-archives` (epaper.read), `POST /epaper-archives/:id/visibility` (epaper.publish; `{visible, reason}`), `POST /epaper-policy` (settings.update_system; `{allowPdfDownload}`).
