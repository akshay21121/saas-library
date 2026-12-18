-- Safe, additive migration for Smart Gate 12-hour Kiosk Owner Session & Server-Side 8-Digit PIN
-- Preserves all existing AuthSession, LibrarySetting, Student, Attendance, Face Profile, and Fingerprint records.

ALTER TABLE "auth_sessions"
  ADD COLUMN IF NOT EXISTS "absolute_expires_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "session_scope" VARCHAR(30) NOT NULL DEFAULT 'PORTAL',
  ADD COLUMN IF NOT EXISTS "kiosk_device_id" UUID;

ALTER TABLE "library_settings"
  ADD COLUMN IF NOT EXISTS "gate_kiosk_pin_hash" TEXT,
  ADD COLUMN IF NOT EXISTS "gate_kiosk_pin_updated_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "gate_kiosk_pin_failed_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "gate_kiosk_pin_locked_until" TIMESTAMP(3);
