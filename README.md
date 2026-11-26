# Enterprise CRM Backend

A multi-tenant CRM backend built with NestJS, Prisma, PostgreSQL, Redis, BullMQ, JWT/RBAC, WebSockets, Swagger, Jest and Docker.

> **Honest scope note:** the AI module provides **configuration storage and provider interfaces only**. It deliberately returns `501 Not Implemented` for lead scoring, summarization and recommendations. Lead scoring that *is* implemented is deterministic and rules-based (`/leads/:id/rescore`).

---

## 1. Architecture

```
src/
  auth/                 JWT access + refresh tokens, bcrypt, TOTP 2FA, password reset, email verification, sessions
  users/ teams/ departments/ roles/ permissions/    identity, org structure, RBAC
  customers/ contacts/ leads/ pipelines/ deals/    core CRM (lead scoring, conversion, stage history)
  tasks/ activities/ notes/                         follow-ups, reminders, timelines, internal notes
  workflows/ queue/                                 event-driven automation and BullMQ job definitions
  notifications/ email/ whatsapp/                   WebSockets, SMTP templates/queue, Meta Cloud API
  integrations/ webhooks/ files/                    API keys, signed webhooks, storage abstraction
  analytics/ reports/ custom-fields/                cached dashboards, Excel/CSV/PDF exports, dynamic fields
  audit-logs/ ai/                                   security audit trail, AI readiness interfaces
  common/ config/ prisma/ redis/ health/            filters, guards, DTOs, utilities, infrastructure
worker.ts                                           separate BullMQ worker process
prisma/schema.prisma                                full normalized PostgreSQL schema (multi-tenant)
```

### Multi-tenancy
Every tenant-scoped table has a `tenantId`. Tenant isolation is enforced in two places:

1. **Authentication** – the JWT payload carries `tid`; `JwtStrategy` loads the user by `(id, tenantId)` and verifies the session is still active.
2. **Services** – every query uses `tenantId` from `@TenantId()` (never from client input). Related records (roles, teams, pipelines, tags, etc.) are validated against the caller's tenant before being connected.

Audit logs and webhook deliveries are tenant-scoped as well.

### Request pipeline
```
Helmet → CORS → ThrottlerGuard → JwtAuthGuard → EmailVerificationGuard → RbacGuard → ValidationPipe → Controller → Service → Prisma
                                                     ↓
                               ResponseInterceptor (success envelope) / AllExceptionsFilter (error envelope)
```

---

## 2. Quick start

### Docker Compose (recommended)
```bash
cp .env.example .env
# Edit secrets in .env (required in production)
docker compose up -d --build
docker compose run --rm migrate     # applies prisma migrations
docker compose run --rm app npm run prisma:seed   # optional demo data
```
- API: `http://localhost:3000/api/v1`
- Swagger: `http://localhost:3000/api/docs`
- Health: `http://localhost:3000/api/v1/health`
- MailHog (dev profile): `docker compose --profile dev up -d mailhog` → `http://localhost:8025`

`app` serves HTTP; `worker` processes BullMQ jobs. Both read the same `.env`.

### Local development (Node 20+, PostgreSQL 16+, Redis 7+)
```bash
npm install
cp .env.example .env
npx prisma migrate deploy
npm run prisma:generate
npm run prisma:seed
npm run start:dev
npm run start:worker:dev      # second terminal
```

---

## 3. API conventions

**Base path:** `/api/v1`. **Docs:** `/api/docs` (Swagger UI, bearer token button).

Success responses are wrapped:
```json
{ "success": true, "data": { "...": "..." }, "meta": { "total": 42, "page": 1, "limit": 20, "totalPages": 3, "hasNext": true, "hasPrevious": false }, "timestamp": "...", "path": "/api/v1/customers" }
```
Errors:
```json
{ "success": false, "statusCode": 403, "message": "Missing required permission: deals:write", "error": "Forbidden", "path": "...", "timestamp": "..." }
```
Pagination: `?page=1&limit=20&sortBy=createdAt&sortOrder=desc&search=...` (limit max 100).
Validation uses `class-validator` with `whitelist` + `forbidNonWhitelisted`.

### Authentication
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | Creates tenant + ADMIN role + administrator; sends verification email |
| POST | `/auth/login` | Body: `email`, `password`, optional `tenantSlug`, `totpCode` |
| POST | `/auth/refresh` | Rotates refresh token |
| POST | `/auth/logout`, `/auth/logout-all` | Revokes refresh tokens/sessions |
| GET | `/auth/profile`, `/auth/sessions` | Profile, roles, permissions, sessions |
| PATCH | `/auth/password` | Changes password, revokes all sessions |
| POST | `/auth/forgot-password`, `/auth/reset-password`, `/auth/verify-email` | Password/email flows |
| POST | `/auth/2fa/enable`, `/2fa/verify`, `/2fa/disable` | TOTP (otplib) + 8 hashed recovery codes |

Send `Authorization: Bearer <accessToken>`. Roles/permissions are re-read from the DB on **every** request, so revoking a role takes effect immediately. `ADMIN`/`SUPER_ADMIN` bypass permission checks. Permission format: `resource:action` (e.g. `customers:write`, `deals:read`); wildcards `customers:*` and `*` are supported.

---

## 4. Modules and endpoints (summary)

All paths below are under `/api/v1`.

- **Users:** `GET/POST /users`, `PATCH/DELETE /users/:id`, `PATCH /users/:id/status|roles|teams`, `GET/PATCH /users/me`
- **Teams / Departments:** `/teams` (+ `/:id/members`), `/departments` (+ `/tree`)
- **Roles / Permissions:** `/roles` (+ `/:id/permissions`, `/:id/members`), `/permissions`
- **Customers:** `/customers` (+ `/:id/assign`, `/:id/tags`, `/:id/history`)
- **Contacts:** `/contacts`, `/customers/:customerId/contacts`
- **Leads:** `/leads` (+ `/:id/assign|qualify|disqualify|rescore|convert`, `/:id/scores`). Conversion is atomic: creates customer/deal, re-associates activities/notes/tasks/documents.
- **Pipelines / Deals:** `/pipelines` (+ `/:id/stages`, `/:id/set-default`), `/deals` (+ `/:id/move-stage|win|lose|assign|history`)
- **Tasks / Reminders:** `/tasks` (+ `/:id/complete`, `/:id/reminders`)
- **Activities / Notes:** `/activities` (+ `/timeline/:entityType/:entityId`), `/notes`
- **Workflows:** `/workflows` (+ `/:id/trigger`, `/executions`, `/executions/:id/retry`); actions: CREATE_TASK, ASSIGN_LEAD, SCHEDULE_FOLLOWUP, SEND_NOTIFICATION, SEND_EMAIL, UPDATE_LEAD_STATUS
- **Notifications:** `/notifications` (+ `/unread-count`, `/preferences`, `/:id/read`); WebSocket namespace `/notifications` (send `auth.token` in handshake)
- **Email:** `/email/send`, `/email/messages`, `/email/templates` (+ provider status callback)
- **WhatsApp:** `/whatsapp/messages`, `/whatsapp/webhook` (Meta verification + signed inbound messages)
- **Webhooks:** `/webhooks` (+ `/deliveries`, `/deliveries/:id/retry`, `/inbound/:event`) — HMAC-SHA256 signed payloads
- **Integrations / API keys:** `/integrations`, `/api-keys`, `/external/customers|leads|deals` (authenticated with `x-api-key` + scopes)
- **Files:** `POST /files/upload` (multipart), `GET /files`, `GET /files/:id/download`, `DELETE /files/:id`
- **Analytics:** `/analytics/dashboard|sales|leads|pipelines|revenue|teams|customers` (Redis-cached for 5 minutes)
- **Reports:** `/reports` (+ `/:id/download`) — XLSX / CSV / PDF generated in background
- **Custom fields / settings / tags:** `/custom-fields`, `/custom-fields/values`, `/settings`, `/tags`
- **Audit logs:** `/audit-logs` (`audit:read` only)
- **AI readiness:** `/ai/status`, `/ai/config`, `/ai/score-lead/:id`, `/ai/summarize/:id`, `/ai/recommend/...` (**501** for inference endpoints)
- **Health:** `/health` (public, checks DB + Redis)

---

## 5. Background jobs (BullMQ)

Queues are defined in `src/queue/queue.constants.ts` and processed by `src/worker.ts`:

| Queue | Job | Purpose |
|---|---|---|
| `crm-email` | `send-email` | SMTP delivery with 5 exponential retries, status persisted |
| `crm-reminders` | `process-reminder` | Delayed task reminders → WebSocket/email notifications |
| `crm-workflows` | `run-workflow` | Executes workflow actions, records each step and failures |
| `crm-webhooks` | `deliver-webhook` | Signed outbound POST, retry + delivery log |
| `crm-whatsapp` | `send-whatsapp` | Meta Cloud API send, delivery state tracked |
| `crm-reports` | `generate-report` | Large Excel/CSV/PDF exports |

Failed jobs remain queryable (email status, workflow execution status, webhook delivery log, report status).

---

## 6. Testing

```bash
npm test                 # unit tests (no external services required)
RUN_E2E=true npm run test:e2e   # requires PostgreSQL + Redis running
```
Unit tests cover service logic, scoring rules, crypto, RBAC and tenant scoping. E2E tests cover registration → login → authenticated profile, validation errors and unauthenticated access. Integration-style DB behavior is exercised by the E2E suite; run it against a disposable database.

---

## 7. Security notes

- Secrets come from environment variables; production boot fails fast on weak JWT secrets, missing secrets, or an invalid 32-byte `ENCRYPTION_KEY`.
- Passwords hashed with bcrypt (configurable rounds); tokens/API keys stored as SHA-256 hashes only.
- Access tokens are short-lived; refresh tokens rotate and are revoked on logout/password change/status change. `JwtStrategy` rejects tokens whose session was revoked.
- Integration credentials and AI API keys are encrypted with AES-256-GCM.
- Helmet, CORS allow-list, global throttling, Prisma parameterization, upload MIME/size allow-list, path-traversal-safe storage keys.
- Login throttling: 5 failed attempts → 15-minute lock.
- Webhook payloads are HMAC-signed; inbound Meta webhooks verify `X-Hub-Signature-256`.

**Production checklist:** set strong secrets, `NODE_ENV=production`, real SMTP/WhatsApp credentials, restrict `FRONTEND_URL`, run migrations, run the worker as a separate process, enable TLS, and put the API behind a reverse proxy.

---

## 8. Backup and recovery

```bash
# Environment: DATABASE_URL, DB_BACKUP_DIR, DB_BACKUP_RETENTION_DAYS
bash scripts/backup.sh                 # gzip pg_dump + retention cleanup
bash scripts/restore.sh backups/crm_20260101_020000.sql.gz
```
Schedule with cron/systemd timer using `DB_BACKUP_SCHEDULE` (documented in `.env.example`). Test restores regularly against a staging database.

---

## 9. Deployment

1. Build images: `docker compose build`.
2. Set production `.env` (see `.env.example` + security checklist).
3. `docker compose run --rm migrate` then `docker compose up -d app worker`.
4. Scale horizontally: `docker compose up -d --scale app=3 --scale worker=3`. Sessions are in PostgreSQL, caches/queues in Redis, so instances are stateless (WebSockets need a sticky session or a Redis adapter for multi-instance fan-out — see Known limitations).
5. Health checks target `/api/v1/health`.

---

## 10. Known limitations / deliberate design decisions

- **AI is not implemented.** Only interfaces, encrypted config storage and request logging exist; inference endpoints return 501.
- The domain event bus is **in-process**. In a multi-instance deployment, workflow/webhook triggers must be backed by Redis pub/sub or a broker; HTTP-triggered actions still work because queues are shared.
- WebSocket fan-out uses in-memory Socket.IO rooms; multi-instance deployments should add `@socket.io/redis-adapter`.
- File storage is local only. `StorageProvider` is the extension point for S3-compatible storage.
- Email receiving (inbound parsing) is not implemented; outbound email and provider delivery-status callbacks are.
- Report downloads are served by the API with a tenant-scoped, authorized endpoint (not public presigned URLs).

---

## 11. Useful commands

```bash
npm run prisma:generate      # regenerate Prisma client
npm run prisma:migrate       # create a migration in dev
npm run prisma:migrate:deploy
npm run prisma:seed
npm run build
npm run start:prod
npm run start:worker
npm test
```

---

## 12. Phase 2 — Security hardening and functional completion

### P0 — Privilege escalation and authentication
- **Permission catalogue locked down:** `POST /permissions` accepts only canonical `resource:action` names from `PERMISSION_CATALOGUE`; wildcards (`*`, `deals:*`) and custom actions are rejected. Canonical permissions can no longer be deleted. All mutations are audited. Roles services also reject granting permissions the caller does not hold.
- **Privileged roles protected by backend:** `ADMIN`/`SUPER_ADMIN` can only be created, renamed, assigned or removed by an authenticated administrator. Enforcement lives in `UsersService`/`RolesService` and uses roles loaded from the DB by `JwtStrategy`, never frontend state. `users:write` alone can no longer grant an admin role.
- **2FA recovery codes are functional:** 8 codes with 80 bits of entropy formatted `XXXXX-XXXXX-XXXXX-XXXXX`, stored as SHA-256 hashes, consumable exactly once via `login.recoveryCode` (atomic `updateMany`). `POST /auth/2fa/recovery-codes/regenerate` re-verifies password + TOTP before replacing all codes. Disabling 2FA revokes all sessions.
- **Email verification enforced:** a global `EmailVerificationGuard` blocks every non-public endpoint for unverified accounts. Self-service exceptions (`/auth/profile`, `/auth/logout`, `/auth/resend-verification`, `/auth/password`, `/users/me`) are explicit via `@AllowUnverified()`. Login returns `emailVerified: false` until verification. Registration no longer auto-claims the registrant's email domain.

### P1 — Sessions, callbacks, transport and isolation
- **WebSockets:** `/notifications` validates the JWT, active session (not revoked, not expired), account status and verified email on connect, revalidates every 60 s, and restricts CORS origins to `FRONTEND_URL`.
- **Email provider callbacks:** require `tenantId` in the signed callback and update messages with `where: { tenantId, providerMessageId }`; unknown messages return 404.
- **Inbound webhooks:** the HMAC secret is always read from the tenant's stored active subscription — never from the caller's `x-webhook-secret` header. Valid events are audited, trigger `MANUAL` workflows configured with `triggerConfig.inboundEvent`, and emit `webhook.inbound.<event>`.
- **Refresh rotation:** old token is linked via `replacedById` and its session revoked; replaying a rotated token revokes the entire token family. `JwtStrategy` enforces `Session.expiresAt`. `logout()` always revokes the current session (identified by the access-token `jti`), with or without a refresh token in the body.
- **Lockout:** expired lockouts self-heal instead of permanently disabling accounts. Auth endpoints have strict per-route `@Throttle` limits.
- **Tenant resolution:** login/forgot-password require `tenantSlug` when an email exists in several tenants. WhatsApp inbound messages are only attributed to a tenant with a matching Integration record (or a deterministic single-tenant configuration); no arbitrary fallback.
- **Uploads:** real signature-based MIME detection (`src/files/mime-detection.ts`) replaces client-declared MIME types; storage extensions are server-derived.
- **User profile updates** are tenant-scoped and audited. Audit failures are logged instead of silently swallowed; previously unaudited mutations (notifications, tasks, workflows, email templates, permissions, verification, 2FA) now write audit rows.
- **Production env validation** rejects development secrets, identical JWT secrets, wildcard frontend origins, the development DB password, and invalid encryption keys. Insecure dev defaults are no longer returned in production config.
- **E2E setup** now uses the same DB credentials as `docker-compose.yml` (`crm` / `crm_password`).

### Functional completion
- Scheduled workflows: repeatable BullMQ jobs (`RUN_SCHEDULED_WORKFLOW`) with cron/`everyMs` validation; worker dispatches them to fresh executions. Added `lead.converted` and `deal.updated` workflow event mappings.
- Notification channels: WHATSAPP notifications are sent through the configured provider and marked SENT/FAILED; PUSH fails explicitly rather than remaining PENDING.
- Analytics caches are invalidated via domain events emitted for Deal/Lead/Customer/Task mutations.
- Reports: `CUSTOM` reports now require `filters.entity`; status/team/owner filters are applied for all entity types; `PATCH /reports/:id` updates metadata and re-queues generation.
- Missing CRUD endpoints added: `GET/PATCH /activities/:id`, `GET /api-keys/:id`, `GET /custom-fields/:id`, `GET /tags/:id`, `GET/DELETE /notifications/:id`, `PATCH /whatsapp/messages/:id/status`.

### Verification performed
- `npm run build` — passes.
- `npx prisma validate` — passes (with `DATABASE_URL` supplied).
- `npm test -- --runInBand` — **18 suites, 67 tests passed** (unit tests only; external services mocked).
- E2E tests were **not executed**: Docker is not available in this environment and no PostgreSQL/Redis instance or `.env` file exists. Run `docker compose up -d`, `docker compose run --rm migrate`, then `RUN_E2E=true npm run test:e2e` in an environment with those services.

### Still outstanding
- AI inference remains deliberately unimplemented (501) — interfaces and encrypted config storage only.
- No client→server WebSocket events; server emits only `notification`. Event bus remains in-process, so multi-instance deployments need Redis pub/sub and a Socket.IO Redis adapter.
- Local file storage only (no S3 provider); inbound email parsing is not implemented.
- Some health/authorization flows (e.g. browser E2E, load testing) were not exercised here.
