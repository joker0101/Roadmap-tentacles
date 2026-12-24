#!/bin/sh
# Архив вложений ТЕНТАКЛИ: папка data/attachments -> attachments-ГГГГ-ММ-ДД-ЧЧ-ММ.tar.gz
#
# Использование:
#   sh backup-attachments.sh [папка_бэкапов]
# Хранятся последние 7 архивов (BACKUP_KEEP), старые удаляются.
# Переменная ATTACHMENTS_DIR — откуда брать вложения (по умолчанию ./data/attachments).
set -eu

SRC="${ATTACHMENTS_DIR:-./data/attachments}"
DIR="${1:-${BACKUP_DIR:-./data/backups}}"
KEEP="${BACKUP_KEEP:-7}"

if [ ! -d "$SRC" ]; then
  echo "Папка вложений не найдена: $SRC" >&2
  exit 1
fi

mkdir -p "$DIR"
NAME="attachments-$(date +%Y-%m-%d-%H-%M).tar.gz"
while [ -e "$DIR/$NAME" ]; do
  sleep 5
  NAME="attachments-$(date +%Y-%m-%d-%H-%M).tar.gz"
done
TMP="$DIR/.$NAME.tmp"

tar -C "$SRC" -czf "$TMP" .
mv -f "$TMP" "$DIR/$NAME"

ls -1 "$DIR" | grep -E '^attachments-[0-9-]+\.tar\.gz$' | sort -r | tail -n +"$((KEEP + 1))" | while read -r old; do
  rm -f "$DIR/$old"
done

echo "OK: $DIR/$NAME"
