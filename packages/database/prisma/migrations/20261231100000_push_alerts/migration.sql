-- Breaking-news browser alerts: readers who tapped "Allow", and the alerts the desk sent. Additive only.
CREATE TABLE "push_subscriptions" (
  "id" UUID NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "language" "Language" NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_sent_at" TIMESTAMPTZ(3),
  CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_language_idx" ON "push_subscriptions"("language");

CREATE TABLE "push_alerts" (
  "id" UUID NOT NULL,
  "article_id" UUID,
  "language" "Language" NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "sent_by_id" UUID,
  "recipients" INTEGER NOT NULL DEFAULT 0,
  "delivered" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "push_alerts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "push_alerts_article_id_idx" ON "push_alerts"("article_id");
ALTER TABLE "push_alerts" ADD CONSTRAINT "push_alerts_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
