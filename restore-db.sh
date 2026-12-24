#!/bin/sh
# Восстановление базы ТЕНТАКЛИ из бэкапа.
#
# Использование:
#   sh restore-db.sh путь/к/tentacles-backup-ГГГГ-ММ-ДД-ЧЧ-ММ.sql [--yes]
#
# Что происходит на компьютере с Docker (режим «хост»):
#   1. Останавливается приложение (docker compose stop app).
#   2. Внутри контейнера backup текущая база сохраняется отдельной копией (страховка).
#   3. Схемы базы очищаются, дамп загружается через psql.
#   4. Миграции и приложение запускаются обратно.
#
# Внутри контейнера backup (IN_BACKUP_CONTAINER=1) выполняются шаги 2–3 без остановки приложения:
# так восстановление запускается из кабинета владельца.
set -eu

SCRIPT_DIR="${SCRIPT_DIR:-$(cd "$(dirname "$0")" && pwd)}"
FILE="${1:-}"
YES="${2:-}"

if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "Укажите существующий файл бэкапа: sh restore-db.sh путь/к/tentacles-backup-....sql" >&2
  exit 1
fi

NAME="$(basename "$FILE")"
case "$NAME" in
  tentacles-backup-*.sql) ;;
  *) echo "Ожидается файл вида tentacles-backup-ГГГГ-ММ-ДД-ЧЧ-ММ.sql" >&2; exit 1 ;;
esac

if [ "$YES" != "--yes" ]; then
  echo "ВНИМАНИЕ: восстановление заменит ВСЕ текущие данные базы файлом $NAME."
  printf 'Для продолжения введите YES: '
  read -r answer
  [ "$answer" = "YES" ] || { echo "Отменено."; exit 1; }
fi

# ---- Режим «хост» (Docker на компьютере): останавливаем приложение, работу делает контейнер backup ----
if [ "${IN_BACKUP_CONTAINER:-0}" != "1" ] && command -v docker >/dev/null 2>&1; then
  ENVARG=""
  [ -f .env.docker ] && ENVARG="--env-file .env.docker"
  echo "Останавливаем приложение..."
  docker compose $ENVARG stop app
  finish() {
    echo "Запускаем приложение обратно..."
    docker compose $ENVARG run --rm migrate >/dev/null 2>&1 || true
    docker compose $ENVARG up -d app
  }
  trap finish EXIT
  docker compose $ENVARG exec -T backup sh /tmp/ts/restore-db.sh "/data/backups/$NAME" --yes
  echo "Восстановление выполнено: $NAME"
  exit 0
fi

# ---- Режим «контейнер» (или Linux без Docker): psql напрямую ----
# Копируем файл бэкапа во временный: страховочная копия и её очистка не должны затронуть источник.
WORK="$(mktemp 2>/dev/null || echo "/tmp/restore-$$.sql")"
trap 'rm -f "$WORK"' EXIT
cp "$FILE" "$WORK"

echo "Сохраняем текущую базу перед восстановлением..."
BACKUP_DIR="$(dirname "$FILE")" sh "$SCRIPT_DIR/backup-db.sh" "$(dirname "$FILE")"

echo "Отключаем других клиентов базы..."
psql -v ON_ERROR_STOP=1 -q -d "${PGDATABASE:-tentacles}" -c \
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid();" >/dev/null

echo "Очищаем схемы базы..."
psql -v ON_ERROR_STOP=1 -q -d "${PGDATABASE:-tentacles}" -c "
DO \$\$ DECLARE r record; BEGIN
  FOR r IN SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema' LOOP
    EXECUTE format('DROP SCHEMA %I CASCADE', r.nspname);
  END LOOP;
END \$\$;
CREATE SCHEMA public;" >/dev/null

echo "Загружаем $NAME..."
psql -v ON_ERROR_STOP=1 -q -d "${PGDATABASE:-tentacles}" -f "$WORK" >/dev/null
echo "OK: база восстановлена из $NAME"
