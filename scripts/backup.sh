#!/usr/bin/env bash
# PostgreSQL logical backup using pg_dump. Reads DATABASE_URL from the environment.
set -euo pipefail

BACKUP_DIR="${DB_BACKUP_DIR:-./backups}"
RETENTION_DAYS="${DB_BACKUP_RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"

# Parse postgresql://user:password@host:port/db?schema=public
DB_URL="${DATABASE_URL:?DATABASE_URL is required}"
PROTO="${DB_URL%%://*}"
REST="${DB_URL#*://}"
CREDS="${REST%%@*}"
HOSTPORT_DB="${REST#*@}"
DB_USER="${CREDS%%:*}"
DB_PASS_RAW="${CREDS#*:}"
# URL-decode reserved characters (%40, %3A, etc.) before using PGPASSWORD.
DB_PASS="$(printf '%b' "${DB_PASS_RAW//%/\\x}")"
DB_HOSTPORT="${HOSTPORT_DB%%/*}"
DB_HOST="${DB_HOSTPORT%%:*}"
DB_PORT="${DB_HOSTPORT##*:}"
[ "$DB_PORT" = "$DB_HOSTPORT" ] && DB_PORT=5432
DB_NAME="${HOSTPORT_DB#*/}"
DB_NAME="${DB_NAME%%\?*}"

STAMP="$(date +%Y%m%d_%H%M%S)"
OUT="$BACKUP_DIR/crm_${STAMP}.sql.gz"

export PGPASSWORD="$DB_PASS"
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
  --format=plain --no-owner --no-privileges | gzip -9 > "$OUT"
unset PGPASSWORD

echo "Backup written to $OUT"
find "$BACKUP_DIR" -name 'crm_*.sql.gz' -type f -mtime "+${RETENTION_DAYS}" -print -delete
echo "Retention policy: ${RETENTION_DAYS} days"
