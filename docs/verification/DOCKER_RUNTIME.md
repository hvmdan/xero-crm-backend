# Docker runtime verification

**Status: NOT VERIFIED**

Date: 2026-11-28.

## Environment

`Get-Command docker` returned no executable, and `docker compose version` was unavailable. Common Docker Desktop paths were absent. No image was built and no container was started.

## Static review performed

`docker-compose.yml` was inspected:

- Services: `postgres` (`postgres:16-alpine`), `redis` (`redis:7-alpine`), `mailhog` (`dev` profile), one-shot `migrate`, `app`, and `worker`.
- Healthchecks: PostgreSQL `pg_isready`; Redis `PING` with `REDISCLI_AUTH` when a password is set; API `curl /api/v1/health` with 40s start period; worker healthcheck explicitly disabled.
- `migrate` waits for PostgreSQL; `app`/`worker` wait for PostgreSQL, Redis and successful migration completion.
- Named volumes `pgdata` and `redisdata`; bind mounts for uploads/backups.
- `DATABASE_URL` for migrate/app/worker is built from `DB_*` with host `postgres`, not the host-local value.
- An optional `web` profile builds the frontend Dockerfile from `../crm-frontend`; no Docker runtime test was performed.
- Redis 7 is the Compose version, satisfying BullMQ's >=6.2 requirement in configuration only.

No production credentials are embedded in Compose.

## Not verified

Docker version, compose version, image builds, service startup, health status, migration execution, API/worker behavior, persistent volume behavior, restart policy, graceful shutdown, secret interpolation, networking and a CRM workflow were not executed.

## Required next action

On a host with Docker, use disposable volumes and local credentials, run `docker compose config`, `docker compose up -d --build`, `docker compose ps`, inspect health, run a disposable CRM workflow, then `docker compose down` and verify volume persistence intentionally.
