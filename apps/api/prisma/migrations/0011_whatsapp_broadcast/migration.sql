-- Safe, backward-compatible migration for Bulk WhatsApp Broadcast & Shift-Wise Announcements
-- Automatic Broadcast remains disabled (false) until explicitly authorized by Super Admin.

ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "whatsapp_broadcast_auto_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "whatsapp_broadcast_template_name" VARCHAR(120) NOT NULL DEFAULT 'library_announcement',
  ADD COLUMN IF NOT EXISTS "whatsapp_broadcast_template_approved" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "whatsapp_logs"
  ADD COLUMN IF NOT EXISTS "broadcast_recipient_id" UUID;

CREATE INDEX IF NOT EXISTS "whatsapp_logs_broadcast_recipient_id_idx"
  ON "whatsapp_logs" ("broadcast_recipient_id");

CREATE TABLE IF NOT EXISTS "whatsapp_broadcasts" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "created_by_id" UUID,
  "created_by_name" VARCHAR(120) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "message" TEXT NOT NULL,
  "audience_mode" VARCHAR(30) NOT NULL,
  "target_shift_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "target_audience_label" VARCHAR(255) NOT NULL,
  "whatsapp_mode" "WhatsappReminderMode" NOT NULL DEFAULT 'MANUAL',
  "status" VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
  "total_matched" INTEGER NOT NULL DEFAULT 0,
  "eligible_count" INTEGER NOT NULL DEFAULT 0,
  "excluded_count" INTEGER NOT NULL DEFAULT 0,
  "sent_count" INTEGER NOT NULL DEFAULT 0,
  "delivered_count" INTEGER NOT NULL DEFAULT 0,
  "read_count" INTEGER NOT NULL DEFAULT 0,
  "failed_count" INTEGER NOT NULL DEFAULT 0,
  "manual_opened_count" INTEGER NOT NULL DEFAULT 0,
  "publish_to_website" BOOLEAN NOT NULL DEFAULT false,
  "website_announcement_id" UUID,
  "started_at" TIMESTAMP(3),
  "completed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "whatsapp_broadcasts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "whatsapp_broadcasts_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "whatsapp_broadcasts_tenant_id_created_at_idx"
  ON "whatsapp_broadcasts" ("tenant_id", "created_at");
CREATE INDEX IF NOT EXISTS "whatsapp_broadcasts_tenant_id_status_idx"
  ON "whatsapp_broadcasts" ("tenant_id", "status");

CREATE TABLE IF NOT EXISTS "whatsapp_broadcast_recipients" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "broadcast_id" UUID NOT NULL,
  "student_id" UUID,
  "student_name" VARCHAR(140) NOT NULL,
  "student_mobile" VARCHAR(30) NOT NULL,
  "shift_summary" VARCHAR(200),
  "rendered_message" TEXT NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  "whatsapp_log_id" UUID,
  "wamid" VARCHAR(160),
  "idempotency_key" VARCHAR(128) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "error_message" TEXT,
  "opened_at" TIMESTAMP(3),
  "sent_at" TIMESTAMP(3),
  "delivered_at" TIMESTAMP(3),
  "read_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "whatsapp_broadcast_recipients_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "whatsapp_broadcast_recipients_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "whatsapp_broadcast_recipients_broadcast_id_fkey"
    FOREIGN KEY ("broadcast_id") REFERENCES "whatsapp_broadcasts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_broadcast_recipients_idempotency_key_key"
  ON "whatsapp_broadcast_recipients" ("idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_broadcast_recipients_broadcast_id_student_id_key"
  ON "whatsapp_broadcast_recipients" ("broadcast_id", "student_id");
CREATE INDEX IF NOT EXISTS "whatsapp_broadcast_recipients_tenant_id_broadcast_id_status_idx"
  ON "whatsapp_broadcast_recipients" ("tenant_id", "broadcast_id", "status");
CREATE INDEX IF NOT EXISTS "whatsapp_broadcast_recipients_wamid_idx"
  ON "whatsapp_broadcast_recipients" ("wamid");

-- PostgreSQL Row-Level Security (RLS) matching Phase 2 strict tenant isolation
ALTER TABLE "whatsapp_broadcasts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "whatsapp_broadcasts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "whatsapp_broadcasts_tenant_isolation" ON "whatsapp_broadcasts";
CREATE POLICY "whatsapp_broadcasts_tenant_isolation" ON "whatsapp_broadcasts"
  USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
  WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());

ALTER TABLE "whatsapp_broadcast_recipients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "whatsapp_broadcast_recipients" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "whatsapp_broadcast_recipients_tenant_isolation" ON "whatsapp_broadcast_recipients";
CREATE POLICY "whatsapp_broadcast_recipients_tenant_isolation" ON "whatsapp_broadcast_recipients"
  USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
  WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());
