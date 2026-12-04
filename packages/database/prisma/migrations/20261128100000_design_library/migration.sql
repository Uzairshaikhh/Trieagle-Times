-- Design library: uploaded reference designs, reconstruction, template approval, per-page
-- languages (bilingual issues) and template ↔ edition assignment. Additive only.
ALTER TYPE "TemplateCategory" ADD VALUE IF NOT EXISTS 'OFFICIAL_REFERENCE';
ALTER TYPE "TemplateCategory" ADD VALUE IF NOT EXISTS 'CUSTOM';
ALTER TYPE "TemplateStatus" ADD VALUE IF NOT EXISTS 'PENDING_APPROVAL';
ALTER TYPE "TemplateStatus" ADD VALUE IF NOT EXISTS 'REJECTED';
CREATE TYPE "DesignUploadStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ARCHIVED');

ALTER TABLE "newspaper_templates" ADD COLUMN "submitted_at" TIMESTAMPTZ(3), ADD COLUMN "reviewed_by_id" UUID, ADD COLUMN "reviewed_at" TIMESTAMPTZ(3), ADD COLUMN "review_note" TEXT;
ALTER TABLE "template_versions" ADD COLUMN "review_status" TEXT NOT NULL DEFAULT 'APPROVED';
ALTER TABLE "newspaper_pages" ADD COLUMN "language" "Language";
ALTER TABLE "publication_profiles" ADD COLUMN "cover_price" TEXT;
ALTER TABLE "template_design_references" ADD COLUMN "page_index" INTEGER, ADD COLUMN "language" "Language";

CREATE TABLE "template_edition_assignments" (
  "template_id" UUID NOT NULL,
  "edition_id" UUID NOT NULL,
  CONSTRAINT "template_edition_assignments_pkey" PRIMARY KEY ("template_id", "edition_id")
);
ALTER TABLE "template_edition_assignments" ADD CONSTRAINT "template_edition_assignments_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "newspaper_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "template_edition_assignments" ADD CONSTRAINT "template_edition_assignments_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "editions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "design_uploads" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "category" "TemplateCategory" NOT NULL,
  "language" "Language" NOT NULL,
  "status" "DesignUploadStatus" NOT NULL DEFAULT 'DRAFT',
  "version" INTEGER NOT NULL DEFAULT 1,
  "parent_id" UUID,
  "source_kind" TEXT NOT NULL,
  "original_media_id" UUID,
  "page_count" INTEGER NOT NULL,
  "width_mm" DOUBLE PRECISION NOT NULL,
  "height_mm" DOUBLE PRECISION NOT NULL,
  "target" JSONB,
  "notes" TEXT,
  "analysis" JSONB,
  "regions" JSONB,
  "template_id" UUID,
  "uploaded_by_id" UUID NOT NULL,
  "submitted_at" TIMESTAMPTZ(3),
  "reviewed_by_id" UUID,
  "reviewed_at" TIMESTAMPTZ(3),
  "review_note" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "design_uploads_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "design_uploads_status_created_at_idx" ON "design_uploads"("status", "created_at");
ALTER TABLE "design_uploads" ADD CONSTRAINT "design_uploads_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "design_uploads"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "design_uploads" ADD CONSTRAINT "design_uploads_original_media_id_fkey" FOREIGN KEY ("original_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "design_uploads" ADD CONSTRAINT "design_uploads_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "newspaper_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "design_upload_pages" (
  "id" UUID NOT NULL,
  "upload_id" UUID NOT NULL,
  "page_number" INTEGER NOT NULL,
  "width_mm" DOUBLE PRECISION NOT NULL,
  "height_mm" DOUBLE PRECISION NOT NULL,
  "preview_media_id" UUID,
  "thumb_media_id" UUID,
  "analysis" JSONB,
  CONSTRAINT "design_upload_pages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "design_upload_pages_upload_id_page_number_key" ON "design_upload_pages"("upload_id", "page_number");
ALTER TABLE "design_upload_pages" ADD CONSTRAINT "design_upload_pages_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "design_uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "design_upload_pages" ADD CONSTRAINT "design_upload_pages_preview_media_id_fkey" FOREIGN KEY ("preview_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "design_upload_pages" ADD CONSTRAINT "design_upload_pages_thumb_media_id_fkey" FOREIGN KEY ("thumb_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;
