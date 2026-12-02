# Prisma Migrations & PostgreSQL Row-Level Security (RLS)

## Applying Migrations on Ubuntu

Ensure `apps/api/.env` has a valid `DATABASE_URL` pointing to a **non-superuser** PostgreSQL role (without `SUPERUSER` or `BYPASSRLS` privileges so `FORCE ROW LEVEL SECURITY` is enforced on application queries):

```sql
CREATE USER librarypilot WITH PASSWORD 'your_strong_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE DATABASE librarypilot OWNER librarypilot;
```

*(Note: Because `librarypilot` owns the tables when running `prisma migrate deploy`, `FORCE ROW LEVEL SECURITY` in `0002_rls_and_constraints` guarantees RLS policies apply even to the table owner—just never grant `SUPERUSER` or `BYPASSRLS` to the runtime DB role.)*

Apply migrations:

```bash
pnpm --filter @librarypilot/api prisma:generate
pnpm --filter @librarypilot/api prisma:migrate
```

## Running Live PostgreSQL RLS Integration Tests

```bash
RUN_PG_TESTS=true pnpm --filter @librarypilot/api test
```
