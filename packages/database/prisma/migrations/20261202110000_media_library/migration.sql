-- Media library: folders and organisation fields.
CREATE TABLE "media_folders" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "parent_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "media_folders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "media_folders_parent_id_name_key" ON "media_folders"("parent_id", "name");
ALTER TABLE "media_folders" ADD CONSTRAINT "media_folders_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "media_folders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "media"
  ADD COLUMN "folder_id" UUID,
  ADD COLUMN "asset_type" TEXT,
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "language" "Language",
  ADD COLUMN "category_id" UUID,
  ADD COLUMN "reporter_id" UUID,
  ADD COLUMN "edition_id" UUID;
ALTER TABLE "media" ADD CONSTRAINT "media_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "media_folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "media_folder_id_idx" ON "media"("folder_id");
