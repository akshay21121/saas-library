-- ============================================================================
-- Phase 2: PostgreSQL Row-Level Security (RLS) & Booking/Role Constraints
-- NOTE: In production, connect as a non-superuser role without BYPASSRLS
-- (e.g. role `librarypilot` created WITHOUT SUPERUSER/BYPASSRLS) so FORCE
-- ROW LEVEL SECURITY applies to all application queries.
-- ============================================================================

-- 1. Prevent double booking at the database level:
--    A seat + shift can have at most ONE active ('BOOKED' or 'RESERVED') booking per tenant.
CREATE UNIQUE INDEX IF NOT EXISTS "bookings_active_seat_shift_unique"
ON "bookings" ("tenant_id", "seat_id", "shift_id")
WHERE "status" IN ('BOOKED', 'RESERVED');

-- 2. Enforce strict two-role tenant binding on users:
--    SUPREME_ADMIN must have tenant_id IS NULL; LIBRARY_OWNER must have tenant_id IS NOT NULL.
ALTER TABLE "users"
DROP CONSTRAINT IF EXISTS "users_role_tenant_check";

ALTER TABLE "users"
ADD CONSTRAINT "users_role_tenant_check"
CHECK (
  ("role" = 'SUPREME_ADMIN' AND "tenant_id" IS NULL)
  OR ("role" = 'LIBRARY_OWNER' AND "tenant_id" IS NOT NULL)
);

-- 3. Session-scoped helper functions for RLS policies
CREATE OR REPLACE FUNCTION public.app_current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.app_is_rls_bypassed()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(current_setting('app.bypass_rls', true), 'off') = 'on';
$$;

-- 4. Tenant table self-isolation
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenants_isolation_policy" ON "tenants";
CREATE POLICY "tenants_isolation_policy" ON "tenants"
USING (public.app_is_rls_bypassed() OR "id" = public.app_current_tenant_id())
WITH CHECK (public.app_is_rls_bypassed() OR "id" = public.app_current_tenant_id());

-- 5. Strictly tenant-owned tables (non-null tenant_id)
DO $$
DECLARE
  tbl text;
  strict_tables text[] := ARRAY[
    'branches',
    'subscriptions',
    'tenant_domains',
    'custom_domains',
    'library_settings',
    'floors',
    'floor_plans',
    'floor_plan_versions',
    'floor_plan_objects',
    'seats',
    'shifts',
    'bookings',
    'students',
    'admissions',
    'fee_structures',
    'invoices',
    'invoice_items',
    'payments',
    'receipts',
    'attendance',
    'expenses',
    'website_settings',
    'website_pages',
    'website_sections',
    'website_sliders',
    'website_offers',
    'website_faqs',
    'website_gallery',
    'website_testimonials',
    'whatsapp_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY strict_tables
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'tenant_isolation_policy', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id()) WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())',
      'tenant_isolation_policy',
      tbl
    );
  END LOOP;
END $$;

-- 6. Mixed platform/tenant tables (nullable tenant_id: tenant sessions see ONLY their non-null tenant_id)
DO $$
DECLARE
  tbl text;
  mixed_tables text[] := ARRAY[
    'users',
    'email_logs',
    'notifications',
    'audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY mixed_tables
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'tenant_isolation_policy', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (public.app_is_rls_bypassed() OR ("tenant_id" IS NOT NULL AND "tenant_id" = public.app_current_tenant_id())) WITH CHECK (public.app_is_rls_bypassed() OR ("tenant_id" IS NOT NULL AND "tenant_id" = public.app_current_tenant_id()))',
      'tenant_isolation_policy',
      tbl
    );
  END LOOP;
END $$;
