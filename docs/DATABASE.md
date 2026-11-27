# Database

## Prisma schema

`prisma/schema.prisma` defines PostgreSQL models, enums and relations. Every tenant-scoped table carries `tenantId` and typically cascades from `Tenant`. Customer, Lead and Deal carry `ownerId`/`teamId`; related records reference one or more of those parents.

## Migrations

One initial migration exists in `prisma/migrations/`. It contains only table/index/constraint creation and no destructive statements.

```bash
npm run prisma:generate       # generate Prisma Client after install
npm run prisma:migrate:deploy # apply migrations (production/CI)
npm run prisma:migrate        # interactive dev migration
npx prisma validate
npx prisma migrate status
```

Docker Compose runs `npx prisma migrate deploy` in a one-shot `migrate` service before `app` and `worker` start. No seed service is defined.

## Seeding

`npm run prisma:seed` runs `prisma/seed.ts`. It creates the demo tenant, seeded permissions/roles, a default pipeline and an administrator. Credentials come from `SEED_TENANT_SLUG`, `SEED_TENANT_NAME`, `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`. The seed upserts the admin and **resets the password hash on every run**. It prints the email only, never the password.

## Backup and restore

Use `scripts/backup.sh` and `scripts/restore.sh` with `DATABASE_URL` set. `restore.sh` drops and recreates the `public` schema after a typed `yes` confirmation and is destructive. See [BACKUP_RESTORE.md](BACKUP_RESTORE.md).

## Safety notes

- Prisma constraint errors are mapped to safe messages; column names are not returned to clients.
- Core mutations use transactions where multiple rows must change together (lead conversion, deal moves, auth token rotation, custom-field values, logout revocation).
- Cross-tenant writes require tenant-scoped lookups before mutation.
- Backups must be stored outside the repository; `backups/` is gitignored except for `.gitkeep`.
