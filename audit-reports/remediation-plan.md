# Phase M — Dependency remediation plan

Baseline: `npm audit --json` saved to `audit-reports/npm-audit-backend-before.json` (30 advisories: 12 high, 15 moderate, 3 low). Node v26.13.1, npm 11.20.0, engine `>=18.17`.

## Classification

| Package | Severity | Installed | Path | Direct/prod? | Action | Rationale |
|---|---|---|---|---|---|---|
| `qs` | moderate | 6.14.3 | body-parser/express → qs | transitive, prod | **Safe override to 6.17.1** | Same major; superset already used by supertest; no API change |
| `file-type` | moderate | 20.4.1 | @nestjs/common → file-type | transitive, prod | **Override to 21.3.2 (verified)** | Nest's `FileTypeValidator` only calls `fileTypeFromBuffer` via dynamic import; stable API; app uses its own MIME detection |
| `multer` | high | 1.4.5-lts.2 (direct), 2.0.2 (nested in platform-express) | both | direct + transitive, prod | **Upgrade direct to 2.5.0 + override nested to 2.5.0** | Same major as Nest's nested copy; only `memoryStorage` is used directly; API verified by build + new compatibility test |
| `@nestjs/*` core/platform/websockets/testing/core | moderate/high | 10.4.22 | core packages | direct, prod | **Defer — major upgrade to 12.x** | Nest major upgrade required; high regression risk |
| `@nestjs/config`, `@nestjs/swagger` | high | 3.3.0 / 7.4.2 | direct | direct, prod | **Defer — major upgrade** | Required versions are 12.x |
| `body-parser` | high | 1.20.4 | platform-express → body-parser | transitive, prod | **Defer — coupled to Nest major** | Fix requires platform-express 12.x |
| `nodemailer` | high | 6.10.1 | direct | direct, prod | **Defer — major upgrade to 10.6.1** | Large API surface; needs dedicated migration and SMTP sandbox tests |
| `exceljs` / `uuid` | moderate | 4.4.0 / via | direct/transitive, prod | **Defer** | npm's fix is a downgrade to exceljs 3.4.0; not acceptable |
| js-yaml, lodash, ajv, glob, minimatch, picomatch, tmp, webpack, inquirer, external-editor, @angular-devkit/*, @nestjs/cli, @nestjs/schematics | moderate/high/low | dev tree | dev only | **Defer — major CLI upgrade** | Dev tooling; no production exposure; requires Nest CLI 12 migration |

No `--force`, no lockfile deletion, no core downgrades.

## Verification gates after each group

`npm install` → `npm ls` → `npm run build` → `npm test -- --runInBand` → `npx prisma validate` → `npm audit --audit-level=moderate`.

Frontend dependencies are unchanged; frontend checks are run at the end only.
