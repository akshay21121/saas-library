-- Safe, backward-compatible migration for One-Click Student Membership Renewal History & Idempotency

CREATE TABLE IF NOT EXISTS "membership_renewals" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "previous_admission_id" UUID,
    "new_admission_id" UUID NOT NULL,
    "previous_booking_id" UUID,
    "new_booking_id" UUID,
    "invoice_id" UUID,
    "seat_id" UUID,
    "shift_id" UUID,
    "fee_structure_id" UUID,
    "duration_option" VARCHAR(30) NOT NULL,
    "duration_days" INTEGER NOT NULL,
    "previous_start_date" DATE,
    "previous_end_date" DATE,
    "new_start_date" DATE NOT NULL,
    "new_end_date" DATE NOT NULL,
    "renewal_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "extra_charges" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "seat_number" INTEGER,
    "shift_name" VARCHAR(80),
    "invoice_number" VARCHAR(50),
    "idempotency_key" VARCHAR(128),
    "performed_by_id" UUID,
    "performed_by_name" VARCHAR(120),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_renewals_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'membership_renewals_tenant_id_fkey'
  ) THEN
    ALTER TABLE "membership_renewals"
      ADD CONSTRAINT "membership_renewals_tenant_id_fkey"
      FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'membership_renewals_student_id_fkey'
  ) THEN
    ALTER TABLE "membership_renewals"
      ADD CONSTRAINT "membership_renewals_student_id_fkey"
      FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "membership_renewals_tenant_id_idempotency_key_key" ON "membership_renewals"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "membership_renewals_tenant_id_student_id_idx" ON "membership_renewals"("tenant_id", "student_id");
CREATE INDEX IF NOT EXISTS "membership_renewals_tenant_id_created_at_idx" ON "membership_renewals"("tenant_id", "created_at");

-- Enforce PostgreSQL Row-Level Security matching strict tenant tables
ALTER TABLE "membership_renewals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "membership_renewals" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "membership_renewals";
CREATE POLICY "tenant_isolation_policy" ON "membership_renewals"
USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());
