# Changelog

All notable changes to Xero CRM are documented here. This file uses an "Unreleased" section for prepared work.

## Unreleased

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
