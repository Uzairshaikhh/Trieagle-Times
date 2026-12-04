-- Reader engagement: polls, moderated comments, podcast episodes.
CREATE TABLE "polls" (
  "id" UUID NOT NULL, "language" "Language" NOT NULL, "question" TEXT NOT NULL, "options" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT', "article_id" UUID, "closes_at" TIMESTAMPTZ(3), "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "polls_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "polls_language_status_idx" ON "polls"("language", "status");
CREATE TABLE "poll_votes" (
  "id" UUID NOT NULL, "poll_id" UUID NOT NULL, "option_id" TEXT NOT NULL, "voter_hash" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "poll_votes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "poll_votes_poll_id_voter_hash_key" ON "poll_votes"("poll_id", "voter_hash");
ALTER TABLE "poll_votes" ADD CONSTRAINT "poll_votes_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "polls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "reader_comments" (
  "id" UUID NOT NULL, "article_id" UUID NOT NULL, "name" TEXT NOT NULL, "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "ip_hash" TEXT, "moderated_by_id" UUID, "moderated_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reader_comments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "reader_comments_article_id_status_created_at_idx" ON "reader_comments"("article_id", "status", "created_at");
CREATE INDEX "reader_comments_status_created_at_idx" ON "reader_comments"("status", "created_at");
CREATE TABLE "podcast_episodes" (
  "id" UUID NOT NULL, "language" "Language" NOT NULL, "slug" TEXT NOT NULL, "show" TEXT NOT NULL, "title" TEXT NOT NULL,
  "description" TEXT, "audio_media_id" UUID NOT NULL, "cover_media_id" UUID, "duration_sec" INTEGER, "category_id" UUID,
  "status" TEXT NOT NULL DEFAULT 'DRAFT', "published_at" TIMESTAMPTZ(3), "play_count" INTEGER NOT NULL DEFAULT 0,
  "created_by_id" UUID NOT NULL, "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "podcast_episodes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "podcast_episodes_language_slug_key" ON "podcast_episodes"("language", "slug");
CREATE INDEX "podcast_episodes_status_published_at_idx" ON "podcast_episodes"("status", "published_at");
