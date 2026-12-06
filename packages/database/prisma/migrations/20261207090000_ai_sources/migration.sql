-- AI-assisted expansion from verified sources (additive only).
ALTER TABLE "articles" ADD COLUMN "ai_expansion" JSONB;

CREATE TABLE "article_sources" (
    "id" UUID NOT NULL,
    "article_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "url" TEXT,
    "added_by_id" UUID NOT NULL,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "verification_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "article_sources_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "article_sources_article_id_idx" ON "article_sources"("article_id");
ALTER TABLE "article_sources" ADD CONSTRAINT "article_sources_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
