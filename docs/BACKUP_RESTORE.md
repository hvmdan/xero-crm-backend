# Backup and restore

## Backup

Set `DATABASE_URL` and optional `DB_BACKUP_DIR`/`DB_BACKUP_RETENTION_DAYS`, then run:

```bash
bash scripts/backup.sh
```

The script URL-decodes the database password, runs `pg_dump --format=plain --no-owner --no-privileges`, gzips the output into `DB_BACKUP_DIR` (default `./backups`) and deletes files older than the retention window. The backup directory is gitignored except for `.gitkeep`.

`scripts/backup.cron` is an example crontab entry with environment-specific paths that must be adapted. It contains no credentials.

## Restore

```bash
bash scripts/restore.sh backups/crm_YYYYMMDD_HHMMSS.sql.gz
```

Restore is destructive: after a typed `yes` confirmation it drops and recreates the `public` schema before loading the dump. Run `npx prisma migrate deploy` afterwards to ensure the schema is current. Always test against disposable data first.

## Verified drill

A disposable drill previously created a separate temporary database, dumped with `pg_dump -Fc`, restored with `pg_restore --clean --if-exists`, compared row counts across nine tables and dropped the temporary database. All counts matched. The drill script is `scripts/local-phase-r-backup-restore.mjs`; it requires local PostgreSQL binaries and disposable credentials.
