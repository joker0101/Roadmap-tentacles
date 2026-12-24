#!/bin/sh
# Служба резервного копирования (контейнер backup в compose.yaml).
#
#  • раз в 24 часа (BACKUP_INTERVAL_SECONDS) делает копию базы и архив вложений;
#  • каждые 5 секунд проверяет очередь data/backups/.queue — туда кабинет владельца
#    кладёт запросы «сделать бэкап» и «восстановить из бэкапа»;
#  • пишет heartbeat, по которому приложение понимает, что служба работает.
set -u

SCRIPT_DIR="${SCRIPT_DIR:-/tmp/ts}"
export SCRIPT_DIR
export IN_BACKUP_CONTAINER=1
BACKUP_DIR="${BACKUP_DIR:-/data/backups}"
export BACKUP_DIR
INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"
QUEUE="$BACKUP_DIR/.queue"
mkdir -p "$QUEUE"

log() { echo "[backup $(date '+%Y-%m-%d %H:%M:%S')] $*"; }

run_all() {
  sh "$SCRIPT_DIR/backup-db.sh" "$BACKUP_DIR" && sh "$SCRIPT_DIR/backup-attachments.sh" "$BACKUP_DIR"
}

newest_db() {
  ls -1t "$BACKUP_DIR" 2>/dev/null | grep -E '^tentacles-backup-[0-9-]+\.sql$' | head -n 1
}

reply() {
  # $1 — id задачи, $2 — текст результата (ok|... или error|...)
  echo "$2" > "$QUEUE/$1.done.tmp"
  mv -f "$QUEUE/$1.done.tmp" "$QUEUE/$1.done"
}

log "служба запущена, копии хранятся в $BACKUP_DIR, интервал ${INTERVAL} с"

# Heartbeat в отдельном процессе: пока идёт долгий pg_dump или восстановление,
# основной цикл занят, а приложение должно видеть, что служба жива.
( while true; do
    date +%s > "$QUEUE/heartbeat.tmp" && mv -f "$QUEUE/heartbeat.tmp" "$QUEUE/heartbeat"
    sleep 10
  done ) &

while true; do
  date +%s > "$QUEUE/heartbeat"
  # Ответы, которые приложение так и не забрало (например, после ожидания), удаляем через час
  find "$QUEUE" -name '*.done' -mmin +60 -exec rm -f {} + 2>/dev/null || true

  # 1) Запросы из кабинета
  for req in "$QUEUE"/*.req; do
    [ -f "$req" ] || break
    id="$(basename "$req" .req)"
    line="$(head -n 1 "$req" | tr -d '\r')"
    op="${line%% *}"
    arg="${line#* }"
    [ "$op" = "$line" ] && arg=""
    rm -f "$req"
    case "$op" in
      backup)
        if run_all > /tmp/backup-job.log 2>&1; then
          reply "$id" "ok|Резервная копия создана: $(newest_db)"
          log "бэкап по запросу выполнен"
        else
          reply "$id" "error|Не удалось создать бэкап. Подробности в журнале контейнера backup."
          log "ошибка бэкапа по запросу"; cat /tmp/backup-job.log
        fi
        ;;
      restore)
        case "$arg" in
          tentacles-backup-*.sql)
            if sh "$SCRIPT_DIR/restore-db.sh" "$BACKUP_DIR/$arg" --yes > /tmp/backup-job.log 2>&1; then
              reply "$id" "ok|База восстановлена из $arg. Обновите страницу."
              log "восстановление из $arg выполнено"
            else
              reply "$id" "error|Восстановление не выполнено. Подробности в журнале контейнера backup."
              log "ошибка восстановления из $arg"; cat /tmp/backup-job.log
            fi
            ;;
          *) reply "$id" "error|Некорректный файл бэкапа." ;;
        esac
        ;;
      *) reply "$id" "error|Неизвестная операция." ;;
    esac
  done

  # 2) Плановый бэкап раз в INTERVAL секунд (при старте — сразу, если ещё не было)
  now="$(date +%s)"
  last="$(cat "$QUEUE/last-auto" 2>/dev/null || echo 0)"
  case "$last" in ''|*[!0-9]*) last=0 ;; esac
  if [ $((now - last)) -ge "$INTERVAL" ]; then
    echo "$now" > "$QUEUE/last-auto"
    if run_all > /tmp/backup-job.log 2>&1; then
      log "плановый бэкап выполнен: $(newest_db)"
    else
      log "ошибка планового бэкапа"; cat /tmp/backup-job.log
    fi
  fi

  sleep 5
done
