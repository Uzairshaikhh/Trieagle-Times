-- Automatic Hindi versions of English stories: which English story a Hindi article was machine-
-- translated from, the source fingerprint it was made from, and the article version the machine
-- wrote (if an editor edits the Hindi article afterwards, its version moves on and it is no
-- longer updated automatically).
ALTER TABLE "articles" ADD COLUMN "auto_translated_from_id" UUID;
ALTER TABLE "articles" ADD COLUMN "auto_source_hash" TEXT;
ALTER TABLE "articles" ADD COLUMN "auto_written_version" INTEGER;
CREATE INDEX "articles_auto_translated_from_id_idx" ON "articles"("auto_translated_from_id");
