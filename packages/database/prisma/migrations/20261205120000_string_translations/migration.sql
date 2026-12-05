-- Whole-page website translation: every visible text of the English site (menus, labels,
-- headlines, story paragraphs…) translated once per language by the self-hosted engine and reused.
CREATE TABLE "string_translations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "lang" TEXT NOT NULL,
  "hash" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "text" TEXT,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "string_translations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "string_translations_lang_hash_key" ON "string_translations"("lang", "hash");
CREATE INDEX "string_translations_status_created_idx" ON "string_translations"("status", "created_at");
