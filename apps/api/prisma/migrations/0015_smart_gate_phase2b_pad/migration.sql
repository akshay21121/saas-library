-- Safe, additive migration for Phase 2B Smart Gate Passive Anti-Spoofing (PAD)
-- Keeps gate_face_pad_mode = 'OFF' by default across all existing and new tenants.
-- Never touches existing Attendance, Student, Fingerprint POC, or StudentFaceProfile records.

ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "gate_face_pad_mode" VARCHAR(20) NOT NULL DEFAULT 'OFF',
  ADD COLUMN IF NOT EXISTS "gate_face_pad_threshold" DOUBLE PRECISION NOT NULL DEFAULT 0.70;

ALTER TABLE "access_gate_events"
  ADD COLUMN IF NOT EXISTS "pad_mode" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "pad_decision" VARCHAR(24),
  ADD COLUMN IF NOT EXISTS "pad_score" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "pad_model_version" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "pad_latency_ms" INTEGER,
  ADD COLUMN IF NOT EXISTS "pad_reason_code" VARCHAR(50);
