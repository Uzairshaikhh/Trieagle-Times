-- CreateEnum
CREATE TYPE "MediaScope" AS ENUM ('LIBRARY', 'RESUME', 'BRAND', 'AD_CREATIVE', 'PRINT');

-- DropIndex
DROP INDEX "media_kind_created_at_idx";

-- AlterTable
ALTER TABLE "media" ADD COLUMN     "scope" "MediaScope" NOT NULL DEFAULT 'LIBRARY';

-- AlterTable
ALTER TABLE "job_posts" ADD COLUMN     "closed_at" TIMESTAMPTZ(3),
ADD COLUMN     "positions" INTEGER,
ADD COLUMN     "salary_range" TEXT;

-- AlterTable
ALTER TABLE "job_applications" ADD COLUMN     "current_role" TEXT,
ADD COLUMN     "experience_years" INTEGER,
ADD COLUMN     "portfolio_url" TEXT;

-- CreateTable
CREATE TABLE "job_application_events" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "from_status" "ApplicationStatus",
    "to_status" "ApplicationStatus" NOT NULL,
    "actor_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_application_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "job_application_events_application_id_created_at_idx" ON "job_application_events"("application_id", "created_at");

-- CreateIndex
CREATE INDEX "media_scope_kind_created_at_idx" ON "media"("scope", "kind", "created_at");

-- CreateIndex
CREATE INDEX "job_posts_language_status_idx" ON "job_posts"("language", "status");

-- CreateIndex
CREATE INDEX "job_applications_retain_until_idx" ON "job_applications"("retain_until");

-- AddForeignKey
ALTER TABLE "job_application_events" ADD CONSTRAINT "job_application_events_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "job_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

