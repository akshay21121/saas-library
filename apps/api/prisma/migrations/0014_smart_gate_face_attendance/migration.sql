-- Safe, additive migration for Phase 2A Smart Gate Face Auto-Attendance (Opt-In, Safe Mode)
-- Keeps gate_face_auto_attendance_enabled = false by default across all tenants.
-- Preserves all existing student, attendance, fingerprint POC, and face profile records.

ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "gate_face_auto_attendance_enabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "access_gate_events"
  ADD COLUMN IF NOT EXISTS "attendance_action" VARCHAR(32);
