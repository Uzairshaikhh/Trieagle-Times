-- Speech-to-text transcripts of videos and podcast episodes (local Whisper server; human approval before publishing).
CREATE TYPE "TranscriptStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED', 'APPROVED');

CREATE TABLE "transcripts" (
    "id" UUID NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "status" "TranscriptStatus" NOT NULL DEFAULT 'QUEUED',
    "text" TEXT,
    "segments" JSONB,
    "model" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "requested_by_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "transcripts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "transcripts_subject_type_subject_id_key" ON "transcripts"("subject_type", "subject_id");
CREATE INDEX "transcripts_status_created_at_idx" ON "transcripts"("status", "created_at");
