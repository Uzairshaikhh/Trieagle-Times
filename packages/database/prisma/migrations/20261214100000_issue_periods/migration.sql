-- Issues cover a range of dates (e.g. 1–15, 16–31): issue_date is the first day, period_end the last.
ALTER TABLE "newspapers" ADD COLUMN "period_end" DATE;
ALTER TABLE "epaper_archives" ADD COLUMN "period_end" DATE;
ALTER TABLE "publication_schedules" ADD COLUMN "half_monthly" BOOLEAN NOT NULL DEFAULT false;
