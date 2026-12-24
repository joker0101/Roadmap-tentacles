#!/bin/sh
# Резервная копия базы данных ТЕНТАКЛИ (pg_dump).
#
# Использование:
#   sh backup-db.sh [папка_бэкапов]
# Имя файла: tentacles-backup-ГГГГ-ММ-ДД-ЧЧ-ММ.sql. Хранятся последние 7 копий (BACKUP_KEEP), старые удаляются.
#
# Подключение берётся из переменных PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE
# (в compose они заданы для контейнера backup; на своём компьютере задайте их сами).
set -eu

SCRIPT_DIR="${SCRIPT_DIR:-$(cd "$(dirname "$0")" && pwd)}"
DIR="${1:-${BACKUP_DIR:-./data/backups}}"
KEEP="${BACKUP_KEEP:-7}"

mkdir -p "$DIR"
NAME="tentacles-backup-$(date +%Y-%m-%d-%H-%M).sql"
# Уже существующую копию не перезаписываем (например, страховочная копия перед восстановлением):
# ждём начала следующей минуты, чтобы имя стало уникальным.
while [ -e "$DIR/$NAME" ]; do
  sleep 5
  NAME="tentacles-backup-$(date +%Y-%m-%d-%H-%M).sql"
done
TMP="$DIR/.$NAME.tmp"

# --clean --if-exists: дамп сам удалит старые объекты перед восстановлением.
pg_dump --no-owner --no-privileges --clean --if-exists -f "$TMP"
mv -f "$TMP" "$DIR/$NAME"

# Оставляем только KEEP самых новых копий (имена сортируются по дате).
ls -1 "$DIR" | grep -E '^tentacles-backup-[0-9-]+\.sql$' | sort -r | tail -n +"$((KEEP + 1))" | while read -r old; do
  rm -f "$DIR/$old"
done

echo "OK: $DIR/$NAME"
