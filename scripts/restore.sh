#!/usr/bin/env bash
# Restore a PostgreSQL backup produced by backup.sh.
# Usage: ./scripts/restore.sh ./backups/crm_20260101_020000.sql.gz
set -euo pipefail

FILE="${1:?Usage: restore.sh <backup-file.sql.gz>}"
[ -f "$FILE" ] || { echo "File not found: $FILE" >&2; exit 1; }

DB_URL="${DATABASE_URL:?DATABASE_URL is required}"
REST="${DB_URL#*://}"
CREDS="${REST%%@*}"
HOSTPORT_DB="${REST#*@}"
DB_USER="${CREDS%%:*}"
DB_PASS_RAW="${CREDS#*:}"
# URL-decode reserved characters before using PGPASSWORD.
DB_PASS="$(printf '%b' "${DB_PASS_RAW//%/\\x}")"
DB_HOSTPORT="${HOSTPORT_DB%%/*}"
DB_HOST="${DB_HOSTPORT%%:*}"
DB_PORT="${DB_HOSTPORT##*:}"
[ "$DB_PORT" = "$DB_HOSTPORT" ] && DB_PORT=5432
DB_NAME="${HOSTPORT_DB#*/}"
DB_NAME="${DB_NAME%%\?*}"

export PGPASSWORD="$DB_PASS"
echo "WARNING: this will overwrite all tables in database '$DB_NAME'."
read -r -p "Type 'yes' to continue: " CONFIRM
[ "$CONFIRM" = "yes" ] || { echo "Aborted."; exit 1; }

psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
  -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
gunzip -c "$FILE" | psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1
unset PGPASSWORD

echo "Restore complete. Run 'npx prisma migrate deploy' to ensure schema is current."
