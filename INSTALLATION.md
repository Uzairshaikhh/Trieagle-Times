# Installation

## Prerequisites
* Node.js ≥ 20.18 (developed on 22/26) and npm ≥ 10
* Docker (for local Postgres 17 and Redis 7), or your own instances of each. Files are stored on disk (`STORAGE_LOCAL_DIR`).

## Steps
```bash
npm install
```
npm 11 blocks dependency install scripts by default. The scripts this project needs are already approved in `package.json → allowScripts` (esbuild, Prisma engines, msgpackr-extract). If you upgrade one of those packages, approve the new version with `npm approve-scripts <pkg>`.

```bash
cp .env.example .env                # fill in secrets — see ENVIRONMENT.md
npm run infra:up                    # postgres:5432, redis:6379
npm run db:deploy                   # apply migrations (use db:migrate while developing schema changes)
npm run db:seed                     # idempotent: permissions, roles, Super Admin, publications, categories, compliance rules, homepage sections, 100 template families
npm run db:seed:demo                # OPTIONAL: labelled sample stories, photos, ad, issue, vacancy (demos/training only)
npm run db:unseed:demo              # removes all sample data again
npm run dev                         # builds brand assets, then runs api, web, admin and worker in parallel
```

## Commands
| Command | Does |
|---|---|
| `npm run build` | Production build of every app and package |
| `npm run typecheck` | TypeScript across the monorepo |
| `npm test` | Unit tests (vitest) |
| `node tests/integration/auth.e2e.cjs` | Auth/RBAC end-to-end suite (running API, freshly seeded DB) |
| `node tests/integration/cms.e2e.cjs` | CMS end-to-end suite: users, workflow, media, taxonomy, settings, audit (running API, freshly seeded DB) |
| `node tests/e2e/admin-cms.e2e.cjs` | Browser test of the newsroom UI with Playwright and installed Chrome (`PW_CHANNEL=chromium` for Playwright's Chromium; API + admin running, freshly seeded DB) |
| `npm run db:studio` | Prisma Studio |
| `npm run brand:sync` | Copy official logo files into the apps' `public/brand` |

## First sign-in
1. Open http://localhost:3001/login and sign in as the seeded Super Admin.
2. You are taken to **Account security**. Scan the QR code, enter the 6-digit code, and store the 10 recovery codes safely.
3. The full console unlocks.
