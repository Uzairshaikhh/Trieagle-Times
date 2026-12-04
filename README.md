# Trieagle Times — Newspaper Publishing Platform

**NEWS | INVESTIGATION | ANALYSIS**

A commercial newspaper publishing platform for Trieagle Times. It covers the public website, newsroom CMS, a four-page newspaper designer with 100 original template families (English and Hindi), print-production PDFs, a free e-paper, advertising revenue management and a compliance framework.

| App | URL (dev) | Purpose |
|---|---|---|
| `apps/web` | http://localhost:3000 (`/en`, `/hi`) | Public website & e-paper |
| `apps/admin` | http://localhost:3001 | Newsroom console |
| `apps/api` | http://localhost:4000/api/v1 · docs at `/api/docs` | REST API |
| `apps/worker` | — | Background jobs |

## Quick start
```bash
cp .env.example .env            # then generate real secrets (see ENVIRONMENT.md)
npm install
npm run infra:up                # Postgres, Redis, MinIO via Docker
npm run db:deploy && npm run db:seed
npm run dev
```
Sign in at http://localhost:3001 with `SEED_SUPERADMIN_EMAIL` / `SEED_SUPERADMIN_PASSWORD`. Two-factor enrolment is required on first sign-in.

## Documentation
[INSTALLATION](INSTALLATION.md) · **[DEPLOYMENT](DEPLOYMENT.md)** · [ENVIRONMENT](ENVIRONMENT.md) · [DATABASE](DATABASE.md) · [API](API_DOCUMENTATION.md) · [TEMPLATES](TEMPLATE_GUIDE.md) · [DESIGNER](NEWSPAPER_DESIGNER_GUIDE.md) · [PRINT](PRINT_PRODUCTION_GUIDE.md) · [COMPLIANCE](COMPLIANCE_GUIDE.md) · [ARCHITECTURE](documentation/architecture/ARCHITECTURE.md) · [BRAND](brand/BRAND.md) · **[PROJECT STATUS](PROJECT_STATUS.md)**
