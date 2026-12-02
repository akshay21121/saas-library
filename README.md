# LibraryPilot — Multi-Tenant Library SaaS

Commercial multi-tenant SaaS platform for independent study libraries.

## Workspace Structure

- `apps/api`: Express 5 + TypeScript REST API, security middleware, host/tenant resolution, Prisma (Phase 2+)
- `apps/web`: React 19 + Vite + TypeScript + Tailwind CSS + shadcn/ui + React Query + Konva (Phase 6+)
- `packages/shared`: Shared Zod schemas, role/domain constants, and hostname classification utilities
- `infra`: Production Nginx wildcard/custom-domain routing, SSL/Certbot guides, and DB backup scripts (Phase 11+)

## Prerequisites (Native Setup — No Docker Required)

- **Node.js** 20+ LTS
- **pnpm** 9+ (`npm install -g pnpm@9`)
- **Git**
- **PostgreSQL 16+** (required starting Phase 2)
- **Redis** (or Memurai on Windows, required for BullMQ background jobs in later phases)

## Local Setup Steps

1. **Clone & install dependencies**
   ```bash
   git clone https://github.com/akshay21121/saas-library.git
   cd saas-library
   pnpm install
   ```

2. **Configure environment files**
   - Copy `apps/api/.env.example` to `apps/api/.env`
   - Copy `apps/web/.env.example` to `apps/web/.env`
   - Update `DATABASE_URL` and `REDIS_URL` in `apps/api/.env` to match your native PostgreSQL and Redis credentials.

3. **Run in development**
   ```bash
   pnpm dev
   ```
   *(Automatically builds `@librarypilot/shared` first, then starts the API and Web dev servers.)*
   - API runs on `http://localhost:4000` (`GET /api/v1/health`)
   - Web app runs on `http://localhost:5173`

4. **Verify types, tests, and production builds**
   ```bash
   pnpm typecheck
   pnpm test
   pnpm build
   ```
