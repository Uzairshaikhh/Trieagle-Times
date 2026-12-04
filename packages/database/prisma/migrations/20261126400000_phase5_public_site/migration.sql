-- CreateEnum
CREATE TYPE "VideoKind" AS ENUM ('STANDARD', 'SHORT');

-- CreateEnum
CREATE TYPE "GalleryKind" AS ENUM ('GALLERY', 'STORY');

-- CreateEnum
CREATE TYPE "HomepageZone" AS ENUM ('LEAD', 'SUPPORTING', 'BREAKING', 'SPECIAL_COVERAGE');

-- CreateEnum
CREATE TYPE "HomepageSectionType" AS ENUM ('CATEGORY', 'TAG', 'LATEST', 'BIG_NEWS', 'VIDEOS', 'SHORT_VIDEOS', 'PHOTOS', 'REGIONAL', 'STATE');

-- AlterTable
ALTER TABLE "videos" ADD COLUMN     "duration_sec" INTEGER,
ADD COLUMN     "external_id" TEXT,
ADD COLUMN     "is_featured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "kind" "VideoKind" NOT NULL DEFAULT 'STANDARD',
ADD COLUMN     "provider" TEXT NOT NULL DEFAULT 'YOUTUBE',
ADD COLUMN     "thumbnail_media_id" UUID;

-- AlterTable
ALTER TABLE "ad_bookings" ADD COLUMN     "click_url" TEXT;

-- CreateTable
CREATE TABLE "photo_galleries" (
    "id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "kind" "GalleryKind" NOT NULL DEFAULT 'GALLERY',
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "category_id" UUID,
    "cover_media_id" UUID,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "photo_galleries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photo_gallery_items" (
    "id" UUID NOT NULL,
    "gallery_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,
    "caption" TEXT,
    "credit" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "photo_gallery_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "homepage_slots" (
    "id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "edition_id" UUID,
    "zone" "HomepageZone" NOT NULL,
    "article_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "homepage_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "homepage_sections" (
    "id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "type" "HomepageSectionType" NOT NULL,
    "category_id" UUID,
    "tag_id" UUID,
    "title" TEXT,
    "layout" TEXT NOT NULL DEFAULT 'lead-list',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_visible" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "homepage_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trending_topics" (
    "id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "label" TEXT NOT NULL,
    "tag_id" UUID,
    "query" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),

    CONSTRAINT "trending_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "static_pages" (
    "id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "static_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visitor_days" (
    "date" DATE NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "visitor_days_pkey" PRIMARY KEY ("date","hash")
);

-- CreateIndex
CREATE INDEX "photo_galleries_language_kind_status_published_at_idx" ON "photo_galleries"("language", "kind", "status", "published_at");

-- CreateIndex
CREATE UNIQUE INDEX "photo_galleries_language_slug_key" ON "photo_galleries"("language", "slug");

-- CreateIndex
CREATE INDEX "photo_gallery_items_gallery_id_sort_order_idx" ON "photo_gallery_items"("gallery_id", "sort_order");

-- CreateIndex
CREATE INDEX "homepage_slots_language_zone_position_idx" ON "homepage_slots"("language", "zone", "position");

-- CreateIndex
CREATE INDEX "homepage_sections_language_sort_order_idx" ON "homepage_sections"("language", "sort_order");

-- CreateIndex
CREATE INDEX "trending_topics_language_is_active_sort_order_idx" ON "trending_topics"("language", "is_active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "static_pages_language_key_key" ON "static_pages"("language", "key");

-- CreateIndex
CREATE INDEX "videos_language_kind_status_published_at_idx" ON "videos"("language", "kind", "status", "published_at");

-- AddForeignKey
ALTER TABLE "photo_gallery_items" ADD CONSTRAINT "photo_gallery_items_gallery_id_fkey" FOREIGN KEY ("gallery_id") REFERENCES "photo_galleries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

