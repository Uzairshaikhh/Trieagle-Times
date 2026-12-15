-- Automatic Hindi edition of a published English issue: same pages, Hindi stories, fitted and published by itself.
ALTER TABLE "newspapers" ADD COLUMN "auto_source_id" UUID;
ALTER TABLE "newspapers" ADD COLUMN "auto_state" TEXT;
ALTER TABLE "newspapers" ADD COLUMN "auto_note" TEXT;
CREATE UNIQUE INDEX "newspapers_auto_source_id_key" ON "newspapers"("auto_source_id");
ALTER TABLE "newspapers" ADD CONSTRAINT "newspapers_auto_source_id_fkey" FOREIGN KEY ("auto_source_id") REFERENCES "newspapers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
