-- Website pages: record who confirmed the legal review before a legal page was published,
-- and whether the text came from the platform's draft (never auto-published).
ALTER TABLE "static_pages" ADD COLUMN "legal_reviewed_at" TIMESTAMPTZ(3);
ALTER TABLE "static_pages" ADD COLUMN "legal_reviewed_by_id" UUID;
ALTER TABLE "static_pages" ADD COLUMN "legal_review_note" TEXT;
ALTER TABLE "static_pages" ADD COLUMN "published_at" TIMESTAMPTZ(3);
ALTER TABLE "static_pages" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'PUBLISHER';

-- Reader requests: complaint, correction, privacy request or other.
ALTER TABLE "grievance_requests" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'COMPLAINT';
CREATE INDEX "grievance_requests_category_idx" ON "grievance_requests"("category");
