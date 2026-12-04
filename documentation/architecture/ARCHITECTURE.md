# Trieagle Times — System Architecture

## 1. System overview

```
                    Readers (free access)                     Staff (RBAC + 2FA)
                           │                                          │
                ┌──────────▼──────────┐                    ┌──────────▼──────────┐
                │  apps/web (Next.js) │                    │ apps/admin (Next.js)│
                │  /en  /hi  SSG/ISR  │                    │ dashboard · CMS ·   │
                │  website + e-paper  │                    │ designer · ads      │
                └──────────┬──────────┘                    └──────────┬──────────┘
                 server-side fetch                       same-origin proxy /api/v1/*
                           │                                          │
                           └──────────────┬───────────────────────────┘
                                ┌─────────▼─────────┐
                                │  apps/api (NestJS)│  REST /api/v1 · DTO validation
                                │  guards: throttle │  → JWT → permissions/2FA
                                │  audit · errors   │
                                └───┬──────────┬────┘
                         Prisma     │          │  BullMQ producers
                     ┌──────────────▼──┐   ┌───▼─────────┐     ┌─────────────────────┐
                     │  PostgreSQL     │   │   Redis     │◄────┤ apps/worker (BullMQ)│
                     │  62 tables      │   │  queues     │     │ PDF · images · sched│
                     └─────────────────┘   └─────────────┘     │ publishing · notify │
                                                               └──────────┬──────────┘
                     ┌─────────────────────────────────────────────────── ▼ ─────────┐
                     │ S3-compatible storage: trieagle-media (public assets),         │
                     │ trieagle-print (PDFs), trieagle-private (resumes, contracts)   │
                     └────────────────────────────────────────────────────────────────┘
```

## 2. Technology choices

| Layer | Choice | Reason |
|---|---|---|
| Monorepo | npm workspaces + Turborepo | npm ships with Node (no extra tooling); Turbo caches builds and orders package builds. |
| Public site | Next.js 15 App Router, React 19 | SSG/ISR for fast, SEO-friendly article pages; `[lang]` segment gives correct `<html lang>` and hreflang. |
| Admin | Next.js 15 (client-heavy) | Same component library as the site; the designer canvas (Phase 6) needs a rich client. |
| API | NestJS 11 | Controller/service separation, DTO validation, guards, DI and testability as specified. |
| Database | PostgreSQL + Prisma 6 | Relational integrity, transactions, migrations, typed client. |
| Jobs | BullMQ on Redis | Retries, schedules and concurrency control for PDF generation and scheduled publishing. |
| Styling | Tailwind CSS v4 with shared `@theme` tokens | One token file across site, admin and designer chrome. |
| Fonts | Self-hosted Fontsource (OFL-1.1) | No third-party font calls (privacy, reliability), and the same files embed into print PDFs. |
| Templates | Zod schema in `@trieagle/template-schema` | One validated contract shared by DB writes, the designer (browser) and the PDF engine (Node). |

**Pinned majors.** Newer majors exist (Next 16, Nest 12, Prisma 7/8, TS 7). Phase 1 pins the proven, maintained majors listed above for a stable production base. Upgrades are planned as separate, tested changes.

## 3. Applications and packages

| Path | Responsibility |
|---|---|
| `apps/api` | REST API: auth, RBAC, publication profile, dashboard overview (Phase 1); all later modules. |
| `apps/web` | Public newspaper website and free e-paper reader. |
| `apps/admin` | Newsroom console: dashboard, CMS, designer, ads, compliance. |
| `apps/worker` | Background jobs (heartbeat now; PDF, images, scheduling and notifications in later phases). |
| `packages/database` | Prisma schema, migrations, client, idempotent seed. |
| `packages/shared` | Permission catalogue, system roles, languages, queue names, print defaults, compliance contracts. |
| `packages/validation` | Client-side form schemas (zod). The API validates independently with class-validator DTOs. |
| `packages/ui` | Design tokens, Logo, Masthead, ImprintLine, editorial primitives, controls. |
| `packages/template-schema` | Template family schema, geometry, validation, duplicate detection, library audit, reference family. |

`packages/layout-engine` (Phase 6) does newspaper text layout (threads, fitting, widow/orphan control, overflow) over a pluggable measurer; in the designer and the print renderer, the measurer is Chromium itself, so screen and paper share one text engine (see NEWSPAPER_DESIGNER_GUIDE.md). Planned: `pdf-engine` (Phase 9, headless Chromium + PDF/X post-processing).

## 4. Authentication architecture

* **Passwords:** Argon2id (19 MiB, t=2, p=1, OWASP minimum). Unknown emails take a dummy verify, so timing doesn't reveal which accounts exist.
* **Lockout:** 5 consecutive failures lock the account for 15 minutes. The login endpoint is also rate-limited to 10 requests/min per IP.
* **Access token:** HS256 JWT, 15 minutes, claims `{sub, sid, fam, mfa, typ}`. It is held in memory only by the admin and never written to localStorage.
* **Refresh token:** 256-bit opaque value in an `HttpOnly; SameSite=Strict; Path=/api/v1/auth` cookie. Only its SHA-256 is stored.
* **Rotation with reuse detection:** every refresh atomically retires the presented token (`updateMany … WHERE revoked_at IS NULL`) and issues a successor in the same *family*. Presenting a retired token revokes the whole family and writes an audit entry.
* **Immediate revocation:** the JWT guard requires a live session in the token's family. Logout, "sign out everywhere" and reuse detection therefore invalidate access tokens immediately, not after expiry.
* **Absolute session lifetime:** 30 days by default. Rotation never extends it.
* **CSRF:** cookie-authenticated endpoints (`refresh`, `logout`) require an `X-TT-CSRF: 1` header. The admin calls the API through its own origin via a Next.js rewrite, so the cookie stays first-party.
* **Two-factor (TOTP, RFC 6238):** secrets are encrypted at rest with AES-256-GCM. ±1 step tolerance, with replay protection via `mfa_last_used_step` (conditional update). Ten one-time recovery codes are stored as HMAC-SHA-256.
* **Privileged roles must enrol.** Until enrolled, their session reaches only `@AllowWithoutMfa()` endpoints (me, MFA setup and enable, sessions, logout).

## 5. Role & permission architecture

* `<module>.<action>` permissions are defined in one catalogue (`packages/shared/src/permissions.ts`): 103 permissions across 26 modules.
* There are nine **system roles** defined in code, re-synchronised by the seed, and read-only in the API. The Super Admin builds **custom roles** from any combination of catalogued permissions.
* A role holding any **sensitive** permission (e.g. `compliance.override`, `roles.manage`, `issues.export_print`) is forced to require 2FA.
* Guards run in a fixed order: `ThrottlerGuard → JwtAuthGuard → PermissionsGuard`. Routes declare `@RequirePermissions(...)` (all-of). An authenticated route with no declared policy is **denied by default**.
* Safeguards: the last active Super Admin cannot be removed, users cannot self-demote, and every role change is audit-logged with before/after values.

## 6. Entity relationships (summary)

```
users ─< user_roles >─ roles ─< role_permissions >─ permissions
users ─< user_sessions (family rotation)        users ─< mfa_recovery_codes        users ─< audit_logs

publications (1 language × 1 frequency) ─1 publication_profiles (masthead, imprint, registration)
publications ─< editions ─< publication_schedules
editions ─< newspapers (issue) ─< newspaper_pages ─< page_blocks ─(thread)→ page_blocks
newspapers ─< newspaper_versions (immutable snapshots) ─< newspaper_exports ─ preflight_reports
newspapers ─1 epaper_archives ─< epaper_pages

newspaper_templates (family) ─< template_versions (language, version, spec JSON) ─< page_templates
newspapers → template_versions (language must match)

articles (one language each) ─ story_groups (links EN↔HI versions; never auto-translates)
articles ─< article_versions, article_workflow_events, article_corrections
articles >─< tags (language-specific), editions, related_articles;  articles → categories/subcategories, reporters, media

advertisers ─< ad_bookings ─< ad_creatives;  ad_bookings ─< ad_placements ─1 page_blocks
advertisers ─< ad_invoices ─< ad_invoice_lines >─ ad_bookings;  ad_invoices ─< ad_payments

compliance_rules ─< compliance_rule_versions;  compliance_reports ─< compliance_overrides >─ compliance_rules
job_posts ─< job_applications → consent_records;  grievance_requests → consent_records
website_analytics_daily (aggregated, no personal data)
```

See [DATABASE.md](../../DATABASE.md) for conventions and design decisions.

## 7. Newspaper template architecture

A **family** (`newspaper_templates`) is one original design identity. It owns versioned **language variants** (`template_versions`, `en` and `hi`). Each variant carries a full `spec` validated by `@trieagle/template-schema`:

* **Page geometry:** trim, bleed and margins in millimetres. The defaults (280 × 430 mm, 3 mm bleed) are publisher-selected and configurable.
* **Modular grid per page:** columns, gutter, rows. Blocks are placed in grid units, so a frame resolves to millimetres with `resolveFrame`.
* **Typography map:** named paragraph styles with optional fit limits for headlines. Hindi variants must use Devanagari faces, body leading of at least 1.3×, and no tracking or uppercase.
* **Blocks:** 19 types. Story slots (`lead`, `secondary`, `brief`…) drive auto-placement, and text threads give column/page continuation.
* **Protected zones:** masthead, imprint, corrections, ad labels. Validation fails if any is unprotected or missing.

**Proof of difference.** `familySimilarity` rasterises every page into a class-aware occupancy map and compares it with intersection-over-union, also against the mirror image. Colour, fonts and text are ignored on purpose. Families at ≥ 0.82 are rejected as duplicates. `auditLibrary` checks every family's validity, the per-category quotas (summing to 100) and pairwise duplicates, and reports `complete: true` only when all of these hold. CI runs it, so the 100-family requirement cannot be "met" with placeholders.

**Branding stays central.** Templates reference the masthead component and the publication profile by role (`MASTHEAD`, `IMPRINT` with `source: publication-profile`). Replacing the logo or changing imprint particulars updates every template without editing any of them.

## 8. Compliance framework architecture

* **Rules are data:** each row carries a key, category, source URL, legal reference, effective date, review status, severity, obligation, subject, languages and frequencies, remediation and a version. Every edit writes a `compliance_rule_versions` snapshot.
* **Validation logic is code:** a rule names a `validatorKey` from a fixed, unit-tested registry and supplies `validatorConfig` parameters. Rules can be reworded, re-parameterised, enabled or disabled without a rebuild, and no executable code is ever stored in the database.
* **Categories keep obligations separate:** statutory, government rule/advisory, Press Council norm, advertising standard, data protection, publisher design spec, printer requirement and editorial recommendation.
* **Overrides** need `compliance.override` (Super Admin and Editor-in-Chief by default), a written justification and an audit entry.
* **Status:** all 20 seeded rules ship as `PENDING_LEGAL_REVIEW` with no reviewed date. Nothing is presented as verified law until counsel verifies it.
