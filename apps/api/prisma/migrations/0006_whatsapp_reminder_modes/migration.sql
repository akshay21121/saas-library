-- Add per-tenant WhatsApp Fee Reminder Mode & Automatic Schedule support (safe, backward-compatible)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WhatsappReminderMode') THEN
    CREATE TYPE "WhatsappReminderMode" AS ENUM ('MANUAL', 'AUTOMATIC');
  END IF;
END $$;

ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "whatsapp_reminder_mode" "WhatsappReminderMode" NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN IF NOT EXISTS "whatsapp_manual_number" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "whatsapp_template_name" VARCHAR(120) NOT NULL DEFAULT 'fee_due_reminder',
  ADD COLUMN IF NOT EXISTS "whatsapp_schedule" JSONB NOT NULL DEFAULT '{"beforeDueEnabled":true,"beforeDueDays":3,"onDueEnabled":true,"afterDueEnabled":true,"afterDueDays":3}'::jsonb;

-- Preserve automated behavior for existing libraries that already configured Meta WhatsApp Cloud API
UPDATE "library_settings"
SET "whatsapp_reminder_mode" = 'AUTOMATIC'::"WhatsappReminderMode"
WHERE "whatsapp_enabled" = true
  AND "whatsapp_phone_id" IS NOT NULL
  AND BTRIM("whatsapp_phone_id") <> '';

ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "whatsapp_opt_in" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "whatsapp_logs"
  ADD COLUMN IF NOT EXISTS "invoice_id" UUID,
  ADD COLUMN IF NOT EXISTS "event_type" VARCHAR(40);

CREATE INDEX IF NOT EXISTS "whatsapp_logs_tenant_id_invoice_id_idx"
  ON "whatsapp_logs" ("tenant_id", "invoice_id");
