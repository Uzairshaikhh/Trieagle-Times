# Database

PostgreSQL with Prisma 6. Schema: `packages/database/prisma/schema.prisma` (71 tables, 38 enums after Phase 5). Migrations: `20261126000000_init` (Phase 1), `20261126100000_phase2_cms` (Phase 2: `users.must_change_password`, `articles.scheduled_by_id`, `media.renditions`, index on `media.uploaded_by_id`; additive only), `20261126200000_phase3_careers` (Phase 3: `media.scope` enum (LIBRARY/RESUME/BRAND/AD_CREATIVE/PRINT), job post `positions`/`salary_range`/`closed_at`, applicant `experience_years`/`current_role`/`portfolio_url`, new `job_application_events`, retention index; additive only), `20261126300000_phase4_commercial` (Phase 4: `document_sequences`, booking `rate_card_id`/`discount_percent`/`cancel_reason`, invoice snapshots and issue/void timestamps, per-line CGST/SGST/IGST; additive only), `20261126400000_phase5_public_site` (Phase 5: video kind/provider/external id/thumbnail/duration/featured; `ad_bookings.click_url`; `photo_galleries` + `photo_gallery_items`; `homepage_slots`, `homepage_sections`, `trending_topics`; `static_pages`; `visitor_days`; additive only), `20261127000000_phase6_designer` (Phase 6: `newspaper_pages.revision` for optimistic locking; additive only).

## Conventions
* UUID primary keys; `timestamptz(3)` timestamps; money as `numeric(14,2)`; snake_case tables and columns.
* Users are never hard-deleted (`status = DEACTIVATED`). Pure "actor" columns such as `reviewed_by_id` are plain UUIDs so history survives. Ownership and assignment use real foreign keys.
* JSON only for structured, schema-validated configuration: template specs, page grids, block style/content, version snapshots, rule validator config, report results.
* `audit_logs` is append-only by convention: the application never updates or deletes rows. Phase 12 adds a DB role without UPDATE/DELETE on it.

## Key decisions
| Decision | Why |
|---|---|
| One **article = one language**, linked by `story_groups` | Each language version has its own workflow, approval, slug and SEO; nothing is auto-translated or auto-published. (The brief's `article_translations` idea is realised as this link table.) |
| **Publication = language × frequency** | Hindi and English issues can never be mixed by accident: an issue inherits one language from its publication. |
| Corrections as `article_corrections` rows | A corrected article stays `PUBLISHED`, and corrections are an ordered, public record. |
| Issues are versioned with immutable `newspaper_versions` | Approved or published issues are never overwritten in place. |
| `template_versions` are immutable, with a `fingerprint` | Duplicate detection plus reproducible issues: an issue pins the exact template version. |
| `website_analytics_daily` is aggregated with a non-null `language_scope` | No personal data, and the unique key cannot admit duplicate NULL rows. |
| `user_sessions.family_id` | Refresh-token rotation with reuse detection; access tokens are bound to the family. |
| `users.mfa_last_used_step` | TOTP replay protection. |
| `document_sequences` | Gap-free invoice/booking/receipt numbers per financial year, incremented inside the issuing transaction (a rollback rolls the number back). |
| Issued invoices are immutable | Supplier and buyer details are frozen as JSON snapshots at issue; corrections are made by voiding (unpaid) and re-invoicing. |
| `media.scope` | Resumes and other restricted files share the media table but never appear in the library (list/get filter on `LIBRARY`). |
| Homepage curation as rows (`homepage_slots` with zone, position, optional edition and schedule window; `homepage_sections` ordered per language) | Editors schedule and reorder without deployments. Expired slots stay for the record, and the API decides what is live at request time. |
| `visitor_days(date, hash)` | Unique-visitor counting without cookies: the hash is an HMAC of IP and user agent under a salt that changes daily, and rows older than 2 days are purged nightly. |
| Template versions are synced from code (`syncTemplateLibrary`) | The library lives in version control and is validated in CI. The seed writes a new immutable `template_versions` row only when a variant's spec changes (JSON compared key-order-independently), and issues keep pointing at the version they were built from. |
| Issue pages copy resolved block styles; placed stories are snapshots | Template or story edits never silently change a page that has been laid out. The designer flags stories edited since placement. |
| `newspaper_pages.revision` | Every designer save names the revision it edited (compare-and-swap), so two designers can never overwrite each other's work. |
| Applicant data minimisation | `job_applications.retain_until` drives a daily purge; the applicant's original file name is not stored; IPs on consent records are HMAC-hashed. |

## Verification done in Phase 1
The migration was applied with `prisma migrate deploy` to PostgreSQL (PGlite, PG-compatible). `prisma migrate diff` from the live DB to the schema reported **no difference**. The seed ran three times with identical results (idempotent).

## Planned
* Search indexes: Phase 5 search uses case-insensitive substring matching (correct for Devanagari, where stemming dictionaries are unreliable). At archive scale, add `pg_trgm` GIN indexes on `articles(headline, summary, body_text)` as a raw-SQL migration (Phase 12).
* Row-level permission scoping (e.g. reporters' own articles) is enforced in services (Phase 2).

## 2026-11-28 — design library (`20261128100000_design_library`, additive)
- `design_uploads` (original media, page count and size, target trim, analysis, reconstruction regions, status DRAFT/SUBMITTED/APPROVED/REJECTED/ARCHIVED, version + parent, template link, review fields) and `design_upload_pages` (preview/thumb media, per-page analysis).
- `template_edition_assignments` (template ↔ edition).
- `newspaper_templates`: statuses PENDING_APPROVAL and REJECTED, categories OFFICIAL_REFERENCE and CUSTOM, `submitted_at`, `reviewed_by_id`, `reviewed_at`, `review_note`.
- `template_versions.review_status` (PENDING/APPROVED/REJECTED) — a pending version never becomes current without approval.
- `template_design_references.page_index`, `.language` — original artwork per design page (reference layer).
- `newspaper_pages.language` — page language when it differs from the issue (bilingual issues).
- `publication_profiles.cover_price` — shown in the official masthead strip.
