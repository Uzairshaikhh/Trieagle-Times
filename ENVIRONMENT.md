# Environment variables

The API validates every variable at boot and refuses to start on bad values. In production it also refuses `COOKIE_SECURE=false` and placeholder secrets. Never commit `.env`. In production, inject values from a secret manager.

| Variable | Used by | Notes |
|---|---|---|
| `DATABASE_URL` | api, database | PostgreSQL connection string |
| `REDIS_URL` | worker | BullMQ connection (heartbeat + scheduled publishing every minute) |
| `API_PORT` | api | default 4000 |
| `CORS_ORIGINS` | api | comma-separated browser origins |
| `JWT_ACCESS_SECRET` | api | ≥ 32 chars, random. `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `JWT_ACCESS_TTL_SECONDS` | api | 60–3600, default 900 |
| `JWT_MFA_CHALLENGE_SECRET` | api | ≥ 32 chars; different from the access secret |
| `REFRESH_TOKEN_TTL_DAYS` | api | sliding refresh lifetime, default 14 |
| `SESSION_ABSOLUTE_TTL_DAYS` | api | hard cap per sign-in, default 30 |
| `FIELD_ENCRYPTION_KEY` | api | 32 bytes base64 (AES-256-GCM for TOTP secrets). `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. **Changing it invalidates enrolled 2FA.** |
| `COOKIE_SECURE` | api | `true` in production (HTTPS) |
| `COOKIE_DOMAIN` | api | cookie domain |
| `SEED_SUPERADMIN_EMAIL` / `_PASSWORD` / `_NAME` | seed | used only when no Super Admin exists; password ≥ 14 chars |
| `STORAGE_DRIVER` | api | `s3` (default) or `local` (development/testing only — the API refuses it in production) |
| `STORAGE_LOCAL_DIR` | api | directory for the `local` driver |
| `MEDIA_MAX_UPLOAD_MB` | api | upload size limit (default 40) |
| `CAREERS_APPLY_LIMIT_PER_HOUR` | api | public job applications accepted per IP per hour (default 5) |
| `STAFF_RATE_LIMIT_PER_MIN` | api | API requests per signed-in staff member per minute (default 600). Anonymous clients get 120/min per IP; public read endpoints used by the website are not limited by the API (limit them at the CDN). |
| `S3_*` | api | S3-compatible storage; three private buckets: media (renditions), print (PDFs), private (originals, resumes). Required when `STORAGE_DRIVER=s3` |
| `API_INTERNAL_URL` | web, admin | server-side API URL; the admin proxies `/api/v1/*` here |
| `NEXT_PUBLIC_SITE_URL` | web | canonical URLs and metadata |
| `NEXT_PUBLIC_ADMIN_URL` | — | reserved |
| `ADMIN_INTERNAL_URL` | api | internal URL of the admin app; the print renderer opens its `/print` route (Docker: `http://admin:3001`) |
| `TRUST_PROXY_HOPS` | api | reverse-proxy hops in front of the API (default 1). The Docker deployment uses **2** (Caddy → Next.js → API) so rate limits see the real visitor IP |
| `PDF_CHROMIUM_PATH` | api | Chromium binary for print/e-paper rendering. Unset: the installed Google Chrome is used (`PDF_CHROME_CHANNEL`, default `chrome`). The Docker image sets it |
| `PRINT_MIN_PPI` | api | minimum effective photo resolution at printed size (default 200) |

Production deployment and its `.env`: see [DEPLOYMENT.md](DEPLOYMENT.md).
