# Public release checklist

This checklist is local preparation only. Do not create a GitHub remote, push, publish or deploy as part of this work.

## Repository decisions

- [x] Keep backend and frontend as separate repositories; preserve all history. No destructive consolidation.
- [x] Verify both HEAD commits and clean status before release preparation.
- [x] Verify no remotes are configured.
- [ ] Confirm copyright holder/year and replace the placeholders in both `LICENSE` files.
- [ ] Obtain Xero CRM name/trademark clearance or rename the project before public release.
- [ ] If consolidation is later chosen, prepare a history-preserving proposal (subtree/submodule) and get contributor approval.

## Hygiene

- [x] Scan tracked files and full Git history for probable secrets with `node scripts/secret-scan.mjs .` (no probable real secrets found).
- [ ] Rotate any credential that was ever used in a local `.env` if it might be reused publicly.
- [x] `.env`, logs, uploads, backups, dumps, `node_modules`, `dist` and generated artifacts are gitignored.
- [x] `.env.example` files contain placeholders only and cover all supported variables.
- [x] Issue templates direct security reports to the private process.
- [ ] Confirm no real customer data exists in fixtures, docs or screenshots.

## Documentation

- [x] README in both repositories.
- [x] ARCHITECTURE, INSTALLATION, CONFIGURATION, DATABASE, API, AUTHENTICATION, MULTI_TENANCY, PERMISSIONS, DEPLOYMENT, BACKUP_RESTORE, TROUBLESHOOTING.
- [x] CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, CHANGELOG, release checklist.
- [x] Windows fresh-checkout verification: cloned both local repositories with no origin remote, ran `npm ci`, Prisma generate/migrate status, backend build, 231 unit tests, 4 E2E tests, frontend typecheck/build, and started the cloned API on port 3005 with a healthy response. Linux/macOS commands are documented but were not executed on those operating systems.
- [ ] Add genuine screenshots only if available; do not fabricate them.

## Verification

- [x] Backend unit tests, E2E, build, Prisma validation and audit (see CHANGELOG/AUDIT.md).
- [x] Frontend typecheck, build and audit.
- [x] Backup/restore drill with disposable data.
- [ ] Docker Compose runtime test (Docker CLI unavailable during preparation).
- [ ] Redis 6.2+ job lifecycle test (local Redis 5 only during preparation).
- [ ] Real SMTP and Meta tests with disposable provider accounts.

## Known limitations to publish

1. API keys, scheduled workflows, queue workers and webhook handlers act as tenant-wide system actors.
2. Some related-resource creation paths need stronger user-context enforcement.
3. Analytics remain tenant-wide aggregates.
4. Docker runtime is not verified.
5. Redis 6.2+ compatibility is not verified locally.
6. Real SMTP and Meta delivery are not verified.

## Go/no-go

Do not make the repository public until the trademark/ownership items, fresh-checkout installation verification and unresolved infrastructure checks are resolved or explicitly accepted and documented.
