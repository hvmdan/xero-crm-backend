# Changelog

All notable changes to Xero CRM are documented here. This file uses an "Unreleased" section for prepared work.

## Unreleased

### Enterprise hardening (2026-12-03)

- CI now runs against live `postgres:16` and `redis:7` service containers on every push/PR: build, Prisma validation, unit tests, `prisma migrate deploy` and the E2E suite.
- Added Prometheus metrics (`GET /api/v1/metrics`), per-request `x-request-id` correlation and structured access logging.
- Swagger UI is disabled by default in production (opt in with `ENABLE_SWAGGER=true`); added `METRICS_ENABLED`; production config validation now rejects `WEBHOOK_ALLOW_PRIVATE_HOSTS=true`.
- Refreshed deployment, release-checklist and README documentation; aligned the default app name to "Xero CRM".
- Added a `v*`-tagged release workflow (`release.yml`) that builds and publishes a GitHub Release, plus `docs/RELEASING.md` describing the versioning and tag strategy.
- Added structured JSON logging for the API and worker (`LOG_FORMAT=json`, the production default), BullMQ queue depth/failure gauges on `/api/v1/metrics`, and W3C `traceparent` correlation (`x-trace-id`); documented in `docs/OBSERVABILITY.md`.
- Added README badges and a documentation index.

### Prepared for open-source release

- Added MIT license (Copyright (c) 2026 hvmdan1), `.env.example` templates, architecture/installation/configuration/database/API/authentication/multi-tenancy/permissions/deployment/backup/troubleshooting documentation, contribution standards, code of conduct, security policy, issue/PR templates and changelog.
- Completed repository secret/history scan; no probable real secrets were found in tracked history.
- Recorded the owner decision to keep the "Xero CRM" name for now and accept the residual trademark risk.
- Manual audit follow-up: enforced TEAM record visibility on AI endpoints, fixed `Infinity` activity messages, refreshed AI Swagger summaries, fixed related-relation visibility predicates, hardened related-resource mutations, made BullMQ enqueue fail fast when Redis is unavailable, and added regression coverage.

## Phase X — deterministic AI capabilities

- Implemented the AI endpoints `/ai/score-lead`, `/ai/summarize` and `/ai/recommend` with a deterministic, rule-based provider (`RuleBasedAiProvider`); no external AI API key is required.
- Replaced the previous `501 Not Implemented` readiness stubs; `/ai/status` now reports `implemented: true`.
- Added unit coverage for the provider and service (`src/ai/ai.service.spec.ts`).

## Phase U — essential CRM completion

- Added owner/team record visibility with default tenant-wide behavior and administrator bypass.
- Added custom-field rendering and value persistence to Customer, Lead, Deal, Contact and Task forms.
- Added visibility-aware reports and workflow executions.

## Phase T — security closure

- Encrypted webhook secrets at rest, added opt-in replay protection, SSRF-safe delivery and WhatsApp tenant credentials.

## Phase S — compatibility

- Upgraded NestJS to the patched 11.1.18 line; achieved zero dependency advisories.
- Added Redis throttler storage, explicit trust proxy and health readiness semantics.

## Phase R — hardening

- Added per-type custom-field validation, suspended-tenant rejection, 2FA lockout fixes, private notification rooms, safe file deletion and high-severity dependency remediation.

Earlier phase history is preserved in `crm-frontend/AUDIT.md` and the Git log.
