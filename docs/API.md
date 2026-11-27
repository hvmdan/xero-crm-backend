# API

## Base URL and conventions

REST prefix: `/api/v1`. Swagger UI: `/api/docs`. Success responses are wrapped as:

```json
{ "success": true, "data": ..., "meta": ..., "timestamp": "...", "path": "..." }
```

List endpoints accept `page`, `limit`, `sortBy`, `sortOrder`, plus module-specific filters. Errors use `{ success:false, statusCode, message, error, path, timestamp }`.

## Authentication

Send `Authorization: Bearer <accessToken>` on protected routes. Public routes include `/auth/register`, `/auth/login`, `/auth/verify-email`, `/auth/refresh`, health endpoints and provider webhooks. See [AUTHENTICATION.md](AUTHENTICATION.md).

## Endpoint groups

| Prefix | Purpose |
|---|---|
| `/auth` | Register, login, refresh, logout, 2FA, password reset, email verification, profile |
| `/users`, `/teams`, `/departments`, `/roles`, `/permissions` | Identity and organization management |
| `/customers`, `/contacts` | Accounts, contacts, tags, assignment and communication timeline |
| `/leads` | Lead CRUD, scoring, qualify/disqualify, conversion |
| `/pipelines`, `/deals` | Sales pipelines, stages, deals, stage history, win/lose |
| `/tasks`, `/activities`, `/notes` | Follow-ups, reminders, timelines, internal notes |
| `/notifications`, `/email`, `/whatsapp` | In-app, email and WhatsApp communication |
| `/files` | Tenant-scoped upload, download and delete |
| `/custom-fields`, `/settings`, `/tags` | Dynamic fields, values and tenant settings |
| `/integrations`, `/api-keys`, `/external` | Credentials vault, scoped keys and business API |
| `/webhooks` | Subscriptions, delivery log, retry, signed inbound receiver |
| `/workflows` | Workflow definitions, executions, manual trigger and retry |
| `/analytics`, `/reports` | Aggregations and CSV/XLSX/PDF exports |
| `/audit-logs` | Tenant-scoped audit trail |
| `/health` | Readiness and liveness probes |

Permissions are declared with `@Permissions('resource:action')` and enforced globally. Tenant and record visibility filters are applied in services.

## Webhooks

Outbound deliveries are HMAC-SHA256 signed with `X-CRM-Signature`, `X-CRM-Event` and `X-CRM-Delivery`. Inbound requests require a subscription for the tenant/event and a valid signature. Optional `x-webhook-id` and `x-webhook-timestamp` headers enable replay protection; when used, the signature covers `<timestamp>.<id>.<raw body>`.

## Business API keys

`/external/*` endpoints authenticate with `x-api-key`. Keys are hashed at rest, scoped, expirable and revocable. Requested scopes cannot exceed the creator's own permissions.
