-- AlterTable
ALTER TABLE "ad_bookings" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "discount_percent" DECIMAL(5,2),
ADD COLUMN     "rate_card_id" UUID;

-- AlterTable
ALTER TABLE "ad_invoices" ADD COLUMN     "buyer_snapshot" JSONB,
ADD COLUMN     "issued_at" TIMESTAMPTZ(3),
ADD COLUMN     "issued_by_id" UUID,
ADD COLUMN     "supplier_snapshot" JSONB,
ADD COLUMN     "voided_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "ad_invoice_lines" ADD COLUMN     "cgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "igst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "sgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "document_sequences" (
    "key" TEXT NOT NULL,
    "next_value" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "ad_bookings_edition_id_publish_date_page_number_placement_idx" ON "ad_bookings"("edition_id", "publish_date", "page_number", "placement");

-- CreateIndex
CREATE INDEX "ad_invoice_lines_booking_id_idx" ON "ad_invoice_lines"("booking_id");

-- AddForeignKey
ALTER TABLE "ad_bookings" ADD CONSTRAINT "ad_bookings_rate_card_id_fkey" FOREIGN KEY ("rate_card_id") REFERENCES "ad_rate_cards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

