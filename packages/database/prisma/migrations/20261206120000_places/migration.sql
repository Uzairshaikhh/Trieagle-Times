-- Automatic filing of stories and videos under State / City (additive only).
ALTER TABLE "articles" ADD COLUMN "places_checked_at" TIMESTAMPTZ(3);
ALTER TABLE "videos" ADD COLUMN "places_checked_at" TIMESTAMPTZ(3);

CREATE TABLE "article_places" (
    "article_id" UUID NOT NULL,
    "subcategory_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "article_places_pkey" PRIMARY KEY ("article_id","subcategory_id")
);
CREATE INDEX "article_places_subcategory_id_idx" ON "article_places"("subcategory_id");
ALTER TABLE "article_places" ADD CONSTRAINT "article_places_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "article_places" ADD CONSTRAINT "article_places_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "subcategories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "video_places" (
    "video_id" UUID NOT NULL,
    "subcategory_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "video_places_pkey" PRIMARY KEY ("video_id","subcategory_id")
);
CREATE INDEX "video_places_subcategory_id_idx" ON "video_places"("subcategory_id");
ALTER TABLE "video_places" ADD CONSTRAINT "video_places_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "video_places" ADD CONSTRAINT "video_places_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "subcategories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
