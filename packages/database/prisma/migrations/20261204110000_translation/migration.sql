-- Website translation system (the e-newspaper stays English/Hindi only).
CREATE TABLE "site_languages" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "native_name" TEXT NOT NULL,
    "script" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'ltr',
    "indic_code" TEXT,
    "lang_group" TEXT NOT NULL DEFAULT 'indian',
    "website_enabled" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 100,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "site_languages_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "translation_pairs" (
    "id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "engine" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "last_test_at" TIMESTAMPTZ(3),
    "last_test_ok" BOOLEAN,
    "sample_source" TEXT,
    "sample_output" TEXT,
    "test_error" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "translation_pairs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "translation_pairs_source_target_key" ON "translation_pairs"("source", "target");

CREATE TABLE "glossary_terms" (
    "id" UUID NOT NULL,
    "term" TEXT NOT NULL,
    "do_not_translate" BOOLEAN NOT NULL DEFAULT false,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "glossary_terms_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "glossary_terms_term_key" ON "glossary_terms"("term");

CREATE TABLE "translation_jobs" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "targets" TEXT[] NOT NULL,
    "total" INTEGER NOT NULL DEFAULT 0,
    "requested_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "translation_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "content_translations" (
    "id" UUID NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "source_lang" TEXT NOT NULL,
    "target_lang" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "fields" JSONB,
    "warnings" JSONB,
    "source_hash" TEXT,
    "published_fields" JSONB,
    "published_version" INTEGER,
    "published_source_hash" TEXT,
    "engine" TEXT,
    "model" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(3),
    "job_id" UUID,
    "slug" TEXT,
    "section_slug" TEXT,
    "requested_by_id" UUID,
    "edited_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "published_by_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "content_translations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "content_translations_subject_type_subject_id_target_lang_key" ON "content_translations"("subject_type", "subject_id", "target_lang");
CREATE INDEX "content_translations_status_updated_at_idx" ON "content_translations"("status", "updated_at");
CREATE INDEX "content_translations_target_lang_status_idx" ON "content_translations"("target_lang", "status");
ALTER TABLE "content_translations" ADD CONSTRAINT "content_translations_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "translation_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "translation_versions" (
    "id" UUID NOT NULL,
    "translation_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "fields" JSONB NOT NULL,
    "origin" TEXT NOT NULL,
    "engine" TEXT,
    "model" TEXT,
    "source_hash" TEXT,
    "note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "translation_versions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "translation_versions_translation_id_version_key" ON "translation_versions"("translation_id", "version");
ALTER TABLE "translation_versions" ADD CONSTRAINT "translation_versions_translation_id_fkey" FOREIGN KEY ("translation_id") REFERENCES "content_translations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "subtitle_tracks" (
    "id" UUID NOT NULL,
    "video_id" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "cues" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "translated_from_id" UUID,
    "created_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "subtitle_tracks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "subtitle_tracks_video_id_language_key" ON "subtitle_tracks"("video_id", "language");
ALTER TABLE "subtitle_tracks" ADD CONSTRAINT "subtitle_tracks_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
