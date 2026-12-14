# syntax=docker/dockerfile:1.7
# One image for all four services (api, worker, web, admin); docker-compose picks the command.
# Build context: the repository root.  docker compose -f infrastructure/production/docker-compose.yml build
FROM node:22-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app

FROM base AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY . .
RUN npm ci --no-audit --no-fund
# Values baked into the Next.js builds (canonical URLs, server-side rewrite target).
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_ADMIN_URL
ARG API_INTERNAL_URL=http://api:4000
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_ADMIN_URL=$NEXT_PUBLIC_ADMIN_URL API_INTERNAL_URL=$API_INTERNAL_URL
RUN test -n "$NEXT_PUBLIC_SITE_URL" || (echo "NEXT_PUBLIC_SITE_URL build arg is required" && exit 1)
RUN npm run db:generate && npm run build

FROM base AS runtime
ENV NODE_ENV=production
# ffmpeg: open-source video processing (Debian package, LGPL/GPL) used by the media worker.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini fonts-noto-core fonts-noto-color-emoji ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=build /app /app
# The live server never carries the sample-data tool (publisher's rule: no demo data on the live site).
RUN rm -f /app/apps/api/dist/scripts/demo-seed.js /app/apps/api/dist/scripts/demo-seed.js.map /app/apps/api/dist/scripts/demo-seed.d.ts /app/apps/api/src/scripts/demo-seed.ts
# Chromium for print/e-paper PDFs, matching the installed playwright-core version (free, open source).
RUN npx --no-install playwright-core install --with-deps chromium \
 && ln -s "$(node -e "console.log(require('playwright-core').chromium.executablePath())")" /usr/local/bin/tt-chromium \
 && rm -rf /var/lib/apt/lists/*
# Chromium needs a writable home folder (its crash-report database), or print PDFs fail to start.
ENV HOME=/tmp
ENV PDF_CHROMIUM_PATH=/usr/local/bin/tt-chromium FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe UPLOAD_TMP_DIR=/app/uploads MEDIA_TMP_DIR=/app/media-tmp
RUN useradd --system --uid 10001 --home /app tt && mkdir -p /app/storage /app/uploads /app/media-tmp && chown -R tt /app/storage /app/uploads /app/media-tmp /ms-playwright
# Next.js writes its page/data cache at run time: give the app user that folder (only that folder).
RUN mkdir -p /app/apps/web/.next/cache /app/apps/admin/.next/cache && chown -R tt /app/apps/web/.next/cache /app/apps/admin/.next/cache
USER tt
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "apps/api/dist/main.js"]
