# Public release checklist

Local preparation only. Do not create a GitHub remote, push, publish or deploy as part of this work. Updated 2026-12-01 (Phase X).

## Blocker status

| Blocker | Status | Evidence |
|---|---|---|
| A — Project name / trademark | **OWNER DECISION — KEEP FOR NOW** | `docs/NAME_AND_TRADEMARK_REVIEW.md`; Xero Limited claims the Xero mark for accounting software; owner chose to keep "Xero CRM" for now and accepts the residual trademark risk |
| B — MIT license ownership | **CONFIRMED** | `docs/LICENSE_OWNERSHIP_REVIEW.md`; owner confirmed `Copyright (c) 2026 hvmdan1`; placeholders replaced in both `LICENSE` files |
| C — Linux installation | **NOT VERIFIED** | `docs/verification/LINUX_INSTALLATION.md`; no usable Linux shell/distro |
| D — macOS installation | **NOT VERIFIED** | `docs/verification/MACOS_INSTALLATION.md`; no macOS host |
| E — Docker runtime | **NOT VERIFIED** | `docs/verification/DOCKER_RUNTIME.md`; Docker CLI absent |
| F — Redis 6.2+ compatibility | **NOT VERIFIED** | `docs/verification/REDIS_COMPATIBILITY.md`; Redis 5 locally; Redis 7 provisioning failed |
| G — SMTP | **VERIFIED (local disposable)** | `docs/verification/SMTP_VERIFICATION.md`; 10/10 local SMTP checks passed, no external credentials |
| H — WhatsApp / Meta | **EXTERNAL ACTION REQUIRED** | `docs/verification/WHATSAPP_META_VERIFICATION.md`; no disposable Meta credentials |
| Security follow-up | **VERIFIED / documented** | `docs/SECURITY_FOLLOWUP_W1.md`; one exploitable gap fixed, 14/14 regression |

## Repository decisions

- [x] Keep backend and frontend separate; preserve all history; no destructive consolidation.
- [x] Verify HEAD commits, clean status and absence of remotes before each phase.
- [x] Confirm copyright holder/year and replace placeholders in both `LICENSE` files (`Copyright (c) 2026 hvmdan1`).
- [x] Owner decided to keep the "Xero CRM" name for now (residual trademark risk accepted).
- [ ] If consolidation is later chosen, prepare a history-preserving proposal and get approval.

## Hygiene

- [x] Full-history secret scan with `node scripts/secret-scan.mjs .` — 0 suspicious blobs in both repositories.
- [ ] Rotate any local `.env` credential that might be reused publicly.
- [x] `.env`, logs, uploads, backups, dumps, `node_modules`, `dist` and generated artifacts gitignored.
- [x] `.env.example` files contain placeholders only and cover supported variables.
- [x] Issue templates direct security reports to private reporting.
- [ ] Confirm no real customer data exists in fixtures, docs or screenshots.

## Documentation and verification

- [x] README, architecture, installation, configuration, database, API, authentication, multi-tenancy, permissions, deployment, backup/restore, troubleshooting and release checklist in both repositories.
- [x] Windows fresh-checkout verification (Phase V): `npm ci`, Prisma generate/migrate, 231 unit tests, 4 E2E tests, frontend typecheck/build, healthy cloned API.
- [x] Backend unit tests, E2E, build, Prisma validation and fresh audits after Phase W1 changes.
- [x] Local SMTP verification (10/10).
- [x] Related-resource visibility regression (14/14).
- [x] Deterministic AI endpoints (`/ai/score-lead`, `/ai/summarize`, `/ai/recommend`) implemented with rule-based logic and covered by unit tests (43 suites / 242 tests).
- [x] Backend CI pins npm 11 so the lockfile-backed `npm ci` install passes on GitHub Actions.
- [ ] Linux/macOS fresh-checkout execution.
- [ ] Docker Compose runtime test.
- [ ] Redis 6.2+ job lifecycle test.
- [ ] Real Meta provider verification.

## Known limitations to publish

1. API keys, scheduled workflows, queue workers and webhook handlers act as tenant-wide system actors.
2. Related-resource creation paths are now visibility-enforced; system actors remain intentional bypasses.
3. Analytics remain tenant-wide aggregates.
4. Docker runtime is not verified.
5. Redis 6.2+ compatibility is not verified locally.
6. Real SMTP provider and Meta delivery are not verified; only local SMTP transport behavior was tested.

## Go/no-go

Ownership is confirmed. The owner chose to keep the "Xero CRM" name for now and accepts the residual trademark risk. Do not make the repository public until the unresolved OS/Docker/Redis/provider checks are resolved or explicitly accepted and documented.
