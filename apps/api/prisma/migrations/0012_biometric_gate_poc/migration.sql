-- Safe, backward-compatible migration for Software-Only Biometric Fingerprint Gate POC
-- Disabled by default (biometric_access_enabled = false) so all existing tenants remain unaffected.
-- Stores ONLY opaque device_user_id mappings; zero raw fingerprint images or biometric templates.

ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "biometric_access_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "biometric_early_entry_minutes" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS "biometric_entry_cutoff_mode" VARCHAR(30) NOT NULL DEFAULT 'SHIFT_END',
  ADD COLUMN IF NOT EXISTS "biometric_entry_cutoff_minutes" INTEGER,
  ADD COLUMN IF NOT EXISTS "biometric_duplicate_cooldown_seconds" INTEGER NOT NULL DEFAULT 60;

CREATE TABLE IF NOT EXISTS "biometric_devices" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "device_code" VARCHAR(60) NOT NULL,
  "mode" VARCHAR(20) NOT NULL DEFAULT 'VIRTUAL_POC',
  "direction" VARCHAR(20) NOT NULL DEFAULT 'ENTRY',
  "api_key_hash" VARCHAR(128) NOT NULL,
  "api_key_prefix" VARCHAR(20) NOT NULL,
  "hmac_secret_enc" TEXT NOT NULL,
  "require_entry_confirmation" BOOLEAN NOT NULL DEFAULT true,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "last_heartbeat_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "biometric_devices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "biometric_devices_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "biometric_devices_tenant_id_device_code_key"
  ON "biometric_devices" ("tenant_id", "device_code");
CREATE UNIQUE INDEX IF NOT EXISTS "biometric_devices_api_key_hash_key"
  ON "biometric_devices" ("api_key_hash");
CREATE INDEX IF NOT EXISTS "biometric_devices_tenant_id_is_active_idx"
  ON "biometric_devices" ("tenant_id", "is_active");

CREATE TABLE IF NOT EXISTS "student_biometric_identities" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "device_id" UUID,
  "device_user_id" VARCHAR(60) NOT NULL,
  "finger_label" VARCHAR(40) NOT NULL DEFAULT 'Right Index',
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_biometric_identities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_biometric_identities_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "student_biometric_identities_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "student_biometric_identities_device_id_fkey"
    FOREIGN KEY ("device_id") REFERENCES "biometric_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_biometric_identities_tenant_id_device_user_id_key"
  ON "student_biometric_identities" ("tenant_id", "device_user_id");
CREATE INDEX IF NOT EXISTS "student_biometric_identities_tenant_id_student_id_idx"
  ON "student_biometric_identities" ("tenant_id", "student_id");

CREATE TABLE IF NOT EXISTS "door_access_commands" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "device_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "shift_id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "session_date" DATE NOT NULL,
  "command_type" VARCHAR(30) NOT NULL DEFAULT 'UNLOCK_DOOR',
  "unlock_duration_ms" INTEGER NOT NULL DEFAULT 4000,
  "status" VARCHAR(30) NOT NULL DEFAULT 'ISSUED',
  "is_simulated" BOOLEAN NOT NULL DEFAULT true,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "confirmed_at" TIMESTAMP(3),
  "attendance_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "door_access_commands_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "door_access_commands_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "door_access_commands_device_id_fkey"
    FOREIGN KEY ("device_id") REFERENCES "biometric_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "door_access_commands_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "door_access_commands_tenant_id_status_idx"
  ON "door_access_commands" ("tenant_id", "status");
CREATE INDEX IF NOT EXISTS "door_access_commands_tenant_id_student_id_shift_id_idx"
  ON "door_access_commands" ("tenant_id", "student_id", "shift_id");

CREATE TABLE IF NOT EXISTS "access_gate_events" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "device_id" UUID,
  "student_id" UUID,
  "device_user_id" VARCHAR(60) NOT NULL,
  "shift_id" UUID,
  "booking_id" UUID,
  "admission_id" UUID,
  "command_id" UUID,
  "attendance_id" UUID,
  "direction" VARCHAR(20) NOT NULL DEFAULT 'ENTRY',
  "decision" VARCHAR(20) NOT NULL,
  "reason_code" VARCHAR(50) NOT NULL,
  "reason_message" VARCHAR(255) NOT NULL,
  "evaluated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "local_date" VARCHAR(10) NOT NULL,
  "local_time" VARCHAR(5) NOT NULL,
  "entry_confirmed" BOOLEAN NOT NULL DEFAULT false,
  "entry_confirmed_at" TIMESTAMP(3),
  "is_simulated" BOOLEAN NOT NULL DEFAULT true,
  "idempotency_key" VARCHAR(128),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "access_gate_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "access_gate_events_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "access_gate_events_device_id_fkey"
    FOREIGN KEY ("device_id") REFERENCES "biometric_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "access_gate_events_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "access_gate_events_idempotency_key_key"
  ON "access_gate_events" ("idempotency_key");
CREATE INDEX IF NOT EXISTS "access_gate_events_tenant_id_created_at_idx"
  ON "access_gate_events" ("tenant_id", "created_at");
CREATE INDEX IF NOT EXISTS "access_gate_events_tenant_id_decision_idx"
  ON "access_gate_events" ("tenant_id", "decision");

-- PostgreSQL Row-Level Security matching strict tenant isolation
ALTER TABLE "biometric_devices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "biometric_devices" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "biometric_devices_tenant_isolation" ON "biometric_devices";
CREATE POLICY "biometric_devices_tenant_isolation" ON "biometric_devices"
  USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
  WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());

ALTER TABLE "student_biometric_identities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "student_biometric_identities" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "student_biometric_identities_tenant_isolation" ON "student_biometric_identities";
CREATE POLICY "student_biometric_identities_tenant_isolation" ON "student_biometric_identities"
  USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
  WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());

ALTER TABLE "door_access_commands" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "door_access_commands" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "door_access_commands_tenant_isolation" ON "door_access_commands";
CREATE POLICY "door_access_commands_tenant_isolation" ON "door_access_commands"
  USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
  WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());

ALTER TABLE "access_gate_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "access_gate_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "access_gate_events_tenant_isolation" ON "access_gate_events";
CREATE POLICY "access_gate_events_tenant_isolation" ON "access_gate_events"
  USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
  WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());
