-- Safe, additive migration for Phase 1 Face-First Virtual Smart Gate POC
-- Preserves all existing fingerprint POC tables/data, students, and attendance records.
-- Face Gate access remains DISABLED by default (gate_face_enabled = false).

ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "gate_face_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "gate_face_threshold" DOUBLE PRECISION NOT NULL DEFAULT 0.42,
  ADD COLUMN IF NOT EXISTS "gate_face_margin_gap" DOUBLE PRECISION NOT NULL DEFAULT 0.08,
  ADD COLUMN IF NOT EXISTS "gate_face_liveness_required" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "gate_face_retention_days" INTEGER NOT NULL DEFAULT 30;

ALTER TABLE "biometric_devices"
  ADD COLUMN IF NOT EXISTS "device_role" VARCHAR(30) NOT NULL DEFAULT 'GATEWAY',
  ADD COLUMN IF NOT EXISTS "pairing_code_hash" VARCHAR(128),
  ADD COLUMN IF NOT EXISTS "pairing_expires_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "paired_at" TIMESTAMP(3);

ALTER TABLE "access_gate_events"
  ADD COLUMN IF NOT EXISTS "credential_type" VARCHAR(30) NOT NULL DEFAULT 'FINGERPRINT_ID',
  ADD COLUMN IF NOT EXISTS "is_virtual_gate" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "match_confidence" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "second_best_confidence" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "model_version" VARCHAR(60),
  ADD COLUMN IF NOT EXISTS "liveness_passed" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "challenge_id" UUID,
  ADD COLUMN IF NOT EXISTS "simulated_attendance_status" VARCHAR(40);

CREATE TABLE IF NOT EXISTS "student_face_profiles" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "model_version" VARCHAR(60) NOT NULL,
  "preprocess_version" VARCHAR(60) NOT NULL,
  "embedding_dim" INTEGER NOT NULL DEFAULT 128,
  "embedding_enc" TEXT NOT NULL,
  "sample_count" INTEGER NOT NULL DEFAULT 3,
  "quality_score" DOUBLE PRECISION NOT NULL DEFAULT 0.9,
  "consent_given_at" TIMESTAMP(3) NOT NULL,
  "consent_text_version" VARCHAR(40) NOT NULL,
  "consent_recorded_by_id" UUID,
  "revoked_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_face_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_face_profiles_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "student_face_profiles_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_face_profiles_tenant_id_student_id_key"
  ON "student_face_profiles" ("tenant_id", "student_id");
CREATE INDEX IF NOT EXISTS "student_face_profiles_tenant_id_status_idx"
  ON "student_face_profiles" ("tenant_id", "status");

CREATE TABLE IF NOT EXISTS "gate_liveness_challenges" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "device_id" UUID NOT NULL,
  "challenge_sequence" JSONB NOT NULL,
  "nonce_hash" VARCHAR(128) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ISSUED',
  "expires_at" TIMESTAMP(3) NOT NULL,
  "used_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gate_liveness_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "gate_liveness_challenges_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "gate_liveness_challenges_device_id_fkey"
    FOREIGN KEY ("device_id") REFERENCES "biometric_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "gate_liveness_challenges_tenant_id_device_id_status_idx"
  ON "gate_liveness_challenges" ("tenant_id", "device_id", "status");

-- Strict PostgreSQL Row-Level Security matching Phase 2 tenant isolation
ALTER TABLE "student_face_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "student_face_profiles" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "student_face_profiles_tenant_isolation" ON "student_face_profiles";
CREATE POLICY "student_face_profiles_tenant_isolation" ON "student_face_profiles"
  USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
  WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());

ALTER TABLE "gate_liveness_challenges" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gate_liveness_challenges" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "gate_liveness_challenges_tenant_isolation" ON "gate_liveness_challenges";
CREATE POLICY "gate_liveness_challenges_tenant_isolation" ON "gate_liveness_challenges"
  USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
  WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());
