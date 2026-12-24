#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
command -v docker >/dev/null 2>&1 || { echo 'Install Docker and Docker Compose v2 first.' >&2; exit 1; }
docker compose version >/dev/null
mkdir -p data/attachments data/backups data/logs
hex() { od -An -N "$1" -tx1 /dev/urandom | tr -d ' \n'; }
if [ ! -f .env.docker ]; then
  cat > .env.docker <<EOF
POSTGRES_PASSWORD=$(hex 24)
REALTIME_SECRET=$(hex 32)
WORKSPACE_SETUP_CODE=$(hex 6)
HOST_BIND=127.0.0.1
TENTACLES_PORT=8080
BOARD_PUBLIC_URL=
APP_UID=$(id -u)
APP_GID=$(id -g)
EOF
fi
COMPOSE_BAKE=false docker compose --env-file .env.docker up -d --build
port=$(sed -n 's/^TENTACLES_PORT=//p' .env.docker | head -n 1)
bind=$(sed -n 's/^HOST_BIND=//p' .env.docker | head -n 1)
code=$(sed -n 's/^WORKSPACE_SETUP_CODE=//p' .env.docker | head -n 1)
case "$bind" in ''|0.0.0.0) bind=localhost ;; esac
printf '\nTentacles: http://%s:%s\n' "$bind" "${port:-8080}"
if [ -n "$code" ]; then printf 'Setup code (owner only): %s\n' "$code"; fi
