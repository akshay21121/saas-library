-- ============================================================================
-- Migration 0003: Mandatory Login Email OTP, Enquiry Reference & State,
-- Website Announcements, Social OG Image & SaaS CMS Section Ordering
-- ============================================================================

CREATE TABLE IF NOT EXISTS "login_otp_challenges" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "tenant_id" UUID,
    "role" "AppRole" NOT NULL,
    "challenge_token_hash" VARCHAR(128) NOT NULL,
    "otp_hash" VARCHAR(128) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "resend_count" INTEGER NOT NULL DEFAULT 0,
    "last_sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "invalidated_at" TIMESTAMP(3),
    "hostname" VARCHAR(255),
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(512),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "login_otp_challenges_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "login_otp_challenges_challenge_token_hash_key"
  ON "login_otp_challenges"("challenge_token_hash");
CREATE INDEX IF NOT EXISTS "login_otp_challenges_user_id_created_at_idx"
  ON "login_otp_challenges"("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "login_otp_challenges_expires_at_idx"
  ON "login_otp_challenges"("expires_at");

ALTER TABLE "login_otp_challenges"
  ADD CONSTRAINT "login_otp_challenges_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "login_otp_challenges"
  ADD CONSTRAINT "login_otp_challenges_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "login_otp_challenges" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "login_otp_challenges" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "login_otp_challenges";
CREATE POLICY "tenant_isolation_policy" ON "login_otp_challenges"
  USING (public.app_is_rls_bypassed() OR ("tenant_id" IS NOT NULL AND "tenant_id" = public.app_current_tenant_id()))
  WITH CHECK (public.app_is_rls_bypassed() OR ("tenant_id" IS NOT NULL AND "tenant_id" = public.app_current_tenant_id()));

-- Website Announcements
CREATE TABLE IF NOT EXISTS "website_announcements" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" TEXT NOT NULL,
    "badge_text" VARCHAR(40),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "website_announcements_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "website_announcements_tenant_id_is_active_idx"
  ON "website_announcements"("tenant_id", "is_active");

ALTER TABLE "website_announcements"
  ADD CONSTRAINT "website_announcements_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "website_announcements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "website_announcements" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "website_announcements";
CREATE POLICY "tenant_isolation_policy" ON "website_announcements"
  USING (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id())
  WITH CHECK (public.app_is_rls_bypassed() OR "tenant_id" = public.app_current_tenant_id());

-- WebsiteSetting OG Image
ALTER TABLE "website_settings"
  ADD COLUMN IF NOT EXISTS "social_image_url" VARCHAR(512);

-- SaasCmsPage typing & ordering
ALTER TABLE "saas_cms_pages"
  ADD COLUMN IF NOT EXISTS "page_type" VARCHAR(40) NOT NULL DEFAULT 'CUSTOM_PAGE',
  ADD COLUMN IF NOT EXISTS "sort_order" INTEGER NOT NULL DEFAULT 0;

-- Enquiry Reference Number & State
ALTER TABLE "enquiries"
  ADD COLUMN IF NOT EXISTS "reference_number" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "state" VARCHAR(80);

UPDATE "enquiries"
  SET "reference_number" = 'ENQ-' || UPPER(SUBSTRING(REPLACE("id"::text, '-', '') FROM 1 FOR 8))
  WHERE "reference_number" IS NULL;

ALTER TABLE "enquiries"
  ALTER COLUMN "reference_number" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "enquiries_reference_number_key"
  ON "enquiries"("reference_number");
CREATE INDEX IF NOT EXISTS "enquiries_email_created_at_idx"
  ON "enquiries"("email", "created_at");
CREATE INDEX IF NOT EXISTS "enquiries_mobile_created_at_idx"
  ON "enquiries"("mobile", "created_at");
