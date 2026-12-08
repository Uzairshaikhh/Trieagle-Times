-- Incident date, more photos per story, newsroom website advertisements (additive only).
ALTER TABLE "articles" ADD COLUMN "incident_date" DATE;

CREATE TABLE "article_photos" (
    "article_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,
    "caption" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "article_photos_pkey" PRIMARY KEY ("article_id","media_id")
);
CREATE INDEX "article_photos_article_id_sort_order_idx" ON "article_photos"("article_id", "sort_order");
ALTER TABLE "article_photos" ADD CONSTRAINT "article_photos_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "article_photos" ADD CONSTRAINT "article_photos_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "web_ads" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "media_id" UUID NOT NULL,
    "click_url" TEXT,
    "slots" TEXT[],
    "languages" TEXT[],
    "start_at" TIMESTAMPTZ(3),
    "end_at" TIMESTAMPTZ(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "web_ads_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "web_ads_is_active_idx" ON "web_ads"("is_active");
ALTER TABLE "web_ads" ADD CONSTRAINT "web_ads_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
