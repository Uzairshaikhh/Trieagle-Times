-- Phase 8: template for scheduled issue generation (additive only)
ALTER TABLE "publication_schedules" ADD COLUMN "template_id" UUID;
ALTER TABLE "publication_schedules" ADD CONSTRAINT "publication_schedules_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "newspaper_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
