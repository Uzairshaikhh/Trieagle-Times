-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Language" AS ENUM ('en', 'hi');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "PublicationFrequency" AS ENUM ('DAILY', 'WEEKLY', 'SPECIAL');

-- CreateEnum
CREATE TYPE "EditionType" AS ENUM ('NATIONAL', 'REGIONAL', 'CITY', 'SPECIAL');

-- CreateEnum
CREATE TYPE "ArticleStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED_FOR_REVISION', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('IMAGE', 'VIDEO', 'AUDIO', 'PDF', 'DOCUMENT', 'FONT');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('PENDING', 'CLEAN', 'INFECTED', 'NOT_SCANNED');

-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "TemplateCategory" AS ENUM ('TRADITIONAL_INDIAN', 'CLASSIC_ENGLISH', 'MODERN', 'PREMIUM_EDITORIAL', 'HINDI_REGIONAL', 'HINDI_TRADITIONAL', 'BOLD_HEADLINE', 'BUSINESS_FINANCIAL', 'SPORTS', 'POLITICAL_NATIONAL', 'MINIMAL', 'WEEKEND_SPECIAL', 'EVENING');

-- CreateEnum
CREATE TYPE "TemplateStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PageRole" AS ENUM ('FRONT', 'NATIONAL_STATE', 'CITY_REGIONAL', 'BACK', 'INSIDE');

-- CreateEnum
CREATE TYPE "BlockType" AS ENUM ('MASTHEAD', 'FOLIO', 'HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'TEXT_FLOW', 'IMAGE', 'CAPTION', 'AD_ZONE', 'IMPRINT', 'SECTION_LABEL', 'BREAKING_STRIP', 'INDEX_BOX', 'PULL_QUOTE', 'RULE', 'BOX', 'CORRECTIONS', 'CLASSIFIEDS');

-- CreateEnum
CREATE TYPE "IssueStatus" AS ENUM ('DRAFT', 'IN_DESIGN', 'EDITORIAL_REVIEW', 'DESIGN_REVIEW', 'COMPLIANCE_REVIEW', 'APPROVED', 'READY_FOR_PRINT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ExportKind" AS ENUM ('PROOF', 'PRINT', 'EPAPER');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "AdType" AS ENUM ('FRONT_PAGE', 'BACK_PAGE', 'INSIDE_DISPLAY', 'CLASSIFIED', 'BUSINESS', 'SPONSORED_CONTENT', 'WEBSITE_BANNER', 'SPECIAL_EDITION');

-- CreateEnum
CREATE TYPE "AdChannel" AS ENUM ('PRINT', 'WEB');

-- CreateEnum
CREATE TYPE "AdColorMode" AS ENUM ('COLOUR', 'BLACK_WHITE');

-- CreateEnum
CREATE TYPE "AdBookingStatus" AS ENUM ('ENQUIRY', 'RESERVED', 'CONFIRMED', 'PLACED', 'PUBLISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CreativeStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'CARD', 'OTHER');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'ON_HOLD', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ComplianceCategory" AS ENUM ('STATUTORY', 'GOVERNMENT_RULE_OR_ADVISORY', 'PRESS_COUNCIL_NORM', 'ADVERTISING_STANDARD', 'DATA_PROTECTION', 'PUBLISHER_DESIGN_SPEC', 'PRINTER_REQUIREMENT', 'EDITORIAL_RECOMMENDATION');

-- CreateEnum
CREATE TYPE "RuleSeverity" AS ENUM ('BLOCKER', 'ERROR', 'WARNING', 'INFO');

-- CreateEnum
CREATE TYPE "RuleObligation" AS ENUM ('MANDATORY', 'ADVISORY');

-- CreateEnum
CREATE TYPE "RuleReviewStatus" AS ENUM ('PENDING_LEGAL_REVIEW', 'VERIFIED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "ComplianceSubject" AS ENUM ('ARTICLE', 'ISSUE', 'PAGE', 'ADVERTISEMENT', 'SITE');

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP', 'FREELANCE');

-- CreateEnum
CREATE TYPE "JobPostStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('RECEIVED', 'SCREENING', 'SHORTLISTED', 'INTERVIEW', 'OFFERED', 'HIRED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "GrievanceStatus" AS ENUM ('RECEIVED', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "BrandAssetKey" AS ENUM ('LOGO_PRIMARY', 'LOGO_TRANSPARENT', 'LOGO_PRINT_VECTOR', 'MASTHEAD_REFERENCE');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "preferred_language" "Language" NOT NULL DEFAULT 'en',
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mfa_secret_enc" TEXT,
    "mfa_pending_enc" TEXT,
    "mfa_enrolled_at" TIMESTAMPTZ(3),
    "mfa_last_used_step" INTEGER,
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "password_changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "requires_mfa" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "is_sensitive" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "assigned_by_id" UUID,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "mfa_verified" BOOLEAN NOT NULL DEFAULT false,
    "ip" TEXT,
    "user_agent" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "absolute_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "last_used_at" TIMESTAMPTZ(3),
    "rotated_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_reason" TEXT,
    "replaced_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mfa_recovery_codes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mfa_recovery_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT,
    "entity_id" TEXT,
    "metadata" JSONB,
    "ip" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "publications" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "language" "Language" NOT NULL,
    "frequency" "PublicationFrequency" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "publications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publication_profiles" (
    "id" UUID NOT NULL,
    "publication_id" UUID NOT NULL,
    "masthead_title" TEXT NOT NULL,
    "tagline" TEXT NOT NULL,
    "section_labels" TEXT[],
    "registration_number" TEXT,
    "registration_statement" TEXT,
    "registration_verified" BOOLEAN NOT NULL DEFAULT false,
    "registration_verified_by_id" UUID,
    "registration_verified_at" TIMESTAMPTZ(3),
    "owner_name" TEXT,
    "publisher_name" TEXT,
    "printer_name" TEXT,
    "printing_press" TEXT,
    "place_of_printing" TEXT,
    "place_of_publication" TEXT,
    "editor_name" TEXT,
    "publication_address" TEXT,
    "imprint_template" TEXT,
    "footer_text" TEXT,
    "typography" JSONB,
    "colors" JSONB,
    "volume_number" INTEGER,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "publication_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_assets" (
    "id" UUID NOT NULL,
    "key" "BrandAssetKey" NOT NULL,
    "version" INTEGER NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "is_master" BOOLEAN NOT NULL DEFAULT false,
    "media_id" UUID NOT NULL,
    "notes" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "editions" (
    "id" UUID NOT NULL,
    "publication_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "EditionType" NOT NULL,
    "city" TEXT,
    "region" TEXT,
    "state" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "editions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publication_schedules" (
    "id" UUID NOT NULL,
    "publication_id" UUID NOT NULL,
    "edition_id" UUID,
    "frequency" "PublicationFrequency" NOT NULL,
    "days_of_week" INTEGER[],
    "deadline_time" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "page_count" INTEGER NOT NULL DEFAULT 4,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "publication_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_translations" (
    "category_id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "category_translations_pkey" PRIMARY KEY ("category_id","language")
);

-- CreateTable
CREATE TABLE "subcategories" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "subcategories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subcategory_translations" (
    "subcategory_id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "subcategory_translations_pkey" PRIMARY KEY ("subcategory_id","language")
);

-- CreateTable
CREATE TABLE "tags" (
    "id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reporters" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "slug" TEXT NOT NULL,
    "display_name_en" TEXT NOT NULL,
    "display_name_hi" TEXT,
    "designation" TEXT,
    "beat" TEXT,
    "bio_en" TEXT,
    "bio_hi" TEXT,
    "photo_media_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reporters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "story_groups" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "story_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "articles" (
    "id" UUID NOT NULL,
    "story_group_id" UUID,
    "language" "Language" NOT NULL,
    "status" "ArticleStatus" NOT NULL DEFAULT 'DRAFT',
    "slug" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "subheadline" TEXT,
    "summary" TEXT,
    "body" JSONB NOT NULL,
    "body_text" TEXT NOT NULL DEFAULT '',
    "word_count" INTEGER NOT NULL DEFAULT 0,
    "featured_media_id" UUID,
    "featured_caption" TEXT,
    "featured_credit" TEXT,
    "reporter_id" UUID,
    "author_id" UUID NOT NULL,
    "editor_id" UUID,
    "category_id" UUID NOT NULL,
    "subcategory_id" UUID,
    "seo_title" TEXT,
    "seo_description" TEXT,
    "editorial_notes" TEXT,
    "is_breaking" BOOLEAN NOT NULL DEFAULT false,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "is_sponsored" BOOLEAN NOT NULL DEFAULT false,
    "sponsor_label" TEXT,
    "scheduled_for" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "first_published_at" TIMESTAMPTZ(3),
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "article_versions" (
    "id" UUID NOT NULL,
    "article_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "change_summary" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "article_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "article_workflow_events" (
    "id" UUID NOT NULL,
    "article_id" UUID NOT NULL,
    "from_status" "ArticleStatus",
    "to_status" "ArticleStatus" NOT NULL,
    "actor_id" UUID NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "article_workflow_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "article_corrections" (
    "id" UUID NOT NULL,
    "article_id" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'CORRECTION',
    "note" TEXT NOT NULL,
    "is_public" BOOLEAN NOT NULL DEFAULT true,
    "corrected_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "article_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "article_editions" (
    "article_id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,

    CONSTRAINT "article_editions_pkey" PRIMARY KEY ("article_id","edition_id")
);

-- CreateTable
CREATE TABLE "article_tags" (
    "article_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,

    CONSTRAINT "article_tags_pkey" PRIMARY KEY ("article_id","tag_id")
);

-- CreateTable
CREATE TABLE "related_articles" (
    "article_id" UUID NOT NULL,
    "related_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "related_articles_pkey" PRIMARY KEY ("article_id","related_id")
);

-- CreateTable
CREATE TABLE "media" (
    "id" UUID NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "bucket" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_name" TEXT,
    "mime_type" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "checksum_sha256" TEXT NOT NULL,
    "width_px" INTEGER,
    "height_px" INTEGER,
    "duration_sec" DOUBLE PRECISION,
    "color_space" TEXT,
    "alt_text_en" TEXT,
    "alt_text_hi" TEXT,
    "caption_en" TEXT,
    "caption_hi" TEXT,
    "credit" TEXT,
    "source_attribution" TEXT,
    "is_private" BOOLEAN NOT NULL DEFAULT false,
    "scan_status" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "uploaded_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "videos" (
    "id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "media_id" UUID,
    "external_url" TEXT,
    "thumbnail_url" TEXT,
    "category_id" UUID,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "videos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_posts" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "language" "Language" NOT NULL DEFAULT 'en',
    "department" TEXT,
    "location" TEXT NOT NULL,
    "employment_type" "EmploymentType" NOT NULL,
    "experience_min_years" INTEGER,
    "experience_max_years" INTEGER,
    "description" TEXT NOT NULL,
    "requirements" TEXT,
    "application_deadline" TIMESTAMPTZ(3),
    "status" "JobPostStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_applications" (
    "id" UUID NOT NULL,
    "job_post_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "city" TEXT,
    "cover_letter" TEXT,
    "resume_media_id" UUID,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'RECEIVED',
    "internal_notes" TEXT,
    "consent_record_id" UUID,
    "retain_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advertisers" (
    "id" UUID NOT NULL,
    "company_name" TEXT NOT NULL,
    "contact_person" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "address_line1" TEXT,
    "address_line2" TEXT,
    "city" TEXT,
    "state" TEXT,
    "state_code" TEXT,
    "postal_code" TEXT,
    "country" TEXT NOT NULL DEFAULT 'IN',
    "gstin" TEXT,
    "pan" TEXT,
    "billing_name" TEXT,
    "billing_email" TEXT,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "advertisers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_rate_cards" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "publication_id" UUID NOT NULL,
    "edition_id" UUID,
    "ad_type" "AdType" NOT NULL,
    "color_mode" "AdColorMode" NOT NULL,
    "page_role" "PageRole",
    "rate_per_column_cm" DECIMAL(14,2),
    "flat_rate" DECIMAL(14,2),
    "gst_rate_percent" DECIMAL(5,2) NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ad_rate_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_bookings" (
    "id" UUID NOT NULL,
    "booking_number" TEXT NOT NULL,
    "advertiser_id" UUID NOT NULL,
    "channel" "AdChannel" NOT NULL,
    "ad_type" "AdType" NOT NULL,
    "publication_id" UUID,
    "edition_id" UUID,
    "language" "Language",
    "publish_date" DATE,
    "web_start_at" TIMESTAMPTZ(3),
    "web_end_at" TIMESTAMPTZ(3),
    "web_slot" TEXT,
    "page_number" INTEGER,
    "placement" TEXT,
    "width_columns" INTEGER,
    "height_cm" DECIMAL(8,2),
    "column_cm" DECIMAL(10,2),
    "size_label" TEXT,
    "color_mode" "AdColorMode",
    "rate" DECIMAL(14,2) NOT NULL,
    "gross_amount" DECIMAL(14,2) NOT NULL,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxable_amount" DECIMAL(14,2) NOT NULL,
    "gst_rate_percent" DECIMAL(5,2) NOT NULL,
    "tax_amount" DECIMAL(14,2) NOT NULL,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "status" "AdBookingStatus" NOT NULL DEFAULT 'ENQUIRY',
    "repeat_of_id" UUID,
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ad_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_creatives" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "CreativeStatus" NOT NULL DEFAULT 'SUBMITTED',
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "rejection_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_creatives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_placements" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "page_block_id" UUID NOT NULL,
    "placed_by_id" UUID NOT NULL,
    "placed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_invoices" (
    "id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "advertiser_id" UUID NOT NULL,
    "issue_date" DATE NOT NULL,
    "due_date" DATE,
    "supplier_gstin" TEXT,
    "place_of_supply" TEXT,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "discount_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxable_total" DECIMAL(14,2) NOT NULL,
    "cgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "grand_total" DECIMAL(14,2) NOT NULL,
    "amount_paid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "void_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ad_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_invoice_lines" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "booking_id" UUID,
    "description" TEXT NOT NULL,
    "hsn_sac" TEXT,
    "quantity" DECIMAL(10,2) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxable_amount" DECIMAL(14,2) NOT NULL,
    "gst_rate_percent" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "ad_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_payments" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "receipt_number" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "paid_at" TIMESTAMPTZ(3) NOT NULL,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "newspaper_templates" (
    "id" UUID NOT NULL,
    "family_key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "TemplateCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "style_tags" TEXT[],
    "status" "TemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "cloned_from_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "newspaper_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "template_versions" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "version" INTEGER NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "schema_version" INTEGER NOT NULL,
    "spec" JSONB NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "preview_media_id" UUID,
    "change_note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "page_templates" (
    "id" UUID NOT NULL,
    "template_version_id" UUID NOT NULL,
    "page_index" INTEGER NOT NULL,
    "role" "PageRole" NOT NULL,
    "layout" JSONB NOT NULL,
    "preview_media_id" UUID,

    CONSTRAINT "page_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "template_design_references" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "media_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "template_design_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "newspapers" (
    "id" UUID NOT NULL,
    "publication_id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "frequency" "PublicationFrequency" NOT NULL,
    "issue_date" DATE NOT NULL,
    "issue_number" INTEGER NOT NULL,
    "volume_number" INTEGER,
    "title" TEXT,
    "page_count" INTEGER NOT NULL DEFAULT 4,
    "status" "IssueStatus" NOT NULL DEFAULT 'DRAFT',
    "template_version_id" UUID,
    "assigned_editor_id" UUID,
    "assigned_designer_id" UUID,
    "deadline_at" TIMESTAMPTZ(3),
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "newspapers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "newspaper_versions" (
    "id" UUID NOT NULL,
    "newspaper_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT,
    "status_at_snapshot" "IssueStatus" NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "newspaper_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "newspaper_pages" (
    "id" UUID NOT NULL,
    "newspaper_id" UUID NOT NULL,
    "page_number" INTEGER NOT NULL,
    "role" "PageRole" NOT NULL,
    "page_template_id" UUID,
    "width_mm" DOUBLE PRECISION NOT NULL,
    "height_mm" DOUBLE PRECISION NOT NULL,
    "bleed_mm" DOUBLE PRECISION NOT NULL,
    "grid" JSONB NOT NULL,
    "background" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "newspaper_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "page_blocks" (
    "id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "type" "BlockType" NOT NULL,
    "name" TEXT NOT NULL,
    "x_mm" DOUBLE PRECISION NOT NULL,
    "y_mm" DOUBLE PRECISION NOT NULL,
    "width_mm" DOUBLE PRECISION NOT NULL,
    "height_mm" DOUBLE PRECISION NOT NULL,
    "rotation_deg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "z_index" INTEGER NOT NULL DEFAULT 0,
    "is_locked" BOOLEAN NOT NULL DEFAULT false,
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "is_protected" BOOLEAN NOT NULL DEFAULT false,
    "protected_reason" TEXT,
    "style" JSONB NOT NULL,
    "content" JSONB,
    "article_id" UUID,
    "media_id" UUID,
    "next_block_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "page_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "newspaper_assets" (
    "newspaper_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,
    "usage" TEXT NOT NULL,

    CONSTRAINT "newspaper_assets_pkey" PRIMARY KEY ("newspaper_id","media_id")
);

-- CreateTable
CREATE TABLE "article_placements" (
    "id" UUID NOT NULL,
    "newspaper_id" UUID NOT NULL,
    "article_id" UUID NOT NULL,
    "page_block_id" UUID NOT NULL,
    "continuation_order" INTEGER NOT NULL DEFAULT 0,
    "placed_by_id" UUID NOT NULL,
    "placed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "article_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preflight_reports" (
    "id" UUID NOT NULL,
    "newspaper_id" UUID NOT NULL,
    "newspaper_version" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "error_count" INTEGER NOT NULL,
    "warning_count" INTEGER NOT NULL,
    "results" JSONB NOT NULL,
    "printer_profile" TEXT,
    "ran_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "preflight_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "newspaper_exports" (
    "id" UUID NOT NULL,
    "newspaper_id" UUID NOT NULL,
    "newspaper_version" INTEGER NOT NULL,
    "kind" "ExportKind" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "settings" JSONB NOT NULL,
    "preflight_report_id" UUID,
    "media_id" UUID,
    "error_message" TEXT,
    "requested_by_id" UUID NOT NULL,
    "queued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "newspaper_exports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_rules" (
    "id" UUID NOT NULL,
    "rule_key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "ComplianceCategory" NOT NULL,
    "legal_reference" TEXT,
    "source_url" TEXT,
    "effective_date" DATE,
    "last_reviewed_at" TIMESTAMPTZ(3),
    "last_reviewed_by_id" UUID,
    "review_status" "RuleReviewStatus" NOT NULL DEFAULT 'PENDING_LEGAL_REVIEW',
    "version" INTEGER NOT NULL DEFAULT 1,
    "severity" "RuleSeverity" NOT NULL,
    "obligation" "RuleObligation" NOT NULL,
    "subject" "ComplianceSubject" NOT NULL,
    "frequencies" "PublicationFrequency"[],
    "languages" "Language"[],
    "validator_key" TEXT NOT NULL,
    "validator_config" JSONB NOT NULL,
    "remediation" TEXT NOT NULL,
    "requires_human_review" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "compliance_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_rule_versions" (
    "id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "change_note" TEXT,
    "changed_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compliance_rule_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_reports" (
    "id" UUID NOT NULL,
    "subject" "ComplianceSubject" NOT NULL,
    "subject_id" UUID NOT NULL,
    "newspaper_id" UUID,
    "passed" BOOLEAN NOT NULL,
    "blocker_count" INTEGER NOT NULL,
    "error_count" INTEGER NOT NULL,
    "warning_count" INTEGER NOT NULL,
    "results" JSONB NOT NULL,
    "ran_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compliance_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_overrides" (
    "id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "justification" TEXT NOT NULL,
    "authorised_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compliance_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "epaper_archives" (
    "id" UUID NOT NULL,
    "newspaper_id" UUID,
    "publication_id" UUID NOT NULL,
    "edition_id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "frequency" "PublicationFrequency" NOT NULL,
    "issue_date" DATE NOT NULL,
    "issue_number" INTEGER NOT NULL,
    "volume_number" INTEGER,
    "page_count" INTEGER NOT NULL,
    "pdf_media_id" UUID,
    "cover_media_id" UUID,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "file_version" INTEGER NOT NULL DEFAULT 1,
    "published_at" TIMESTAMPTZ(3),
    "published_by_id" UUID,
    "download_count" INTEGER NOT NULL DEFAULT 0,
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "epaper_archives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "epaper_pages" (
    "id" UUID NOT NULL,
    "archive_id" UUID NOT NULL,
    "page_number" INTEGER NOT NULL,
    "image_media_id" UUID,
    "thumb_media_id" UUID,
    "text_content" TEXT,

    CONSTRAINT "epaper_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grievance_requests" (
    "id" UUID NOT NULL,
    "ticket_number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "subject" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "related_url" TEXT,
    "status" "GrievanceStatus" NOT NULL DEFAULT 'RECEIVED',
    "assigned_to_id" UUID,
    "response" TEXT,
    "acknowledged_at" TIMESTAMPTZ(3),
    "responded_at" TIMESTAMPTZ(3),
    "due_by" TIMESTAMPTZ(3),
    "consent_record_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "grievance_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "notice_version" TEXT NOT NULL,
    "subject_email" TEXT,
    "granted" BOOLEAN NOT NULL,
    "ip_hash" TEXT,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMPTZ(3),

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_analytics_daily" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "dimension" TEXT NOT NULL,
    "dimension_key" TEXT NOT NULL,
    "language_scope" TEXT NOT NULL DEFAULT 'all',
    "page_views" INTEGER NOT NULL DEFAULT 0,
    "visitors" INTEGER NOT NULL DEFAULT 0,
    "downloads" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "website_analytics_daily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "permissions_module_idx" ON "permissions"("module");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_refresh_token_hash_key" ON "user_sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_revoked_at_idx" ON "user_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "user_sessions_family_id_idx" ON "user_sessions"("family_id");

-- CreateIndex
CREATE INDEX "mfa_recovery_codes_user_id_idx" ON "mfa_recovery_codes"("user_id");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "publications_slug_key" ON "publications"("slug");

-- CreateIndex
CREATE INDEX "publications_language_is_active_idx" ON "publications"("language", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "publication_profiles_publication_id_key" ON "publication_profiles"("publication_id");

-- CreateIndex
CREATE INDEX "brand_assets_key_is_current_idx" ON "brand_assets"("key", "is_current");

-- CreateIndex
CREATE UNIQUE INDEX "brand_assets_key_version_key" ON "brand_assets"("key", "version");

-- CreateIndex
CREATE INDEX "editions_type_is_active_idx" ON "editions"("type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "editions_publication_id_slug_key" ON "editions"("publication_id", "slug");

-- CreateIndex
CREATE INDEX "publication_schedules_publication_id_is_active_idx" ON "publication_schedules"("publication_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "subcategories_category_id_slug_key" ON "subcategories"("category_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "tags_language_slug_key" ON "tags"("language", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "reporters_user_id_key" ON "reporters"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "reporters_slug_key" ON "reporters"("slug");

-- CreateIndex
CREATE INDEX "articles_status_published_at_idx" ON "articles"("status", "published_at");

-- CreateIndex
CREATE INDEX "articles_language_status_published_at_idx" ON "articles"("language", "status", "published_at");

-- CreateIndex
CREATE INDEX "articles_category_id_published_at_idx" ON "articles"("category_id", "published_at");

-- CreateIndex
CREATE INDEX "articles_reporter_id_idx" ON "articles"("reporter_id");

-- CreateIndex
CREATE INDEX "articles_author_id_status_idx" ON "articles"("author_id", "status");

-- CreateIndex
CREATE INDEX "articles_scheduled_for_idx" ON "articles"("scheduled_for");

-- CreateIndex
CREATE UNIQUE INDEX "articles_language_slug_key" ON "articles"("language", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "article_versions_article_id_version_key" ON "article_versions"("article_id", "version");

-- CreateIndex
CREATE INDEX "article_workflow_events_article_id_created_at_idx" ON "article_workflow_events"("article_id", "created_at");

-- CreateIndex
CREATE INDEX "article_corrections_article_id_idx" ON "article_corrections"("article_id");

-- CreateIndex
CREATE INDEX "article_editions_edition_id_idx" ON "article_editions"("edition_id");

-- CreateIndex
CREATE INDEX "article_tags_tag_id_idx" ON "article_tags"("tag_id");

-- CreateIndex
CREATE UNIQUE INDEX "media_storage_key_key" ON "media"("storage_key");

-- CreateIndex
CREATE INDEX "media_kind_created_at_idx" ON "media"("kind", "created_at");

-- CreateIndex
CREATE INDEX "media_checksum_sha256_idx" ON "media"("checksum_sha256");

-- CreateIndex
CREATE INDEX "videos_status_published_at_idx" ON "videos"("status", "published_at");

-- CreateIndex
CREATE UNIQUE INDEX "videos_language_slug_key" ON "videos"("language", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "job_posts_slug_key" ON "job_posts"("slug");

-- CreateIndex
CREATE INDEX "job_posts_status_application_deadline_idx" ON "job_posts"("status", "application_deadline");

-- CreateIndex
CREATE INDEX "job_applications_job_post_id_status_idx" ON "job_applications"("job_post_id", "status");

-- CreateIndex
CREATE INDEX "job_applications_email_idx" ON "job_applications"("email");

-- CreateIndex
CREATE INDEX "advertisers_company_name_idx" ON "advertisers"("company_name");

-- CreateIndex
CREATE INDEX "advertisers_gstin_idx" ON "advertisers"("gstin");

-- CreateIndex
CREATE INDEX "ad_rate_cards_publication_id_ad_type_is_active_idx" ON "ad_rate_cards"("publication_id", "ad_type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "ad_bookings_booking_number_key" ON "ad_bookings"("booking_number");

-- CreateIndex
CREATE INDEX "ad_bookings_advertiser_id_created_at_idx" ON "ad_bookings"("advertiser_id", "created_at");

-- CreateIndex
CREATE INDEX "ad_bookings_publish_date_edition_id_idx" ON "ad_bookings"("publish_date", "edition_id");

-- CreateIndex
CREATE INDEX "ad_bookings_status_idx" ON "ad_bookings"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ad_creatives_booking_id_version_key" ON "ad_creatives"("booking_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ad_placements_page_block_id_key" ON "ad_placements"("page_block_id");

-- CreateIndex
CREATE INDEX "ad_placements_booking_id_idx" ON "ad_placements"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "ad_invoices_invoice_number_key" ON "ad_invoices"("invoice_number");

-- CreateIndex
CREATE INDEX "ad_invoices_advertiser_id_issue_date_idx" ON "ad_invoices"("advertiser_id", "issue_date");

-- CreateIndex
CREATE INDEX "ad_invoices_status_due_date_idx" ON "ad_invoices"("status", "due_date");

-- CreateIndex
CREATE INDEX "ad_invoice_lines_invoice_id_idx" ON "ad_invoice_lines"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "ad_payments_receipt_number_key" ON "ad_payments"("receipt_number");

-- CreateIndex
CREATE INDEX "ad_payments_invoice_id_idx" ON "ad_payments"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "newspaper_templates_family_key_key" ON "newspaper_templates"("family_key");

-- CreateIndex
CREATE INDEX "newspaper_templates_category_status_idx" ON "newspaper_templates"("category", "status");

-- CreateIndex
CREATE INDEX "template_versions_template_id_language_is_current_idx" ON "template_versions"("template_id", "language", "is_current");

-- CreateIndex
CREATE INDEX "template_versions_fingerprint_idx" ON "template_versions"("fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "template_versions_template_id_language_version_key" ON "template_versions"("template_id", "language", "version");

-- CreateIndex
CREATE UNIQUE INDEX "page_templates_template_version_id_page_index_key" ON "page_templates"("template_version_id", "page_index");

-- CreateIndex
CREATE INDEX "newspapers_edition_id_issue_date_idx" ON "newspapers"("edition_id", "issue_date");

-- CreateIndex
CREATE INDEX "newspapers_status_deadline_at_idx" ON "newspapers"("status", "deadline_at");

-- CreateIndex
CREATE INDEX "newspapers_language_issue_date_idx" ON "newspapers"("language", "issue_date");

-- CreateIndex
CREATE UNIQUE INDEX "newspapers_edition_id_issue_number_key" ON "newspapers"("edition_id", "issue_number");

-- CreateIndex
CREATE UNIQUE INDEX "newspaper_versions_newspaper_id_version_key" ON "newspaper_versions"("newspaper_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "newspaper_pages_newspaper_id_page_number_key" ON "newspaper_pages"("newspaper_id", "page_number");

-- CreateIndex
CREATE UNIQUE INDEX "page_blocks_next_block_id_key" ON "page_blocks"("next_block_id");

-- CreateIndex
CREATE INDEX "page_blocks_page_id_z_index_idx" ON "page_blocks"("page_id", "z_index");

-- CreateIndex
CREATE INDEX "page_blocks_article_id_idx" ON "page_blocks"("article_id");

-- CreateIndex
CREATE INDEX "article_placements_article_id_idx" ON "article_placements"("article_id");

-- CreateIndex
CREATE UNIQUE INDEX "article_placements_newspaper_id_article_id_page_block_id_key" ON "article_placements"("newspaper_id", "article_id", "page_block_id");

-- CreateIndex
CREATE INDEX "preflight_reports_newspaper_id_created_at_idx" ON "preflight_reports"("newspaper_id", "created_at");

-- CreateIndex
CREATE INDEX "newspaper_exports_newspaper_id_kind_queued_at_idx" ON "newspaper_exports"("newspaper_id", "kind", "queued_at");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_rules_rule_key_key" ON "compliance_rules"("rule_key");

-- CreateIndex
CREATE INDEX "compliance_rules_subject_is_active_idx" ON "compliance_rules"("subject", "is_active");

-- CreateIndex
CREATE INDEX "compliance_rules_category_idx" ON "compliance_rules"("category");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_rule_versions_rule_id_version_key" ON "compliance_rule_versions"("rule_id", "version");

-- CreateIndex
CREATE INDEX "compliance_reports_subject_subject_id_created_at_idx" ON "compliance_reports"("subject", "subject_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_overrides_report_id_rule_id_key" ON "compliance_overrides"("report_id", "rule_id");

-- CreateIndex
CREATE UNIQUE INDEX "epaper_archives_newspaper_id_key" ON "epaper_archives"("newspaper_id");

-- CreateIndex
CREATE INDEX "epaper_archives_language_issue_date_idx" ON "epaper_archives"("language", "issue_date");

-- CreateIndex
CREATE INDEX "epaper_archives_edition_id_issue_date_idx" ON "epaper_archives"("edition_id", "issue_date");

-- CreateIndex
CREATE INDEX "epaper_archives_status_issue_date_idx" ON "epaper_archives"("status", "issue_date");

-- CreateIndex
CREATE UNIQUE INDEX "epaper_archives_edition_id_issue_number_key" ON "epaper_archives"("edition_id", "issue_number");

-- CreateIndex
CREATE UNIQUE INDEX "epaper_pages_archive_id_page_number_key" ON "epaper_pages"("archive_id", "page_number");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "grievance_requests_ticket_number_key" ON "grievance_requests"("ticket_number");

-- CreateIndex
CREATE INDEX "grievance_requests_status_due_by_idx" ON "grievance_requests"("status", "due_by");

-- CreateIndex
CREATE INDEX "consent_records_subject_email_idx" ON "consent_records"("subject_email");

-- CreateIndex
CREATE INDEX "website_analytics_daily_dimension_date_idx" ON "website_analytics_daily"("dimension", "date");

-- CreateIndex
CREATE UNIQUE INDEX "website_analytics_daily_date_dimension_dimension_key_langua_key" ON "website_analytics_daily"("date", "dimension", "dimension_key", "language_scope");

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication_profiles" ADD CONSTRAINT "publication_profiles_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editions" ADD CONSTRAINT "editions_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication_schedules" ADD CONSTRAINT "publication_schedules_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication_schedules" ADD CONSTRAINT "publication_schedules_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "editions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_translations" ADD CONSTRAINT "category_translations_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subcategories" ADD CONSTRAINT "subcategories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subcategory_translations" ADD CONSTRAINT "subcategory_translations_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "subcategories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reporters" ADD CONSTRAINT "reporters_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_story_group_id_fkey" FOREIGN KEY ("story_group_id") REFERENCES "story_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_featured_media_id_fkey" FOREIGN KEY ("featured_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "reporters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_editor_id_fkey" FOREIGN KEY ("editor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "subcategories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_versions" ADD CONSTRAINT "article_versions_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_workflow_events" ADD CONSTRAINT "article_workflow_events_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_corrections" ADD CONSTRAINT "article_corrections_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_editions" ADD CONSTRAINT "article_editions_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_editions" ADD CONSTRAINT "article_editions_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "editions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_tags" ADD CONSTRAINT "article_tags_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_tags" ADD CONSTRAINT "article_tags_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "related_articles" ADD CONSTRAINT "related_articles_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "related_articles" ADD CONSTRAINT "related_articles_related_id_fkey" FOREIGN KEY ("related_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "videos" ADD CONSTRAINT "videos_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "videos" ADD CONSTRAINT "videos_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_job_post_id_fkey" FOREIGN KEY ("job_post_id") REFERENCES "job_posts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_resume_media_id_fkey" FOREIGN KEY ("resume_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_consent_record_id_fkey" FOREIGN KEY ("consent_record_id") REFERENCES "consent_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_rate_cards" ADD CONSTRAINT "ad_rate_cards_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_rate_cards" ADD CONSTRAINT "ad_rate_cards_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "editions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_bookings" ADD CONSTRAINT "ad_bookings_advertiser_id_fkey" FOREIGN KEY ("advertiser_id") REFERENCES "advertisers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_bookings" ADD CONSTRAINT "ad_bookings_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_bookings" ADD CONSTRAINT "ad_bookings_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "editions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_bookings" ADD CONSTRAINT "ad_bookings_repeat_of_id_fkey" FOREIGN KEY ("repeat_of_id") REFERENCES "ad_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_creatives" ADD CONSTRAINT "ad_creatives_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "ad_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_creatives" ADD CONSTRAINT "ad_creatives_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_placements" ADD CONSTRAINT "ad_placements_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "ad_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_placements" ADD CONSTRAINT "ad_placements_page_block_id_fkey" FOREIGN KEY ("page_block_id") REFERENCES "page_blocks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_invoices" ADD CONSTRAINT "ad_invoices_advertiser_id_fkey" FOREIGN KEY ("advertiser_id") REFERENCES "advertisers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_invoice_lines" ADD CONSTRAINT "ad_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "ad_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_invoice_lines" ADD CONSTRAINT "ad_invoice_lines_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "ad_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_payments" ADD CONSTRAINT "ad_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "ad_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspaper_templates" ADD CONSTRAINT "newspaper_templates_cloned_from_id_fkey" FOREIGN KEY ("cloned_from_id") REFERENCES "newspaper_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "template_versions" ADD CONSTRAINT "template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "newspaper_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "template_versions" ADD CONSTRAINT "template_versions_preview_media_id_fkey" FOREIGN KEY ("preview_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_templates" ADD CONSTRAINT "page_templates_template_version_id_fkey" FOREIGN KEY ("template_version_id") REFERENCES "template_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "template_design_references" ADD CONSTRAINT "template_design_references_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "newspaper_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "template_design_references" ADD CONSTRAINT "template_design_references_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspapers" ADD CONSTRAINT "newspapers_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspapers" ADD CONSTRAINT "newspapers_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "editions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspapers" ADD CONSTRAINT "newspapers_template_version_id_fkey" FOREIGN KEY ("template_version_id") REFERENCES "template_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspapers" ADD CONSTRAINT "newspapers_assigned_editor_id_fkey" FOREIGN KEY ("assigned_editor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspapers" ADD CONSTRAINT "newspapers_assigned_designer_id_fkey" FOREIGN KEY ("assigned_designer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspaper_versions" ADD CONSTRAINT "newspaper_versions_newspaper_id_fkey" FOREIGN KEY ("newspaper_id") REFERENCES "newspapers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspaper_pages" ADD CONSTRAINT "newspaper_pages_newspaper_id_fkey" FOREIGN KEY ("newspaper_id") REFERENCES "newspapers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspaper_pages" ADD CONSTRAINT "newspaper_pages_page_template_id_fkey" FOREIGN KEY ("page_template_id") REFERENCES "page_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_blocks" ADD CONSTRAINT "page_blocks_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "newspaper_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_blocks" ADD CONSTRAINT "page_blocks_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_blocks" ADD CONSTRAINT "page_blocks_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_blocks" ADD CONSTRAINT "page_blocks_next_block_id_fkey" FOREIGN KEY ("next_block_id") REFERENCES "page_blocks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspaper_assets" ADD CONSTRAINT "newspaper_assets_newspaper_id_fkey" FOREIGN KEY ("newspaper_id") REFERENCES "newspapers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspaper_assets" ADD CONSTRAINT "newspaper_assets_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_placements" ADD CONSTRAINT "article_placements_newspaper_id_fkey" FOREIGN KEY ("newspaper_id") REFERENCES "newspapers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_placements" ADD CONSTRAINT "article_placements_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "article_placements" ADD CONSTRAINT "article_placements_page_block_id_fkey" FOREIGN KEY ("page_block_id") REFERENCES "page_blocks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preflight_reports" ADD CONSTRAINT "preflight_reports_newspaper_id_fkey" FOREIGN KEY ("newspaper_id") REFERENCES "newspapers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspaper_exports" ADD CONSTRAINT "newspaper_exports_newspaper_id_fkey" FOREIGN KEY ("newspaper_id") REFERENCES "newspapers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspaper_exports" ADD CONSTRAINT "newspaper_exports_preflight_report_id_fkey" FOREIGN KEY ("preflight_report_id") REFERENCES "preflight_reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newspaper_exports" ADD CONSTRAINT "newspaper_exports_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_rule_versions" ADD CONSTRAINT "compliance_rule_versions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "compliance_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_reports" ADD CONSTRAINT "compliance_reports_newspaper_id_fkey" FOREIGN KEY ("newspaper_id") REFERENCES "newspapers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_overrides" ADD CONSTRAINT "compliance_overrides_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "compliance_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_overrides" ADD CONSTRAINT "compliance_overrides_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "compliance_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "epaper_archives" ADD CONSTRAINT "epaper_archives_newspaper_id_fkey" FOREIGN KEY ("newspaper_id") REFERENCES "newspapers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "epaper_archives" ADD CONSTRAINT "epaper_archives_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "publications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "epaper_archives" ADD CONSTRAINT "epaper_archives_edition_id_fkey" FOREIGN KEY ("edition_id") REFERENCES "editions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "epaper_archives" ADD CONSTRAINT "epaper_archives_pdf_media_id_fkey" FOREIGN KEY ("pdf_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "epaper_archives" ADD CONSTRAINT "epaper_archives_cover_media_id_fkey" FOREIGN KEY ("cover_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "epaper_pages" ADD CONSTRAINT "epaper_pages_archive_id_fkey" FOREIGN KEY ("archive_id") REFERENCES "epaper_archives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "epaper_pages" ADD CONSTRAINT "epaper_pages_image_media_id_fkey" FOREIGN KEY ("image_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "epaper_pages" ADD CONSTRAINT "epaper_pages_thumb_media_id_fkey" FOREIGN KEY ("thumb_media_id") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_requests" ADD CONSTRAINT "grievance_requests_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grievance_requests" ADD CONSTRAINT "grievance_requests_consent_record_id_fkey" FOREIGN KEY ("consent_record_id") REFERENCES "consent_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

