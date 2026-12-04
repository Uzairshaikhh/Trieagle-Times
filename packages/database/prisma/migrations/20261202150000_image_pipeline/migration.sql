-- Automatic image pipeline (analysis, corrections, destination versions, focal point).
ALTER TABLE "media"
  ADD COLUMN "processing_status" TEXT NOT NULL DEFAULT 'COMPLETED',
  ADD COLUMN "processing_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "processing" JSONB,
  ADD COLUMN "focal_x" DOUBLE PRECISION,
  ADD COLUMN "focal_y" DOUBLE PRECISION,
  ADD COLUMN "active_version" TEXT NOT NULL DEFAULT 'auto';
CREATE INDEX "media_processing_status_idx" ON "media"("processing_status");
-- Existing library photos get the pipeline too (processed in the background after deploy).
UPDATE "media" SET "processing_status" = 'UPLOADED' WHERE "kind" = 'IMAGE' AND "scope" = 'LIBRARY';
