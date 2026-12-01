# Deployment

This project is prepared for local and developer use. It is **not** production-ready.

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

## Runtime verification status

Docker runtime was **not available** in the preparation environment. Compose syntax and static configuration checks were reviewed, but no container was started. Do not treat this as a passing Docker deployment test.

## Remaining production blockers

- Docker runtime and Redis 6.2+ verification.
- Real SMTP and Meta provider delivery testing with disposable accounts.
- System-actor visibility policy and related-resource creation path hardening.
- Xero CRM name/trademark clearance.
- Backup schedule operational validation and a defined release pipeline.
