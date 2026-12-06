-- Automatic newspaper layout (additive only): per-page automatic/manual mode and the backup for "Reset auto layout".
ALTER TABLE "newspaper_pages" ADD COLUMN "auto_layout" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "newspaper_pages" ADD COLUMN "auto_layout_backup" JSONB;
