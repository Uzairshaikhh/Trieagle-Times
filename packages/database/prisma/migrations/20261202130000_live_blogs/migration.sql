-- Live blogs with timestamped updates.
CREATE TABLE "live_blogs" (
  "id" UUID NOT NULL,
  "language" "Language" NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "summary" TEXT,
  "category_id" UUID,
  "cover_media_id" UUID,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "is_breaking" BOOLEAN NOT NULL DEFAULT false,
  "started_at" TIMESTAMPTZ(3),
  "ended_at" TIMESTAMPTZ(3),
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "live_blogs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "live_blogs_language_slug_key" ON "live_blogs"("language", "slug");
CREATE INDEX "live_blogs_status_updated_at_idx" ON "live_blogs"("status", "updated_at");

CREATE TABLE "live_blog_updates" (
  "id" UUID NOT NULL,
  "live_blog_id" UUID NOT NULL,
  "headline" TEXT,
  "body" TEXT NOT NULL,
  "media_id" UUID,
  "video_id" UUID,
  "is_pinned" BOOLEAN NOT NULL DEFAULT false,
  "is_key_event" BOOLEAN NOT NULL DEFAULT false,
  "author_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  "deleted_at" TIMESTAMPTZ(3),
  CONSTRAINT "live_blog_updates_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "live_blog_updates_live_blog_id_created_at_idx" ON "live_blog_updates"("live_blog_id", "created_at");
ALTER TABLE "live_blog_updates" ADD CONSTRAINT "live_blog_updates_live_blog_id_fkey" FOREIGN KEY ("live_blog_id") REFERENCES "live_blogs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
