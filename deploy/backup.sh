#!/bin/sh
# Saves the database and the uploaded files once a day, and keeps the last KEEP_DAYS days.
# docker-compose.yml runs this as the "backup" service. "backup.sh once" takes one backup and exits.
set -u
: "${DB_HOST:=db}" "${DB_PORT:=3306}" "${DB_USER:=pgverse}" "${DB_NAME:=pgverse}"
: "${BACKUP_DIR:=/backups}" "${UPLOADS_DIR:=/uploads}" "${KEEP_DAYS:=14}" "${MYSQLDUMP:=mysqldump}"
export MYSQL_PWD="${DB_PASSWORD:-}"

backup() {
  out="$BACKUP_DIR/auto-$(date -u +%Y-%m-%d)"
  [ -d "$out" ] && return 0
  tmp="$out.partial"
  rm -rf "$tmp" && mkdir -p "$tmp" || return 1
  "$MYSQLDUMP" -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" --single-transaction --no-tablespaces "$DB_NAME" > "$tmp/database.sql" || return 1
  if [ -d "$UPLOADS_DIR" ]; then cp -R "$UPLOADS_DIR" "$tmp/uploads" || return 1; fi
  # Renamed only when complete, so a half-written backup is never mistaken for a good one.
  mv "$tmp" "$out" || return 1
  echo "Backup saved to $out"
  ls -1d "$BACKUP_DIR"/auto-????-??-?? | sort -r | tail -n +$((KEEP_DAYS + 1)) | while read -r old; do rm -rf "$old"; done
}

if [ "${1:-}" = once ]; then backup; exit $?; fi
while true; do
  backup || echo "Backup failed, trying again in an hour" >&2
  sleep 3600
done
