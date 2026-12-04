-- Two-level issue approval: admins submit, Super Admin reviews/approves/publishes. Additive only.
ALTER TYPE "IssueStatus" ADD VALUE IF NOT EXISTS 'PENDING_APPROVAL';
ALTER TYPE "IssueStatus" ADD VALUE IF NOT EXISTS 'REVISION_REQUESTED';
ALTER TYPE "IssueStatus" ADD VALUE IF NOT EXISTS 'REJECTED';
ALTER TABLE "newspaper_versions" ADD COLUMN "reference" TEXT;
CREATE UNIQUE INDEX "newspaper_versions_reference_key" ON "newspaper_versions"("reference");
CREATE TABLE "issue_reviews" (
  "id" UUID NOT NULL,
  "newspaper_id" UUID NOT NULL,
  "issue_version" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "notes" TEXT,
  "pages" INTEGER[],
  "reviewer_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "issue_reviews_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "issue_reviews_newspaper_id_created_at_idx" ON "issue_reviews"("newspaper_id", "created_at");
ALTER TABLE "issue_reviews" ADD CONSTRAINT "issue_reviews_newspaper_id_fkey" FOREIGN KEY ("newspaper_id") REFERENCES "newspapers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
