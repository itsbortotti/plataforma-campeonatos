#!/usr/bin/env bash
# Idempotent. Baked into the environment snapshot; do not start servers here.
set -euo pipefail

if [ -f backend/package-lock.json ]; then
  root=.
elif [ -f repos/plataforma-campeonatos/backend/package-lock.json ]; then
  root=repos/plataforma-campeonatos
elif [ -f /agent/repos/plataforma-campeonatos/backend/package-lock.json ]; then
  root=/agent/repos/plataforma-campeonatos
else
  echo "checkout da plataforma-campeonatos não encontrado" >&2
  exit 1
fi

npm ci --prefix "$root/backend"
npm run db:generate --prefix "$root/backend"
npm ci --prefix "$root/frontend"
