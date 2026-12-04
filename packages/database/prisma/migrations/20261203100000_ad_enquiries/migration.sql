-- Advertising enquiries sent from the website's "Advertise with us" page.
CREATE TYPE "AdEnquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'CONVERTED', 'CLOSED');

CREATE TABLE "ad_enquiries" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "interest" TEXT NOT NULL,
    "editions" TEXT,
    "budget" TEXT,
    "message" TEXT NOT NULL,
    "language" "Language" NOT NULL DEFAULT 'en',
    "status" "AdEnquiryStatus" NOT NULL DEFAULT 'NEW',
    "notes" TEXT,
    "advertiser_id" UUID,
    "ip_hash" TEXT,
    "handled_by_id" UUID,
    "handled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ad_enquiries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ad_enquiries_reference_key" ON "ad_enquiries"("reference");
CREATE INDEX "ad_enquiries_status_created_at_idx" ON "ad_enquiries"("status", "created_at");
ALTER TABLE "ad_enquiries" ADD CONSTRAINT "ad_enquiries_advertiser_id_fkey" FOREIGN KEY ("advertiser_id") REFERENCES "advertisers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
