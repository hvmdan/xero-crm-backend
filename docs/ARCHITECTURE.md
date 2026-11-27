# Architecture

## Repositories

Xero CRM uses two independent Git repositories:

- `CRM/` — this backend repository (NestJS + Prisma).
- `../crm-frontend/` — React/Vite SPA.

They are intentionally kept separate to preserve history and independent release cycles. There is no plan to consolidate them destructively. A future monorepo migration would need a history-preserving subtree/submodule proposal and explicit contributor approval.

## Backend modules

| Area | Modules |
|---|---|
| Identity | `auth`, `users`, `roles`, `permissions`, `teams`, `departments` |
| CRM records | `customers`, `contacts`, `leads`, `pipelines`, `deals`, `tasks`, `activities`, `notes` |
| Productivity | `calendar` is frontend-only, derived from task due dates and activity timestamps |
| Communication | `notifications`, `email`, `whatsapp` |
| Administration | `custom-fields`, `integrations`, `webhooks`, `files`, `audit-logs`, `analytics`, `reports`, `ai` |
| Infrastructure | `prisma`, `redis`, `queue`, `health`, `common` |

`src/worker.ts` bootstraps a separate BullMQ application context. It never listens on HTTP; only `src/main.ts` starts the API server.

## Request pipeline

1. Express/Nest global prefix `/api/v1`, Helmet, CORS allow-list, raw body capture for signatures.
2. Global guards in order: `JwtAuthGuard`, `EmailVerificationGuard`, `RbacGuard`, `ThrottlerGuard`.
3. Global `ValidationPipe` with whitelist, `forbidNonWhitelisted` and transformation.
4. Controller/service methods scoped by `tenantId` from the validated JWT.
5. `ResponseInterceptor` wraps success responses as `{ success, data, meta?, timestamp, path }`.
6. `AllExceptionsFilter` maps known errors to safe messages; Prisma internals are not returned.

## Data model

Prisma schema is in `prisma/schema.prisma`. Every tenant-scoped table carries `tenantId`. Customer, Lead and Deal carry `ownerId` and `teamId`; related records inherit visibility through their parent relation. `Tenant.settings` is a JSON column used for structured settings such as `recordVisibility`.

## Multi-tenancy and visibility

Tenant isolation is enforced by including `tenantId` in every scoped query. Record visibility is layered on top:

- Default `ALL`: tenant-wide access, preserving legacy behavior.
- Opt-in `TEAM`: owner, team membership or unassigned records; administrators bypass.

See [MULTI_TENANCY.md](MULTI_TENANCY.md) and [PERMISSIONS.md](PERMISSIONS.md).

## Background jobs

`QueueService` defines BullMQ queues for email, reminders, workflows, webhooks, WhatsApp and reports. The worker registers processors with a default policy of five attempts and exponential backoff. Side-effecting jobs are not fully idempotent; webhook delivery uses stale-job guards and manual retry reset, but general workflow action idempotency remains a limitation.

## Authentication

Access tokens are memory-only in the frontend; a page reload requires re-login. Refresh tokens are stored server-side and rotated with replay detection. See [AUTHENTICATION.md](AUTHENTICATION.md).

## Frontend

The SPA derives REST and WebSocket URLs from `VITE_API_BASE_URL`. It uses TanStack Query for server state, React Hook Form + Zod for validation, and shared components for forms/tables/dialogs. Custom fields are rendered dynamically for Customer, Lead, Deal, Contact and Task forms.

## Explicit system actors

API keys, scheduled workflows, queue workers and webhook handlers operate with tenant-wide access. They are not bound to an employee's team visibility. This is documented, not hidden.
