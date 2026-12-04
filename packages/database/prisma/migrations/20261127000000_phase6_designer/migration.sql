-- Phase 6: designer optimistic locking (additive only)
ALTER TABLE "newspaper_pages" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
