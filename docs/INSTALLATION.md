# Installation

This guide assumes the backend is at `CRM/` and the frontend at `crm-frontend/` side by side.

## Prerequisites

- Node.js >= 20 and npm >= 10 (both repositories declare `engines`).
- PostgreSQL 16+.
- Redis 6.2+ (BullMQ requirement).
- Optional: Docker with Compose for local infrastructure.

Python is not required. Native backup scripts use `psql`/`pg_dump` binaries from the PostgreSQL installation.

## Environment files

Copy the templates and edit them before starting anything:

```bash
# backend
cp .env.example .env
# frontend
cd ../crm-frontend && cp .env.example .env && cd ../CRM
```

On Windows CMD use `copy .env.example .env`. Set at minimum:

- `DATABASE_URL` (and matching `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT`)
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `WEBHOOK_SIGNING_SECRET`, `ENCRYPTION_KEY`
- `FRONTEND_URL=http://localhost:5173`
- `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`
- `VITE_API_BASE_URL=http://localhost:3000/api/v1` in the frontend

Secret generation:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"  # ENCRYPTION_KEY (64 hex chars)
```

Never commit `.env`. Placeholder values like `replace-with-...` are not valid production secrets.

## Windows (CMD)

From `CRM\`:

```cmd
npm ci
copy .env.example .env
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed
```

Terminal 1 — API:

```cmd
npm run start:dev
```

Terminal 2 — worker:

```cmd
npm run start:worker:dev
```

Terminal 3 — frontend:

```cmd
cd ..\crm-frontend
npm ci
copy .env.example .env
npm run dev
```

Stop each process with `Ctrl+C`. For native PostgreSQL, stop with `pg_ctl -D <your-data-dir> -w stop`.

## Linux

```bash
cd CRM
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed
npm run start:dev          # terminal 1
npm run start:worker:dev   # terminal 2
cd ../crm-frontend
npm ci
cp .env.example .env
npm run dev                # terminal 3
```

## macOS

The commands are identical to Linux. Install PostgreSQL and Redis with Homebrew if needed (`brew install postgresql@16 redis`) and start them with `brew services start postgresql@16 redis`.

## Docker (backend infrastructure + API/worker)

From `CRM/`:

```bash
cp .env.example .env
docker compose up -d postgres redis
docker compose run --rm migrate
docker compose run --rm app npm run prisma:seed
docker compose up -d app worker
```

With MailHog for local SMTP:

```bash
docker compose --profile dev up -d mailhog
```

Stop everything with `docker compose down` (add `--profile dev` if MailHog is running).

Docker runtime was **not verified** in the development environment; Compose configuration was reviewed and statically checked only. An optional `web` Compose profile now builds the frontend image, but Vite can still be run locally as shown above.

## Verify

- Health: `http://localhost:3000/api/v1/health`
- Swagger: `http://localhost:3000/api/docs`
- Frontend: `http://localhost:5173`

The health endpoint returns HTTP 503 when PostgreSQL or Redis is down; `/api/v1/health/live` is a process-only liveness probe.

## Tests

```bash
npm test -- --runInBand
npm run build
npx prisma validate
RUN_E2E=true npm run test:e2e
```

Windows CMD: `set RUN_E2E=true && npm run test:e2e`. PowerShell: `$env:RUN_E2E='true'; npm run test:e2e`.

Frontend:

```bash
cd ../crm-frontend
npm run typecheck
npm run build
```

The frontend uses Vitest for unit/component tests (`npm test`); typecheck, build and the backend's local browser smoke scripts provide additional verification.

## Stopping services

- Native dev: `Ctrl+C` in each API, worker and Vite terminal.
- Docker: `docker compose down`.
- Native PostgreSQL: `pg_ctl -D <data-dir> -w stop`.

## Initial administrator safety

`SEED_ADMIN_PASSWORD` must be set explicitly. The seed prints the admin email only, never the password, and **resets the password on every run**. Use a unique disposable email locally and change the password immediately after first login. Never use the built-in demo defaults outside an isolated local machine.
