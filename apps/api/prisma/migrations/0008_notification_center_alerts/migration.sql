-- Safe, backward-compatible migration for Advanced Notification Center & Multi-Channel Alert Tracking

ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "student_email_notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "membership_expiry_schedule" JSONB NOT NULL DEFAULT '{"before7Enabled":true,"before3Enabled":true,"before1Enabled":true,"onExpiryEnabled":true,"afterExpiryEnabled":true,"afterExpiryDays":3}';

ALTER TABLE "email_logs"
  ADD COLUMN IF NOT EXISTS "student_id" UUID,
  ADD COLUMN IF NOT EXISTS "invoice_id" UUID,
  ADD COLUMN IF NOT EXISTS "admission_id" UUID,
  ADD COLUMN IF NOT EXISTS "subscription_id" UUID,
  ADD COLUMN IF NOT EXISTS "notification_id" UUID,
  ADD COLUMN IF NOT EXISTS "event_type" VARCHAR(60),
  ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(180),
  ADD COLUMN IF NOT EXISTS "channel_status" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "delivered_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX IF NOT EXISTS "email_logs_idempotency_key_key" ON "email_logs"("idempotency_key");
CREATE INDEX IF NOT EXISTS "email_logs_tenant_id_status_idx" ON "email_logs"("tenant_id", "status");
CREATE INDEX IF NOT EXISTS "email_logs_notification_id_idx" ON "email_logs"("notification_id");

ALTER TABLE "whatsapp_logs"
  ADD COLUMN IF NOT EXISTS "admission_id" UUID,
  ADD COLUMN IF NOT EXISTS "notification_id" UUID,
  ADD COLUMN IF NOT EXISTS "channel_status" VARCHAR(40);

CREATE INDEX IF NOT EXISTS "whatsapp_logs_notification_id_idx" ON "whatsapp_logs"("notification_id");

ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "student_id" UUID,
  ADD COLUMN IF NOT EXISTS "invoice_id" UUID,
  ADD COLUMN IF NOT EXISTS "admission_id" UUID,
  ADD COLUMN IF NOT EXISTS "subscription_id" UUID,
  ADD COLUMN IF NOT EXISTS "category" VARCHAR(40) NOT NULL DEFAULT 'SYSTEM',
  ADD COLUMN IF NOT EXISTS "event_type" VARCHAR(60),
  ADD COLUMN IF NOT EXISTS "dedupe_key" VARCHAR(180),
  ADD COLUMN IF NOT EXISTS "action_path" VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "whatsapp_status" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "email_status" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "metadata" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "notifications"
  ALTER COLUMN "title" TYPE VARCHAR(200);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notifications_student_id_fkey'
  ) THEN
    ALTER TABLE "notifications"
      ADD CONSTRAINT "notifications_student_id_fkey"
      FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "notifications_dedupe_key_key" ON "notifications"("dedupe_key");
CREATE INDEX IF NOT EXISTS "notifications_tenant_id_category_idx" ON "notifications"("tenant_id", "category");
