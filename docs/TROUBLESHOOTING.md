# Troubleshooting

## Health is 503

`/api/v1/health` checks PostgreSQL and Redis. Inspect which dependency is down in the response; `/api/v1/health/live` confirms the process itself is alive. Start PostgreSQL/Redis or fix `DATABASE_URL`/`REDIS_*`.

## Redis version warning

BullMQ recommends Redis 6.2+. Redis 5 emits a warning and is not a supported local target. Use the Compose `redis:7-alpine` service or a local Redis 6.2+ install.

## CORS or WebSocket failure

`FRONTEND_URL` must be the browser origin (for example `http://localhost:5173`), and `VITE_API_BASE_URL` must be the API origin. CORS lists are trimmed and comparable for HTTP and WebSockets.

## Login returns 429

Auth endpoints are throttled (default 5/min/IP). Wait for the window to clear; smoke scripts retry 429. Do not disable the limiter.

## New user cannot access data

Email verification is required. Check `MAIL_DRIVER=json` output locally or use the resend endpoint. In production, a misconfigured SMTP server can block onboarding.

## Prisma client errors after install

Run `npm run prisma:generate`, then `npm run prisma:migrate:deploy`. `npx prisma validate` confirms the schema. Check that `DATABASE_URL` points at the intended disposable database.

## Re-seeding resets the admin password

`npm run prisma:seed` always overwrites the admin password hash. Set `SEED_ADMIN_PASSWORD` explicitly and do not rerun the seed against a database you want to preserve.

## Webhook delivery rejected

Webhook destinations must be public HTTP(S) URLs without credentials. Private/loopback destinations are blocked; DNS is validated and redirects are not followed. For disposable local smoke receivers only, set `WEBHOOK_ALLOW_PRIVATE_HOSTS=true`.

## Build or test failures

Use Node >=20 and npm >=10. Run `npm ci`, `npm run prisma:generate`, then `npm test -- --runInBand`, `npm run build` and `npm run typecheck` in the frontend. E2E requires live PostgreSQL/Redis and `RUN_E2E=true`.
