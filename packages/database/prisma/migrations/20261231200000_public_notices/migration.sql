-- Public notices (legal notices, name changes, lost documents, tenders): own page on the website,
-- outside the news sections, never machine-translated. Additive only.
CREATE TABLE "public_notices" (
  "id" UUID NOT NULL,
  "language" "Language" NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "placed_by" TEXT,
  "reference" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "published_at" TIMESTAMPTZ(3),
  "expires_at" TIMESTAMPTZ(3),
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "public_notices_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "public_notices_language_status_published_at_idx" ON "public_notices"("language", "status", "published_at");
