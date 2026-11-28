# macOS installation verification

**Status: NOT VERIFIED**

Date: 2026-11-28.

## Environment

The available host is Windows 11. No macOS machine or macOS VM was available. No macOS command was executed.

## Documentation reviewed

`docs/INSTALLATION.md` documents:

```bash
brew install postgresql@16 redis
brew services start postgresql@16 redis
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed
npm run start:dev        # terminal 1
npm run start:worker:dev # terminal 2
cd ../crm-frontend && npm ci && cp .env.example .env && npm run dev
```

The commands match the actual npm scripts and environment template. Homebrew service names and shell defaults were not validated on macOS.

## Not executed

Prerequisites, PostgreSQL, Redis, environment configuration, Prisma generation, migrations, API/worker/frontend startup, health endpoints, seed and CRM workflows were not executed on macOS.

## Required next action

Run the documented procedure on a clean disposable macOS environment and record actual command output and health results.
