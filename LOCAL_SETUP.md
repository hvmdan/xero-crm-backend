# Local development setup (disposable data only)

Two projects: this directory is the NestJS backend; `../crm-frontend` is the React/Vite frontend. Both read their own `.env` files. **Never commit or share `.env`.**

## Option A — Docker Compose (preferred when Docker is installed)

```bash
cp .env.example .env
# replace every "replace-with-..." placeholder with a locally generated random value
docker compose up -d postgres redis
docker compose --profile deploy run --rm migrate
npm run prisma:seed
docker compose up -d app worker
```

In `../crm-frontend`:

```bash
cp .env.example .env
npm install
npm run dev
```

- API: `http://localhost:3000/api/v1`
- Swagger: `http://localhost:3000/api/docs`
- Health: `http://localhost:3000/api/v1/health`
- Frontend: `http://localhost:5173`

## Option B — Native Windows (no Docker)

PostgreSQL 19 is installed at `C:\Program Files\PostgreSQL\19` but its existing cluster requires an unknown password. Create a **separate disposable cluster** instead of reusing it:

```powershell
$pg = 'C:\Program Files\PostgreSQL\19\bin'
$data = "$env:TEMP\opencode\crm-phase-n-pgdata"
& "$pg\initdb.exe" -D $data -U crm --auth=trust --encoding=UTF8
& "$pg\pg_ctl.exe" -D $data -l "$data\server.log" -o '-p 55432 -h 127.0.0.1' -w start
& "$pg\createdb.exe" -h 127.0.0.1 -p 55432 -U crm crm_phase_n
```

Redis can be installed with Chocolatey (`choco install redis-64`) or run from a portable Redis for Windows distribution. Start it on port 6379 with no password for local development only.

Backend `.env` (placeholders shown — generate real random values locally):

```dotenv
NODE_ENV=development
DATABASE_URL=postgresql://crm:crm_password@127.0.0.1:55432/crm_phase_n?schema=public
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=
JWT_ACCESS_SECRET=<locally generated 48-byte hex>
JWT_REFRESH_SECRET=<different locally generated 48-byte hex>
WEBHOOK_SIGNING_SECRET=<locally generated hex>
ENCRYPTION_KEY=<locally generated 32-byte hex>
FRONTEND_URL=http://localhost:5173,http://localhost:4200
MAIL_DRIVER=json
```

Frontend `.env`:

```dotenv
VITE_API_BASE_URL=http://localhost:3000/api/v1
```

Then, in two separate terminals:

```bash
npm run prisma:migrate:deploy
npm run prisma:seed
npm run start:dev      # terminal 1: HTTP API
npm run start:worker:dev  # terminal 2: BullMQ worker
```

The frontend dev server runs from `../crm-frontend` with `npm run dev`.

## Safety rules

- Use only disposable databases and locally generated secrets.
- Never connect to a production database or send real email/WhatsApp messages.
- `MAIL_DRIVER=json` keeps SMTP output local.
- Check `docker compose ps`, `/api/v1/health`, and Swagger before running integration tests.
