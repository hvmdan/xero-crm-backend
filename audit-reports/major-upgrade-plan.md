# Deferred major dependency upgrades

These advisories remain after Phase M. They require breaking major changes and were deliberately not forced.

## 1. NestJS 10 → 12 (core, platform-express, platform-socket.io, websockets, testing)

Affects: `@nestjs/core`, `@nestjs/platform-express`, `@nestjs/platform-socket.io`, `@nestjs/websockets`, `@nestjs/testing`, transitive `body-parser`.

Why deferred: the entire application is built on NestJS 10 APIs; upgrading requires a coordinated migration of guards, interceptors, WebSockets, Throttler and testing utilities, followed by full E2E verification against PostgreSQL and Redis.

Plan: on a disposable branch, upgrade all `@nestjs/*` runtime packages together, run `npm run build`, `npm test`, and E2E with live services; verify HTTP validation, multipart uploads, RBAC and Socket.IO handshake; then review behavior changes before merging.

## 2. `@nestjs/config` 3 → 12 and `@nestjs/swagger` 7 → 12

Affects transitive `lodash` and `js-yaml` advisories. These are coupled to the NestJS major upgrade and should be migrated in the same branch.

## 3. `nodemailer` 6 → 10

Affects SMTP command-injection and address-parsing advisories. Plan: upgrade in isolation, verify `createTransport`/`sendMail` behavior with MailHog (no real recipients), confirm template rendering and disableFileAccess defaults, then run email unit tests and a sandbox send.

## 4. `@nestjs/cli` 10 → 12 (development only)

Affects `ajv`, `glob`, `minimatch`, `picomatch`, `tmp`, `webpack`, `inquirer`, `external-editor` and `@angular-devkit/*`. Development tooling only; no production exposure. Migrate after the runtime NestJS upgrade.

## 5. `exceljs` 4 → 3 (npm suggests a downgrade)

The advisory's only "fix" is moving to an older major, which is not acceptable. Plan: evaluate maintained alternatives or a patched release before changing report generation.

No forced upgrade, lockfile deletion, or advisory suppression was used in Phase M.
