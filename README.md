# Xero CRM

Xero CRM is a self-hosted, multi-tenant customer relationship management application built with a NestJS/Prisma backend and a React/Vite frontend. It covers the core workflows of a small or medium-sized sales team: customers and contacts, leads, pipelines and deals, tasks and activities, calendar views, notifications, email and WhatsApp history, files, custom fields, reports and role-based access control.

> **Name and trademark:** "Xero CRM" is a working project name. Trademark clearance is required before any public release. This project is independent and is not affiliated with, endorsed by, or connected to Xero Limited or any other software company. Do not use another company's logo or visual identity.

This repository contains the **backend**. The frontend lives in a separate sibling repository (`../crm-frontend`). Both repositories must be cloned side by side for local development.

## Capabilities

- JWT access/refresh sessions, TOTP 2FA, recovery codes, email verification and password reset.
- Multi-tenant data isolation on every tenant-scoped table, with optional owner/team record visibility.
- Customers, contacts, leads, scoring and conversion into customers/deals, pipelines with stage history and Kanban board.
- Tasks with BullMQ reminders, activities, notes and a combined customer communication timeline.
- In-app, email and WhatsApp notifications; email templates; signed webhooks; integrations and scoped API keys.
- Custom fields on five entity types, tags, analytics, CSV/XLSX/PDF reports and audit logs.
- Background job worker, Redis cache/queues, PostgreSQL persistence and disposable backup/restore tooling.

## Stack

| Layer | Technology |
|---|---|
| Backend | NestJS 11, TypeScript, Prisma 5, PostgreSQL, Redis 6.2+, BullMQ, JWT/Passport, Swagger |
| Frontend | React 18, TypeScript, Vite 6, Tailwind CSS, React Router, TanStack Query, React Hook Form/Zod |
| Tests | Jest, Supertest, existing live local smoke scripts |

## Architecture overview

```text
Browser (React SPA, memory-only access token)
  -> REST /api/v1 (NestJS, global guards: JWT -> email verification -> RBAC -> throttle)
      -> Prisma -> PostgreSQL (tenant-scoped rows)
      -> Redis/BullMQ queues -> separate worker process
      -> Socket.IO /notifications
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module boundaries and [docs/MULTI_TENANCY.md](docs/MULTI_TENANCY.md) for isolation rules.

## Prerequisites

- Node.js **20 or newer** and npm **10 or newer** (`engines` is enforced by npm).
- PostgreSQL 16 or newer.
- Redis **6.2 or newer** (BullMQ requirement; Redis 5 is unsupported and emits a warning).
- Git.

Docker is optional; the Compose file starts PostgreSQL, Redis, migration, API and worker. No frontend container is provided; run Vite locally.

## Quick start (native)

```bash
npm ci
cp .env.example .env
# Edit .env: set secrets, DATABASE_URL and FRONTEND_URL
npm run prisma:generate
npm run prisma:migrate:deploy
# Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env first
npm run prisma:seed
```

In two terminals:

```bash
npm run start:dev        # API: http://localhost:3000/api/v1 ; docs: /api/docs
npm run start:worker:dev # BullMQ worker
```

Clone and start the frontend alongside this repository:

```bash
cd ../crm-frontend
npm ci
cp .env.example .env
npm run dev              # http://localhost:5173
```

Full cross-platform instructions: [docs/INSTALLATION.md](docs/INSTALLATION.md). Configuration reference: [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

## Initial administrator

Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `.env` before running `npm run prisma:seed`. The seed prints the email only, never the password. Re-running the seed resets the password, so do not run it again against a database you want to keep. The built-in `admin@demo.local` / `Admin123!` defaults are local-development conveniences and must not be used outside an isolated local environment.

## Tests

```bash
npm test -- --runInBand
npm run build
npx prisma validate
RUN_E2E=true npm run test:e2e   # needs live PostgreSQL + Redis
```

In PowerShell use `$env:RUN_E2E='true'; npm run test:e2e`. Live smoke scripts in `scripts/` use disposable local data only; see [docs/INSTALLATION.md](docs/INSTALLATION.md).

## Documentation

- [Installation](docs/INSTALLATION.md)
- [Configuration](docs/CONFIGURATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database](docs/DATABASE.md)
- [API](docs/API.md)
- [Authentication](docs/AUTHENTICATION.md)
- [Multi-tenancy](docs/MULTI_TENANCY.md)
- [Permissions](docs/PERMISSIONS.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Backup and restore](docs/BACKUP_RESTORE.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Contributing](../CONTRIBUTING.md) (in this repository root)
- [Security policy](../SECURITY.md) (in this repository root)

## Known limitations

- Docker Compose runtime was not verified in the development environment; Compose syntax and static checks were reviewed, not executed.
- Redis 6.2+ compatibility was not verified locally; the available local server was Redis 5.
- Real SMTP and Meta/WhatsApp delivery were not tested; no provider credentials were available.
- API keys, scheduled workflows, queue workers and webhook handlers act as tenant-wide system actors.
- Some related-resource creation paths need stronger user-context enforcement; analytics remain tenant-wide aggregates.
- AI endpoints are readiness interfaces and return `501 Not Implemented`; deterministic lead scoring is implemented separately.

## Security and license

Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Do not open public issues for security reports.

Licensed under the MIT License; see [LICENSE](LICENSE). Copyright ownership is a documented placeholder pending confirmation. Third-party dependencies remain subject to their own licenses, and this project does not grant rights to third-party trademarks.
