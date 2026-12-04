# Deploying TRIEAGLE TIMES

This guide puts the website, newsroom, API, background worker, database, cache and file storage on **one Linux server** with Docker Compose. HTTPS certificates are automatic and free (Let's Encrypt, via Caddy). No paid software or AI service is involved. You pay only for the server and the domain.

Files: [infrastructure/production/](infrastructure/production/)

## 1. What you need

| Item | Minimum | Notes |
|---|---|---|
| Linux server (VPS) | 4 GB RAM, 2 vCPU, 60 GB SSD, Ubuntu 24.04 | 8 GB is better when PDFs are generated often. Any provider works (DigitalOcean, Hetzner, AWS Lightsail, a Hostinger or Contabo VPS, and so on). |
| Domain | e.g. `trieagletimes.in` | You need two DNS names: the site (`trieagletimes.in`) and the newsroom (`admin.trieagletimes.in`). |
| Docker | Docker Engine 24+ with the compose plugin | `curl -fsSL https://get.docker.com \| sh` |

**Hostinger KVM 2 (2 vCPU, 8 GB, 100 GB) works.** Keep `MEDIA_WORKER_CPUS=1` so video conversion never slows the website. Run the optional AI models on an office PC ([OFFICE_AI.md](OFFICE_AI.md)), and keep the nightly office backup ([OFFICE_BACKUP.md](OFFICE_BACKUP.md)) so the 100 GB disk holds only the live files. On KVM 4, set `MEDIA_WORKER_CPUS=3`.

Shared web hosting (cPanel, PHP hosting) and "static only" hosts **cannot** run this platform. It needs Node.js processes, PostgreSQL, Redis and a headless browser for print PDFs.

## 2. DNS

At your domain registrar, create **A records** pointing at the server's public IP address:

```
trieagletimes.in         A   <server IP>
www.trieagletimes.in     A   <server IP>
admin.trieagletimes.in   A   <server IP>
```

Wait until `ping admin.trieagletimes.in` shows the server's IP. Caddy requests certificates on first start and needs DNS to be correct by then.

## 3. Install

```sh
# on the server
sudo mkdir -p /opt/trieagle && sudo chown $USER /opt/trieagle
# copy the project folder here (git clone, scp or rsync), without node_modules
cd /opt/trieagle/infrastructure/production
cp .env.production.example .env
nano .env                    # set SITE_DOMAIN, ADMIN_DOMAIN, ACME_EMAIL, CORS_ORIGINS, COOKIE_DOMAIN, SEED_SUPERADMIN_EMAIL
./generate-secrets.sh        # fills every secret with fresh random values and prints the first Super Admin password
docker compose up -d --build # first build takes 10–20 minutes
docker compose ps            # every service "running"/"healthy"; "migrate" and "storage-init" exit 0
```

Firewall: open only ports 22, 80 and 443. The database, Redis and API are on a private Docker network and are never exposed. Photos, videos and PDFs are stored on the server's disk in `STORAGE_DIR` (default `/srv/trieagle-backups/files`), outside the containers, so rebuilding never loses them.

```sh
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443/tcp && sudo ufw allow 443/udp && sudo ufw enable
```

### No demo data on the live site
The live server starts **clean**. Its first-start setup creates only the essentials: roles and permissions, the first Super Admin, your publications and masthead details (registration marked unverified until you confirm it), news sections, compliance rules, the homepage layout and the design templates. There are no stories, photos, ads, jobs or sample newspapers.

- The sample-data tool is **removed from the server image**.
- The tool refuses to run in production mode, and on any database that is not on the same computer. **There is no override.**
- Sample and reference PDFs (`samples/`, `reference-designs/`) are left out of the image and the upload bundle.

## 4. First sign-in

1. Open `https://admin.<your domain>/super-admin/login` and sign in with `SEED_SUPERADMIN_EMAIL` and the password printed by `generate-secrets.sh`.
2. Set up two-factor sign-in (authenticator app), then change the password.
3. In **Settings → Publication profile**, enter the real imprint: owner, publisher, **printer, printing press**, place of printing and publication, editor, and cover price. Then record the registration number and verify it against the certificate. Submitting an issue stays blocked until these are complete.
4. Create the Normal Admin accounts under **Super Admin → Admins**.
5. Move `.env` to a safe offline place as a copy. Without `FIELD_ENCRYPTION_KEY`, enrolled 2FA devices cannot be read.

The production site starts **empty**. No sample stories are loaded, and sample data **cannot** be loaded on the live server (see "No demo data on the live site" above). The sample content exists only for the local demo on a development computer.

## 5. Updates

```sh
cd /opt/trieagle && <copy the new version in>
cd infrastructure/production && docker compose up -d --build
```

Database migrations run automatically (the `migrate` service) before the API starts. Take a backup first.

## 6. Backups

`backup.sh` writes a PostgreSQL dump every night and keeps 14 days on the server. If you have no office copy, set `BACKUP_FILES_ARCHIVE=1` in `.env` and it also writes a full archive of every stored file.

```sh
crontab -e
0 2 * * * /opt/trieagle/infrastructure/production/backup.sh >> /var/log/trieagle-backup.log 2>&1
```

A backup kept only on the server is not a backup. **Set up the nightly office copy to your NAS as described in [OFFICE_BACKUP.md](OFFICE_BACKUP.md).** It copies only new and changed files, keeps 30 days of changed or deleted files and 90 days of database dumps, and uses a read-only login.

To restore the database:

```sh
docker compose exec -T postgres pg_restore -U trieagle -d trieagle_times --clean --if-exists < backups/db-YYYYMMDD-HHMM.dump
```

## 7. Operations

| Task | Command |
|---|---|
| Logs | `docker compose logs -f api` (or `web`, `admin`, `worker`, `caddy`) |
| Health | `docker compose exec api node -e "fetch('http://localhost:4000/api/v1/health').then(r=>r.text()).then(console.log)"` |
| Restart one service | `docker compose restart web` |
| Stop everything | `docker compose down` (data volumes are kept) |

## 8. How it fits together

```
Internet ──443──▶ Caddy ─┬─▶ web:3000   (public website, e-paper)   ─┐
                         └─▶ admin:3001 (newsroom, /api/v1 proxy)   ─┼─▶ api:4000 ─┬─ postgres
                                                                     │             ├─ redis ◀── worker
                                                                     │             └─ files on the server disk (/srv/trieagle-backups/files)
                                          api ── Chromium ──▶ admin:3001/print (PDF rendering)
```

- Files reach browsers only through short-lived signed URLs from the API, so the storage buckets are never public.
- The website proxies only public API routes. The newsroom API is reachable only through the admin domain.
- `TRUST_PROXY_HOPS=2` gives the API the real visitor IP for rate limits.
- The API refuses to start in production with insecure cookies, local-disk storage, placeholder keys or identical JWT secrets.

## 9. Before going live: checklist

- [ ] **No demo content:** the homepage, E-Paper, Careers and newsroom lists contain nothing labelled "Sample"; the only data is what your team entered.
- [ ] DNS correct; `https://` works on the site and the admin domain (padlock shown).
- [ ] Super Admin 2FA enrolled; the seed password changed.
- [ ] Publication profile and imprint complete; registration verified against the certificate.
- [ ] **Email ready:** mailboxes or aliases for contact@, editor@, ads@, grievance@ and privacy@ your domain (for example Zoho Mail or Hostinger Email; the VPS does not provide email). Send and receive a test message on each.
- [ ] **Website pages** (newsroom → Website → Pages & policies):
  1. **Contact details** tab: fill in the real legal name, registration details, address, emails, Editor, Grievance Officer (appointed by you and resident in India), hosting and email providers, how long complaints and enquiries are kept, and the courts' city.
  2. Each page (About Us, Contact Us, Advertise with Us, Editorial Standards, Corrections and Complaints, Grievance Redressal, Privacy Policy, Terms and Conditions, Disclaimer, in English and Hindi): read the starting draft, replace any `[[TO PROVIDE: …]]` note, and adjust the text.
  3. Legal pages: have them reviewed by your legal adviser; when publishing, confirm the review and record who reviewed it and when.
  4. Publish. Published pages appear in the website footer automatically; unpublished pages stay hidden.
  5. Send yourself a test complaint from the Contact page, and a test advertising enquiry, and check both appear in the newsroom (Grievances, Ad enquiries).
- [ ] Backups scheduled and one restore tested.
- [ ] `.env` copied somewhere safe.

## Not covered by this kit

- **Email delivery** (password-reset mail, notifications) needs an SMTP service of your choice. It is not configured.
- **CDN** in front of the site is optional. Caddy serves it directly.
- **CMYK / PDF-X print output** waits for your printer's ICC profile. See [PRINT_PRODUCTION_GUIDE.md](PRINT_PRODUCTION_GUIDE.md).
