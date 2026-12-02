# Public release checklist

Updated 2026-12-03. The repositories are now pushed to GitHub (`hvmdan/xero-crm-backend`, `hvmdan/xero-crm-frontend`) and CI runs migrations plus E2E against live PostgreSQL and Redis.

## Blocker status

| Blocker | Status | Evidence |
|---|---|---|
| A — Project name / trademark | EXTERNAL LEGAL ACTION REQUIRED | `docs/NAME_AND_TRADEMARK_REVIEW.md`; owner accepted the risk and kept the name, but no legal clearance was obtained |
| B — MIT license ownership | VERIFIED | `LICENSE` now states `Copyright (c) 2026 hvmdan1`; owner confirmation recorded in `docs/LICENSE_OWNERSHIP_REVIEW.md` |
| C — Linux installation | NOT VERIFIED | `docs/verification/LINUX_INSTALLATION.md`; no usable Linux distribution |
| D — macOS installation | NOT VERIFIED | `docs/verification/MACOS_INSTALLATION.md`; no macOS host |
| E — Docker runtime | NOT VERIFIED | `docs/verification/DOCKER_RUNTIME.md`; Docker CLI absent; Compose and frontend image reviewed statically |
| F — Redis 6.2+ compatibility | VERIFIED IN CI | `docs/verification/REDIS_COMPATIBILITY.md`; CI runs against `redis:7` and the E2E suite passes. Local dev host was Redis 5. |
| G — SMTP | VERIFIED (local disposable) | `docs/verification/SMTP_VERIFICATION.md`; 10/10 local SMTP checks |
| H — WhatsApp / Meta | EXTERNAL ACTION REQUIRED | `docs/verification/WHATSAPP_META_VERIFICATION.md`; no disposable Meta credentials |
| Security follow-up | VERIFIED / documented | `docs/SECURITY_FOLLOWUP_W1.md`; visibility, mutation, relation and queue defects fixed with regressions |

## Repository decisions

- [x] Backend and frontend remain separate; all history preserved; no destructive consolidation.
- [x] Backend and frontend pushed to GitHub (`hvmdan/xero-crm-backend`, `hvmdan/xero-crm-frontend`); no formal tagged release published yet.
- [x] MIT license and `package.json` license metadata consistent in both repositories.
- [x] Owner accepted Xero CRM name risk; legal clearance remains external.

## Hygiene

- [x] Full-history secret scan: 0 suspicious blobs in both repositories.
- [ ] Rotate any local `.env` credential that might be reused publicly.
- [x] `.env`, logs, uploads, backups, dumps and generated artifacts gitignored.
- [x] `.env.example` files contain placeholders and documented variables only.
- [x] Issue/PR templates and private security reporting configured.
- [ ] Confirm no real customer data in fixtures/docs/screenshots.

## Verification

- [x] Backend build, Prisma validation, unit tests, E2E, audit.
- [x] CI (`.github/workflows/ci.yml`) applies `prisma migrate deploy` and runs the E2E suite against live `postgres:16` + `redis:7` service containers on every push/PR.
- [x] Frontend Vitest suite, typecheck, production build, audit.
- [x] Windows fresh-checkout install verification (Phase V).
- [x] Local SMTP and related-resource visibility regressions.
- [ ] Linux/macOS fresh-checkout execution.
- [ ] Docker Compose runtime test and frontend image smoke.
- [ ] Redis 6.2+ job lifecycle test on a real long-running host (CI covers a short-lived `redis:7` run).
- [ ] Real Meta provider verification.

## Known limitations

1. API keys, scheduled workflows, queue workers and webhook handlers are tenant-wide system actors.
2. Analytics remain tenant-wide aggregates.
3. Docker Compose runtime and real Meta delivery are unverified; Redis 6.2+ is verified in CI (`redis:7`).
4. Real SMTP provider delivery is unverified; only local SMTP transport behavior was tested.
5. Xero name trademark clearance is not a technical task and remains an external legal blocker.

## Go/no-go

Do not publish until legal/name acceptance is documented by the owner, unresolved OS/Docker/Redis/provider checks are resolved or explicitly accepted, and the final secret scan is repeated on the release commit.
