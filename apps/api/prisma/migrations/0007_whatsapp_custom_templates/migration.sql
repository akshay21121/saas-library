-- Add per-tenant custom WhatsApp fee reminder template & Meta approval fields
ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "whatsapp_template_approved" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "whatsapp_custom_message" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsapp_pending_meta_template_name" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "whatsapp_meta_template_status" VARCHAR(30) NOT NULL DEFAULT 'APPROVED';
