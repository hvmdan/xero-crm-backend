# Local development setup (disposable data only)

Two separate projects: this directory is the NestJS backend; `../crm-frontend` is the React/Vite frontend. Each reads its own `.env`. **Never commit, print, or share `.env`.** All values below are placeholders — generate your own locally.

## Prerequisites

- Node.js >= 18.17 and npm.
- PostgreSQL (Docker or a native disposable cluster) and Redis.
- Redis 6.2+ is recommended; Redis 5 works for local testing but BullMQ logs a version warning.

## Option A — Docker Compose (preferred when Docker is installed)

From the backend directory:

```bash
npm ci
cp .env.example .env          # replace every "replace-with-..." placeholder locally
docker compose up -d postgres redis
npm run prisma:migrate:deploy
npm run prisma:seed
docker compose up -d app worker
```

From `../crm-frontend`:

```bash
npm ci
cp .env.example .env
npm run dev
```

## Option B — Native Windows (no Docker)

Create a **separate disposable PostgreSQL cluster**; never reuse an existing cluster with unknown credentials:

```powershell
$pg = 'C:\Program Files\PostgreSQL\19\bin'
$data = "$env:TEMP\opencode\crm-phase-n-pgdata"
& "$pg\initdb.exe" -D $data -U <local-db-user> --auth=trust --encoding=UTF8
& "$pg\pg_ctl.exe" -D $data -l "$data\server.log" -o '-p <local-db-port> -h 127.0.0.1' -w start
& "$pg\createdb.exe" -h 127.0.0.1 -p <local-db-port> -U <local-db-user> <local-db-name>
```

Start Redis locally on your chosen port with no password (local development only). Then create the two `.env` files.

Backend `.env` (placeholders — generate real random secrets locally, e.g. with `crypto.randomBytes`):

```dotenv
NODE_ENV=development
DATABASE_URL=postgresql://<local-db-user>:<local-db-password>@127.0.0.1:<local-db-port>/<local-db-name>?schema=public
REDIS_HOST=127.0.0.1
REDIS_PORT=<local-redis-port>
REDIS_PASSWORD=
JWT_ACCESS_SECRET=<locally generated 48-byte hex>
JWT_REFRESH_SECRET=<different locally generated 48-byte hex>
WEBHOOK_SIGNING_SECRET=<locally generated hex>
ENCRYPTION_KEY=<locally generated 32-byte hex>
FRONTEND_URL=http://localhost:5173,http://localhost:4200
MAIL_DRIVER=json
SEED_ADMIN_EMAIL=<disposable local admin email>
SEED_ADMIN_PASSWORD=<disposable local admin password>
```

Frontend `.env`:

```dotenv
VITE_API_BASE_URL=http://localhost:3000/api/v1
```

Install and start (backend in two separate terminals):

```bash
npm ci
npm run prisma:migrate:deploy
npm run prisma:seed
npm run start:dev            # terminal 1: HTTP API
npm run start:worker:dev     # terminal 2: BullMQ worker
```

Frontend:

```bash
cd ../crm-frontend
npm ci
npm run dev
```

## Verify the environment

- API: `http://localhost:3000/api/v1`
- Swagger: `http://localhost:3000/api/docs`
- Health: `http://localhost:3000/api/v1/health` (expect `status: ok`, database and Redis up)
- Frontend: `http://localhost:5173`

## Tests and live smoke checks

Backend:

```bash
npm run build
npm test -- --runInBand
npx prisma validate
$env:RUN_E2E='true'                 # PowerShell; use RUN_E2E=true in bash
$env:DATABASE_URL='<same local connection string as .env>'
npm run test:e2e                    # E2E is skipped unless RUN_E2E=true
npm audit --audit-level=moderate    # expected to report deferred advisories
node scripts/local-tenant-smoke.mjs
node scripts/local-resource-smoke.mjs
node scripts/local-workflows-smoke.mjs
node scripts/local-rbac-smoke.mjs
node scripts/local-files-webhooks-smoke.mjs
node scripts/local-phase-p-modules.mjs
node scripts/local-phase-r-security.mjs       # 2FA lockout, suspension, tenant rooms, webhooks, email, reports
node scripts/local-phase-r-frontend-cdp.mjs   # responsive/a11y matrix; needs Chrome and Vite running
node scripts/local-phase-r-backup-restore.mjs # pg_dump/pg_restore drill; needs native PostgreSQL 19 binaries
node scripts/phase-s-config-check.mjs         # static Compose/config regression checks
node scripts/local-phase-s-queue.mjs          # reminders, degraded health (503), shutdown evidence
node scripts/local-phase-t-security.mjs       # webhook sealing/replay/SSRF, email history, WhatsApp status
node scripts/local-phase-u-visibility.mjs     # owner/team/admin visibility and default ALL fallback
node scripts/local-phase-u-custom-fields.mjs  # all 11 types across five supported record entities
```

Webhook destinations are validated against private, loopback, link-local and reserved networks, DNS is pinned at connect time, and redirects are not followed. For local smoke receivers on `127.0.0.1`, set `WEBHOOK_ALLOW_PRIVATE_HOSTS=true` in the disposable `.env`; never enable it in production. Inbound replay protection is opt-in: send both `x-webhook-id` and `x-webhook-timestamp` (milliseconds) and sign the string `<timestamp>.<id>.<raw body>` with the tenant secret; legacy body-only signatures still work.

Record visibility is tenant-wide by default. An administrator can opt into team-scoped access from Organization Settings by setting `recordVisibility.mode` to `TEAM`; existing behavior is restored with `ALL`. Visibility is resolved from the user's team memberships on every request, so no token refresh is needed.

Redis-backed rate limiting can be enabled with `THROTTLE_STORAGE=redis` (fails closed with 503 if Redis is unavailable). `TRUST_PROXY` is explicit: `false` (default), `true` (one hop), a hop count, or a comma-separated proxy/CIDR list. Do not set it to `true` unless the app is behind exactly one trusted reverse proxy.

Frontend:

```bash
npm run typecheck
npm run build
npm audit --audit-level=moderate
```

Auth endpoints are throttled (5 requests/minute per IP); the smoke scripts retry on HTTP 429. If a run is interrupted, wait for the window to clear rather than weakening the limiter. `local-phase-r-frontend-cdp.mjs` logs in once and reuses the in-memory session, so it does not consume extra login attempts. It expects Chrome at `C:\Program Files\Google\Chrome\Application\chrome.exe` and uses a temporary profile and DevTools port 9223. `local-phase-r-backup-restore.mjs` reads `DATABASE_URL` from `.env`, creates a uniquely named disposable database, verifies row counts with `psql`, and drops the restore database afterwards.

Docker CLI is not installed in this environment, so Compose startup could not be verified; the native disposable PostgreSQL cluster on port `55432` and a local Redis on `6379` were used instead. BullMQ 5 requires Redis 6.2 or newer; the available local build is Redis 5.0.14.1, which prints a version recommendation warning. All queue, webhook, email, report, workflow and reminder checks passed on it, but Redis 6.2+ compatibility remains unverified locally.

When a Docker CLI is available, verify the Compose files with:

```powershell
Get-Command docker -ErrorAction SilentlyContinue
docker compose version
docker compose -f 'C:\Users\BEST BUY COMPUTERS\OneDrive\Pictures\Desktop\web\CRM\docker-compose.yml' config
docker compose config --services
docker compose config --format json | Select-String 'DATABASE_URL|MAIL_HOST|healthcheck'
docker compose --profile dev up -d --build   # includes local MailHog for SMTP checks
docker compose ps
docker compose logs --tail=50 migrate app worker
```

The backend now uses NestJS 11.1.18 (with companion packages aligned); the remaining NestJS 12 migration is documented in `../crm-frontend/AUDIT.md` and was deliberately not applied in this phase.

## Safety rules

- Use only disposable databases and locally generated secrets.
- Never connect to a production database or send real email/WhatsApp messages.
- `MAIL_DRIVER=json` keeps SMTP output local.
- Check `/api/v1/health` and Swagger before running integration tests.
