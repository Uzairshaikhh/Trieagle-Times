-- Multi-page newspapers: an optional purpose label per page (e.g. "Sports"), and a special-edition flag.
ALTER TABLE "newspaper_pages" ADD COLUMN "label" TEXT;
ALTER TABLE "newspapers" ADD COLUMN "is_special_edition" BOOLEAN NOT NULL DEFAULT false;
