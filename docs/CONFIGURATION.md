# Configuration

Configuration is read from `.env` by `src/config/configuration.ts` and validated by `src/config/env.validation.ts`. Production mode enables fail-fast checks. The frontend reads only `VITE_API_BASE_URL`.

## Required for production

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Prisma PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | Access token HMAC secret (>=32 chars, distinct from refresh) |
| `JWT_REFRESH_SECRET` | Refresh token HMAC secret (>=32 chars) |
| `WEBHOOK_SIGNING_SECRET` | HMAC secret for signed webhook payloads |
| `ENCRYPTION_KEY` | 64 hex characters (32 bytes) for AES-256-GCM |
| `REDIS_HOST` | Redis hostname |
| `FRONTEND_URL` | Comma-separated allowed CORS/WebSocket origins, no wildcard |

## Backend reference

| Group | Variables |
|---|---|
| Application | `NODE_ENV`, `APP_NAME`, `API_PREFIX`, `PORT`, `FRONTEND_URL` |
| Security | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL`, `BCRYPT_ROUNDS`, `WEBHOOK_SIGNING_SECRET`, `ENCRYPTION_KEY` |
| Database | `DATABASE_URL`, `DB_BACKUP_DIR`, `DB_BACKUP_RETENTION_DAYS`, `DB_BACKUP_SCHEDULE` |
| Compose | `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT` |
| Redis | `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS` |
| Throttling | `THROTTLE_TTL`, `THROTTLE_LIMIT`, `THROTTLE_STORAGE`, `TRUST_PROXY` |
| Mail | `MAIL_DRIVER`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` |
| WhatsApp | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_API_VERSION` |
| Storage | `STORAGE_DRIVER`, `STORAGE_LOCAL_PATH`, `STORAGE_MAX_FILE_SIZE` |
| AI | `AI_ENABLED`, `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` |
| Worker | `WORKER_CONCURRENCY` |
| Seed | `SEED_TENANT_SLUG`, `SEED_TENANT_NAME`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` |
| Local smoke | `WEBHOOK_ALLOW_PRIVATE_HOSTS` |

Every variable above appears in `.env.example`. Values not listed there are not supported by the application.

The AI variables are informational/reserved: `/ai/score-lead`, `/ai/summarize` and `/ai/recommend` always use the local deterministic rule-based provider and make no network calls. `AI_ENABLED`, `AI_PROVIDER`, `AI_API_KEY` and `AI_MODEL` are reported by `/ai/status` for compatibility but do not change behavior; access is controlled by `ai:read`/`ai:write` and record visibility.

## Secret generation

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Generate a different value for each secret. `ENCRYPTION_KEY` must be exactly 64 hex characters; rotating it makes previously encrypted integration credentials and webhook secrets unreadable.

## Development defaults

- `MAIL_DRIVER=json` keeps email local. Use `smtp` only with a reachable server (MailHog in Docker `dev` profile).
- `NODE_ENV=development` does not enforce production validation; placeholders may boot but are not safe.
- The seed defaults `admin@demo.local` / `Admin123!` are for isolated local use only.

## Production validation

When `NODE_ENV=production`, validation requires the variables listed above, rejects known development/example secrets, identical JWT secrets, wildcard CORS, the development database password, invalid numeric settings, and unsupported `STORAGE_DRIVER`/`MAIL_DRIVER`/`THROTTLE_STORAGE`/`TRUST_PROXY` values.

## CORS and trusted proxy

`FRONTEND_URL` must match the browser origin exactly (comma-separated origins are trimmed). `TRUST_PROXY` defaults to `false`; set it only when the API is behind a known reverse proxy. `true` means one trusted hop; otherwise use a hop count or explicit IPs/CIDRs.

## Rate limiting

`THROTTLE_STORAGE=memory` (default) is per API process. Use `redis` for shared counters across instances; the app fails closed with HTTP 503 if Redis is unavailable. Auth endpoints are throttled separately and smoke scripts retry HTTP 429 rather than disabling the limiter.

## Webhook destination policy

Webhook URLs must be HTTP(S) without credentials. Private, loopback, link-local and reserved destinations are rejected; DNS is validated and pinned at connect time; redirects are not followed. `WEBHOOK_ALLOW_PRIVATE_HOSTS=true` is a local smoke-test override and must never be enabled in production.

## Frontend

`VITE_API_BASE_URL` is the REST API origin plus `/api/v1`, with no trailing slash. It must be reachable from the browser, and the backend `FRONTEND_URL` must allow the browser origin.
