-- Safe, backward-compatible migration for Admission Welcome and Payment Receipt WhatsApp templates
-- All automatic send flags & Meta template approvals default to false so existing tenants are unaffected.

ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "whatsapp_welcome_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "whatsapp_welcome_message" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsapp_welcome_auto_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "whatsapp_welcome_template_name" VARCHAR(120) NOT NULL DEFAULT 'admission_welcome',
  ADD COLUMN IF NOT EXISTS "whatsapp_welcome_template_approved" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "whatsapp_receipt_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "whatsapp_receipt_message" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsapp_receipt_auto_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "whatsapp_receipt_template_name" VARCHAR(120) NOT NULL DEFAULT 'payment_receipt',
  ADD COLUMN IF NOT EXISTS "whatsapp_receipt_template_approved" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "whatsapp_logs"
  ADD COLUMN IF NOT EXISTS "payment_id" UUID;

CREATE INDEX IF NOT EXISTS "whatsapp_logs_tenant_id_payment_id_idx"
  ON "whatsapp_logs" ("tenant_id", "payment_id");
