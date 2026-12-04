-- Video platform: direct uploads, processing pipeline, editorial workflow and metadata.
ALTER TYPE "ContentStatus" ADD VALUE IF NOT EXISTS 'PENDING_REVIEW';
ALTER TYPE "ContentStatus" ADD VALUE IF NOT EXISTS 'APPROVED';
ALTER TYPE "ContentStatus" ADD VALUE IF NOT EXISTS 'SCHEDULED';
ALTER TYPE "ContentStatus" ADD VALUE IF NOT EXISTS 'UNPUBLISHED';

CREATE TYPE "VideoProcessing" AS ENUM ('NONE', 'UPLOADING', 'QUEUED', 'PROCESSING', 'READY', 'FAILED');

ALTER TABLE "videos"
  ADD COLUMN "also_short" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "processing" "VideoProcessing" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "processing_error" TEXT,
  ADD COLUMN "processing_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "processing_started_at" TIMESTAMPTZ(3),
  ADD COLUMN "renditions" JSONB,
  ADD COLUMN "width_px" INTEGER,
  ADD COLUMN "height_px" INTEGER,
  ADD COLUMN "tech_info" JSONB,
  ADD COLUMN "edition_id" UUID,
  ADD COLUMN "reporter_id" UUID,
  ADD COLUMN "location" TEXT,
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "copyright" TEXT,
  ADD COLUMN "source_info" TEXT,
  ADD COLUMN "seo_title" TEXT,
  ADD COLUMN "seo_description" TEXT,
  ADD COLUMN "is_listed" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "is_breaking" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "scheduled_at" TIMESTAMPTZ(3),
  ADD COLUMN "view_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "review_note" TEXT,
  ADD COLUMN "submitted_at" TIMESTAMPTZ(3),
  ADD COLUMN "approved_by_id" UUID;

ALTER TABLE "videos" ADD CONSTRAINT "videos_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "editions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "videos" ADD CONSTRAINT "videos_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "reporters"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "videos_processing_idx" ON "videos"("processing");
CREATE INDEX "videos_status_scheduled_at_idx" ON "videos"("status", "scheduled_at");

CREATE TABLE "video_uploads" (
  "id" UUID NOT NULL,
  "video_id" UUID,
  "user_id" UUID NOT NULL,
  "file_name" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "size_bytes" BIGINT NOT NULL,
  "chunk_size" INTEGER NOT NULL,
  "received" JSONB NOT NULL DEFAULT '[]',
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "error" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "video_uploads_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "video_uploads_user_id_status_idx" ON "video_uploads"("user_id", "status");
ALTER TABLE "video_uploads" ADD CONSTRAINT "video_uploads_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
