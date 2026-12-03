# LibraryPilot Security Audit & Production Deployment Checklist

## Security Controls Verified
1. **Strict Two-Role RBAC**: Only `SUPREME_ADMIN` and `LIBRARY_OWNER` exist (`apps/api/src/middleware/auth.ts`).
2. **Multi-Layer Tenant Isolation**:
   - Client-supplied `tenantId` is ignored; effective tenant resolves solely from verified JWT (`resolveEffectiveTenant`) or server-verified host (`createHostResolverMiddleware`).
   - All tenant queries execute inside `withTenantContext(tenantId, ...)` setting `app.current_tenant_id` for PostgreSQL RLS (`0002_rls_and_constraints`).
3. **Supreme Admin Read-Only Inspection**:
   - Inspection sessions issue short-lived tokens (`inspection.readOnly = true`) logged to `audit_logs`.
   - `enforceReadOnlyInspection` rejects all `POST`/`PUT`/`PATCH`/`DELETE` requests with `403 READ_ONLY_ACCESS_DENIED` and wraps `GET` inside `SET TRANSACTION READ ONLY`.
4. **Authentication & Session Hygiene**:
   - Passwords hashed with `@node-rs/argon2` (Argon2id).
   - Rotating HTTP-only refresh cookies (`auth_sessions`) with token-family reuse revocation.
   - Rate limiting on `/api` + stricter auth limiter on `/api/v1/auth`.
5. **Upload & Webhook Hardening**:
   - Uploads inspect binary PNG/JPEG/WEBP magic bytes (`detectImageFormat`), sanitize UUID filenames, guard path traversal (`path.relative`), and serve with `X-Content-Type-Options: nosniff`.
   - Meta WhatsApp webhooks verify `X-Hub-Signature-256` HMAC-SHA256 using `crypto.timingSafeEqual` against raw request bytes.

## Production Deployment Steps
1. Configure `apps/api/.env`:
   - `NODE_ENV=production`
   - Strong `JWT_ACCESS_SECRET` (>= 32 chars)
   - `DATABASE_URL`, `TRUST_PROXY_HOPS=1`, `CORS_ALLOWED_ORIGINS`
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL`
   - `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
2. Run database migrations & seed:
   ```bash
   pnpm --filter @librarypilot/api prisma:migrate
   pnpm --filter @librarypilot/api prisma:seed
   ```
3. Build monorepo artifacts:
   ```bash
   pnpm build
   ```
4. Configure Nginx using `infra/nginx/librarypilot.conf` and SSL via `infra/ssl/custom-domains-ssl.md`.
5. Enable scheduled backups with `infra/scripts/backup-db.sh`.
