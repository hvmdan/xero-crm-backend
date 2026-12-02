# Xero CRM

[![Backend CI](https://github.com/hvmdan/xero-crm-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/hvmdan/xero-crm-backend/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)
[![NestJS 11](https://img.shields.io/badge/NestJS-11-ea2845.svg)](https://nestjs.com)

![Xero CRM dashboard](docs/screenshots/dashboard.jpg)

Xero CRM is a full-stack, multi-tenant CRM you host yourself. The backend is NestJS and Prisma, the frontend is React and Vite, and together they cover the day-to-day work of a small sales team: customers and contacts, leads, pipelines and deals, tasks and activities, a calendar, notifications, email and WhatsApp history, files, custom fields, reports and role-based access.

> **Name and trademark:** "Xero CRM" is a working project name. Trademark clearance is required before any public release. This project is independent and is not affiliated with, endorsed by, or connected to Xero Limited or any other software company. Do not use another company's logo or visual identity.

This repository holds the backend. The frontend lives in a sibling repository (`../crm-frontend`), and both should be cloned side by side for local development.

## Capabilities

- JWT access and refresh sessions, TOTP 2FA, recovery codes, email verification and password reset.
- Multi-tenant data isolation on every tenant-scoped table, with optional owner/team record visibility.
- Customers and contacts, lead scoring and conversion into customers and deals, and pipelines with stage history and a Kanban board.
- Tasks with BullMQ reminders, activities, notes and a combined customer communication timeline.
- In-app, email and WhatsApp notifications, email templates, signed webhooks, integrations and scoped API keys.
- Custom fields on five entity types, tags, analytics, CSV/XLSX/PDF reports and audit logs.
- A background job worker, Redis cache and queues, PostgreSQL persistence, and backup/restore tooling.
- Liveness and readiness health probes, Prometheus metrics and per-request correlation ids.

## Screenshots

These are taken from a local run of the app against the seeded demo data. No real customer records are shown.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/login.jpg" alt="Sign in"><br><sub>Sign in</sub></td>
    <td width="50%"><img src="docs/screenshots/customers.jpg" alt="Customers"><br><sub>Customers</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/deals.jpg" alt="Deals pipeline"><br><sub>Deals pipeline</sub></td>
    <td width="50%"><img src="docs/screenshots/leads.jpg" alt="Leads"><br><sub>Leads</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/reports.jpg" alt="Reports"><br><sub>Reports</sub></td>
    <td width="50%"></td>
  </tr>
</table>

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
- Redis **6.2 or newer** (a BullMQ requirement; Redis 5 is unsupported and emits a warning).
- Git.

Docker is optional. `docker compose up` starts PostgreSQL, Redis, migrations, the API and the worker. `docker compose --profile web up` also builds and serves the frontend on port 8080. The Compose stack, including the web profile, was run and verified locally on Windows.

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

Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `.env` before running `npm run prisma:seed`. The seed prints the email only, never the password. Re-running the seed resets the password, so do not run it again against a database you want to keep. The built-in `admin@demo.local` / `Admin123!` defaults are local-development conveniences and should not be used outside an isolated local environment.

## Tests

```bash
npm test -- --runInBand
npm run build
npx prisma validate
RUN_E2E=true npm run test:e2e   # needs live PostgreSQL + Redis
```

In PowerShell use `$env:RUN_E2E='true'; npm run test:e2e`. Live smoke scripts in `scripts/` use disposable local data only; see [docs/INSTALLATION.md](docs/INSTALLATION.md).

CI (`.github/workflows/ci.yml`) runs on every push and pull request against live `postgres:16` and `redis:7` service containers: build, Prisma validation, unit tests, `prisma migrate deploy` and the E2E suite. That means the schema, migrations and a real Postgres/Redis round-trip are checked on every change.

## Health, metrics and logging

- `GET /api/v1/health/live`: liveness probe; does not check dependencies.
- `GET /api/v1/health`: readiness probe; returns `503` when PostgreSQL or Redis is unavailable.
- `GET /api/v1/metrics`: Prometheus text exposition (request counters and histograms, BullMQ queue depth and failures, process metrics). Excluded from Swagger; expose it only to your monitoring system. Set `METRICS_ENABLED=false` to disable.
- Every response carries an `x-request-id` header (an inbound value is honoured), and each request is logged as `METHOD path status duration rid=<id>` for log correlation. An inbound W3C `traceparent` is honoured and reflected as `x-trace-id`.
- Structured logging: JSON lines in production (the default), human-readable text in development. Override with `LOG_FORMAT=json|text`.

Swagger UI at `/api/docs` is enabled in development and disabled in production unless `ENABLE_SWAGGER=true`. See [docs/OBSERVABILITY.md](docs/OBSERVABILITY.md) for scrape configuration, the full metric list and alerting guidance.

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
- [Observability](docs/OBSERVABILITY.md)
- [Release process](docs/RELEASING.md)
- [Backup and restore](docs/BACKUP_RESTORE.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Contributing](CONTRIBUTING.md)
- [Code of conduct](CODE_OF_CONDUCT.md)
- [Security policy](SECURITY.md)

## Known limitations

- Redis 6.2+ compatibility is exercised in CI against `redis:7`, but was not verified on the original development host (local Redis was 5).
- Real SMTP and Meta/WhatsApp delivery were not tested; no provider credentials were available.
- API keys, scheduled workflows, queue workers and webhook handlers act as tenant-wide system actors.
- Some related-resource creation paths need stronger user-context enforcement; analytics remain tenant-wide aggregates.
- AI endpoints (`/ai/score-lead`, `/ai/summarize`, `/ai/recommend`) use deterministic, rule-based heuristics implemented locally; no external AI provider is called.

## Security and license

Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Do not open public issues for security reports.

Licensed under the MIT License; see [LICENSE](LICENSE). Copyright (c) 2026 hvmdan1. Third-party dependencies remain subject to their own licenses, and this project does not grant rights to third-party trademarks.
