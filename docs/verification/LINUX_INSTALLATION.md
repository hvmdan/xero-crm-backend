# Linux installation verification

**Status: NOT VERIFIED**

Date: 2026-11-28.

## Environment

Host platform: Windows 11 (`Microsoft Windows NT 10.0.22631.0`). No native Linux shell was available. `wsl.exe` exists, but `wsl --status`, `wsl --list` and `wsl -e bash -lc 'uname -a'` failed with the WSL usage/error output, indicating no usable installed distribution.

## Documentation reviewed

`docs/INSTALLATION.md` was compared with actual `package.json` scripts, `prisma/` commands, `.env.example`, `docker-compose.yml` and CI configuration. The documented Linux commands are consistent with those files:

```bash
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed
npm run start:dev        # terminal 1
npm run start:worker:dev # terminal 2
cd ../crm-frontend && npm ci && cp .env.example .env && npm run dev
```

Health verification: `http://localhost:3000/api/v1/health`, `/api/docs`, `http://localhost:5173`.

## Not executed

No Linux package-manager install, PostgreSQL/Redis setup, Prisma generation, migration, API/worker/frontend startup, health check, seed, or CRM workflow was executed on Linux. These must not be claimed as passing.

## Required next action

Run the commands above in a clean disposable Linux environment (for example Ubuntu 22.04+ with PostgreSQL 16+ and Redis 6.2+) and record actual results.
