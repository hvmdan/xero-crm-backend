# Deployment

This project ships production-oriented tooling: `docker-compose.yml`, liveness/readiness health probes, Prometheus metrics, fail-fast production configuration validation and a CI pipeline that applies migrations and runs E2E tests against live PostgreSQL and Redis. Runtime verification on a Docker/Linux host has **not** been performed in the original development environment; see "Verification status" and "Remaining blockers" below before a go/no-go decision.

## Docker Compose

The backend repository provides `docker-compose.yml` with:

| Service | Image/build | Notes |
|---|---|---|
| `postgres` | `postgres:16-alpine` | Named `pgdata` volume; `pg_isready` healthcheck; host port configurable via `DB_PORT` |
| `redis` | `redis:7-alpine` | Named `redisdata` volume; `REDISCLI_AUTH` healthcheck; persistent AOF |
| `mailhog` | `mailhog/mailhog:v1.0.1` | `dev` profile only; local SMTP capture |
| `migrate` | built from `Dockerfile` | One-shot `npx prisma migrate deploy`; gated on PostgreSQL health |
| `app` | built from `Dockerfile` | API on `${PORT:-3000}`; waits for postgres, redis and migration completion; HTTP healthcheck with 40s start period |
| `worker` | built from `Dockerfile` | BullMQ worker; no HTTP port; healthcheck explicitly disabled |
| `web` | built from `../crm-frontend/Dockerfile` | `web` profile only; nginx serves the SPA on `${WEB_PORT:-8080}`; the API origin is baked in via the `VITE_API_BASE_URL` build arg |

The optional `web` service builds the frontend from the sibling `../crm-frontend` repository (`docker compose --profile web up`). It is not built by default, so backend-only usage is unaffected. Add the web origin to the backend `FRONTEND_URL` for CORS.

## Environment and secrets

Compose reads `.env`; `DATABASE_URL` for migrate/app/worker is rebuilt from `DB_*` with host `postgres`. Provide strong secrets in `.env`; never bake them into images or compose files. Avoid publishing database and Redis ports on untrusted networks.

## Redis version

BullMQ requires Redis **6.2 or newer**. Compose uses `redis:7-alpine`. Redis 5 is not supported and only emitted a compatibility warning during local testing.

## Monitoring and observability

The API exposes operational endpoints and per-request correlation out of the box:

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/health/live` | Liveness probe (process only; no dependency checks) — use for Docker/k8s `livenessProbe` |
| `GET /api/v1/health` | Readiness probe (`200` when PostgreSQL and Redis are up, `503` otherwise) — use for `readinessProbe` |
| `GET /api/v1/metrics` | Prometheus text exposition: `http_requests_total`, `http_request_duration_seconds` (histogram), `process_uptime_seconds`, `process_resident_memory_bytes` |

Every response carries an `x-request-id` header (an inbound `x-request-id` is honoured) and each request is access-logged as `METHOD path status duration rid=<id>`, so application logs, proxy logs and traces can be correlated. The `/metrics` endpoint is public and excluded from Swagger: restrict it at the reverse proxy, network policy or service mesh so only the monitoring system can reach it, or set `METRICS_ENABLED=false` to disable it entirely.

Recommended production configuration: `THROTTLE_STORAGE=redis` (shared rate limiting across replicas), an explicit `TRUST_PROXY` value when behind a load balancer, `ENABLE_SWAGGER=false` (the default in production) and `METRICS_ENABLED=true` with network-restricted access.

## Verification status

Docker runtime was **not available** in the original preparation environment, so no container was started there. Since then, CI (`.github/workflows/ci.yml`) runs on every push against real `postgres:16` and `redis:7` service containers, applying `prisma migrate deploy` and running the E2E suite — this verifies the schema, migrations and a live Postgres/Redis round-trip. Starting the full Compose stack and running it on a Linux host should still be re-confirmed on the target environment.

## Remaining blockers

- Docker Compose stack startup on the target Linux host (CI covers DB/Redis/migrations/E2E, not the full Compose topology).
- Real SMTP and Meta provider delivery testing with disposable accounts.
- System-actor visibility policy and related-resource creation path hardening.
- Xero CRM name/trademark clearance.
- Operational backup/restore scheduling drill in the target environment.
