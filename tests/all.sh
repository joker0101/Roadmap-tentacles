#!/usr/bin/env bash
# Полный прогон тестов из репозитория (8.2.7, шаг 3). Запуск:
#   BROWSER_MODULES=/путь/к/node_modules CHROME_PATH=/путь/к/chromium \
#   URL=http://127.0.0.1:8080 DATABASE_URL=… WORKSPACE_SETUP_CODE=… \
#   [STACK_RESET='команда сброса стенда'] bash tests/all.sh
# Требования: запущенный сервер по URL; переменные окружения из tests/*.mjs (см. комментарии в файлах);
# для браузерных тестов — BROWSER_MODULES и CHROME_PATH (без них прогон останавливается, а не пропускает).
# STACK_RESET — необязательная команда, которая перед каждым браузерным тестом сбрасывает базу стенда.
# MAIL_QUEUE=1 — добавить сценарий очереди писем (нужен второй запуск сервера; см. tests/mail-queue.mjs).
# Выход: 0 — все блоки OK; 1 — есть падения (список в конце).
set -u
cd "$(dirname "$0")/.."
URL="${URL:-http://127.0.0.1:8080}"
N="${N:-6}"
if [ -z "${BROWSER_MODULES:-}" ] || [ -z "${CHROME_PATH:-}" ]; then
  echo "ОСТАНОВЛЕНО: браузерные тесты требуют BROWSER_MODULES и CHROME_PATH (иначе часть прогона пройдёт вхолостую)."; exit 2
fi
export BROWSER_MODULES CHROME_PATH
fails=(); blocks=0
reset() { [ -n "${STACK_RESET:-}" ] && bash -c "$STACK_RESET" >/dev/null 2>&1; }
run() { # run <имя> <команда...>
  local name="$1"; shift; blocks=$((blocks + 1))
  echo "== $name"
  local out rc; out=$(timeout 170 "$@" 2>&1); rc=$?
  echo "$out" | tail -"$N"
  [ "$rc" = 0 ] || { echo "FAIL $name (код $rc)"; fails+=("$name"); }
}
browser() { reset; run "$1" node "tests/$1.mjs" "$URL"; }

# Браузерные сценарии (порядок как в стенде 8.2.7).
for t in edit-during-save rename-sync sync-new-map owner-sees-private password-mail recovery-notify pre-encryption-status guest-local-only calendar-picker calendar-view ring-progress ollama-offline-fallback ai-consent-gate ai-develop-tree ai-build ai-new-maps ai-names ai-integration ai-chat-multiturn translate-selection translate-node translate-map icon-picker-no-network ai-not-logged export-client-only gantt-view backgrounds-gallery confetti-once live-drag-realtime ring-count project-ready-100 templates-on-start calendar-placement no-external-site history-window pwa-offline command-palette hotkeys push-no-content ai-agent-cycle ai-about-selected ai-greeting ai-warmup ai-chat-draggable per-user-background blueprint-orthogonal blueprint-signal gpu-status sync-offline-chain ai-context connection-status magnetic-threshold magnetic-drop-touch ai-long-task-sync sync-offline-copy ai-task-limits depth-limit depth-ui mobile-layout touch-drag pinch-zoom long-press-menu text-selection-translate mobile-polish drag-subtree-cdp drag-insert-cdp sibling-push-cdp no-jump-without-frame-cdp drag-release-4d drag-release-pc ui-8-2-4 ai-placement ai-actions changelog-modal sync-banner-place ai-hundred-subtasks encrypt-all accounts devices-comments realtime-sync integration owner-flow no-user-seed autocheck cancel-window email-change login-notify qr-login questionnaire readonly-view recovery-code recovery-matrix threshold survey-cdp start-survey-cdp svg-icon-cdp icon-bulk-cdp layout-sides-cdp log-app-cdp branch-sway-cdp; do
  [ -f "tests/$t.mjs" ] && browser "$t" || { blocks=$((blocks + 1)); echo "== $t"; echo "FAIL $t (файла нет)"; fails+=("$t"); }
done

# Сценарии через tsx (tests/*.mjs, которым нужны алиасы @/ — через npx tsx, не node).
for t in templates-create mutation-guard mutation-leftover ai-catalog drag-insert-smooth mutation-structure ai-links-filter; do
  blocks=$((blocks + 1)); run "tsx:$t" npx tsx "tests/$t.mjs"
done

# Юнит-тесты и проверки без браузера.
blocks=$((blocks + 1)); run "node:ai-limits-echo" node --experimental-strip-types tests/ai-limits-echo.mjs
blocks=$((blocks + 1)); run "node:crypto+recovery" node --test tests/crypto.mjs tests/recovery-flow.mjs
blocks=$((blocks + 1)); run "node:stage-5-8" node --import ./tests/ts-resolve.mjs --test tests/stage-5-8.mjs
blocks=$((blocks + 1)); run "backup-status" node tests/backup-status.mjs "$URL"

# Очередь писем — только по флагу (отдельный запуск сервера).
if [ "${MAIL_QUEUE:-0}" = 1 ]; then
  echo "== mail-queue (см. tests/mail-queue.mjs: нужен второй запуск сервера)"
  blocks=$((blocks + 1)); run "mail-queue" node tests/mail-queue.mjs "${MAIL_QUEUE_URL:-http://127.0.0.1:3100}" fail
fi

# Повторяемость: кольцо прогресса ×20.
echo "== ring-progress ×20"
ring_fail=0
for i in $(seq 20); do reset; out=$(timeout 170 node tests/ring-progress.mjs "$URL" 2>&1) || ring_fail=$((ring_fail + 1)); done
echo "ring-progress: падений $ring_fail из 20"
[ "$ring_fail" = 0 ] || fails+=("ring-progress ×20 ($ring_fail)")

echo
echo "ИТОГ: блоков $blocks, падений ${#fails[@]}"
for f in "${fails[@]:-}"; do [ -n "$f" ] && echo "  ✗ $f"; done
[ "${#fails[@]}" = 0 ]
