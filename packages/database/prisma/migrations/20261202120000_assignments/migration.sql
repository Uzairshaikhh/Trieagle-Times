-- Newsroom: reporter/editor profiles (type, regions) and story assignments with deadlines.
ALTER TABLE "reporters" ADD COLUMN "profile_type" TEXT NOT NULL DEFAULT 'REPORTER', ADD COLUMN "regions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "story_assignments" (
  "id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "brief" TEXT,
  "beat" TEXT,
  "language" "Language" NOT NULL DEFAULT 'en',
  "category_id" UUID,
  "edition_id" UUID,
  "reporter_id" UUID NOT NULL,
  "assigned_by_id" UUID NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'NORMAL',
  "deadline" TIMESTAMPTZ(3),
  "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
  "article_id" UUID,
  "feedback" TEXT,
  "filed_at" TIMESTAMPTZ(3),
  "completed_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "story_assignments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "story_assignments_reporter_id_status_idx" ON "story_assignments"("reporter_id", "status");
CREATE INDEX "story_assignments_status_deadline_idx" ON "story_assignments"("status", "deadline");
ALTER TABLE "story_assignments" ADD CONSTRAINT "story_assignments_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "reporters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
