#!/usr/bin/env bash
# Sobe o laboratório local: PostgreSQL (cyclops_lab) + simulador OpenAEV/FortiSIEM + CyclOps.
# Uso: ./lab/up.sh   (opcional: CYCLOPS_LAB_PORT=8080 ./lab/up.sh)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# Reaproveita eventual configuração de LLM do .env (OpenRouter etc.) sem herdar
# as URLs reais de OpenAEV/FortiSIEM, que são sobrescritas abaixo.
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi
set -euo pipefail

for bin in go psql curl; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "lab: comando '$bin' não encontrado no PATH" >&2
    exit 1
  fi
done

LAB_PORT="${CYCLOPS_LAB_PORT:-8080}"
OAEV_PORT="${CYCLOPS_LAB_OPENAEV_PORT:-18080}"
SIEM_PORT="${CYCLOPS_LAB_SIEM_PORT:-18081}"
OAEV_TOKEN="${CYCLOPS_LAB_OPENAEV_TOKEN:-lab-openaev-token}"
ADMIN_USER="${CYCLOPS_LAB_ADMIN_USER:-admin}"
ADMIN_PASS="${CYCLOPS_LAB_ADMIN_PASSWORD:-cyclops-lab-admin-2026}"
DB_NAME="${CYCLOPS_LAB_DB_NAME:-cyclops_lab}"
DB_URL="${CYCLOPS_LAB_DB_URL:-postgres://$(whoami)@localhost:5432/${DB_NAME}?sslmode=disable}"
COLLECTOR_ID="${CYCLOPS_LAB_COLLECTOR_ID:-c0000000-0000-4000-8000-000000000001}"

mkdir -p .lab bin
umask 077

# Encerra instâncias anteriores do laboratório (sem tocar no Postgres).
for f in .lab/cyclops.pid .lab/simlab.pid; do
  if [ -f "$f" ]; then
    pid="$(cat "$f" 2>/dev/null || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      for _ in 1 2 3 4 5 6 7 8 9 10; do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.2
      done
    fi
    rm -f "$f"
  fi
done
sleep 0.2

echo "lab: compilando simlab e cyclops..."
go build -o bin/simlab ./cmd/simlab
go build -o bin/cyclops ./cmd/cyclops

if ! psql "$DB_URL" -Atqc 'select 1' >/dev/null 2>&1; then
  if [ "$DB_NAME" = "cyclops_lab" ] && [ -z "${CYCLOPS_LAB_DB_URL:-}" ]; then
    echo "lab: criando banco ${DB_NAME}..."
    createdb -h localhost "$DB_NAME" || {
      echo "lab: não consegui criar o banco. Crie manualmente e ajuste CYCLOPS_LAB_DB_URL." >&2
      exit 1
    }
  else
    echo "lab: banco inacessível em CYCLOPS_LAB_DB_URL; crie o banco antes de subir." >&2
    exit 1
  fi
fi

echo "lab: subindo simlab (OpenAEV :${OAEV_PORT}, FortiSIEM :${SIEM_PORT})..."
./bin/simlab \
  -openaev-addr "127.0.0.1:${OAEV_PORT}" \
  -siem-addr "127.0.0.1:${SIEM_PORT}" \
  -token "$OAEV_TOKEN" \
  -siem-user lab -siem-password lab \
  > .lab/simlab.log 2>&1 &
echo $! > .lab/simlab.pid

for _ in $(seq 1 40); do
  if curl -fsS -m 1 "http://127.0.0.1:${OAEV_PORT}/__lab/state" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done
if ! curl -fsS -m 1 "http://127.0.0.1:${OAEV_PORT}/__lab/state" >/dev/null 2>&1; then
  echo "lab: simlab não respondeu; veja .lab/simlab.log" >&2
  exit 1
fi

echo "lab: subindo CyclOps em http://127.0.0.1:${LAB_PORT} (banco: ${DB_NAME})..."
CYCLOPS_DB_URL="$DB_URL" \
CYCLOPS_SERVER_JWT_SECRET="${CYCLOPS_LAB_JWT_SECRET:-lab-jwt-secret-change-me-0123456789abcdef}" \
CYCLOPS_AUTH_INITIAL_ADMIN_USER="$ADMIN_USER" \
CYCLOPS_AUTH_INITIAL_ADMIN_PASSWORD="$ADMIN_PASS" \
CYCLOPS_SERVER_PORT="$LAB_PORT" \
CYCLOPS_OPENAEV_BASE_URL="http://127.0.0.1:${OAEV_PORT}" \
CYCLOPS_OPENAEV_API_KEY="$OAEV_TOKEN" \
CYCLOPS_FORTISIEM_BASE_URL="http://127.0.0.1:${SIEM_PORT}" \
CYCLOPS_FORTISIEM_USERNAME="lab" \
CYCLOPS_FORTISIEM_PASSWORD="lab" \
CYCLOPS_CANARY_HOSTS="canary-01,canary-02,canary-linux-01" \
CYCLOPS_CANARY_USERS="synthetic-01" \
CYCLOPS_CATALOG_PATH="lab/injects.yaml" \
CYCLOPS_APPROVAL_REQUIRE_FOR="high" \
CYCLOPS_INGESTION_GRACE_SECONDS="2" \
CYCLOPS_OPENAEV_COLLECTOR_ID="$COLLECTOR_ID" \
CYCLOPS_OPENAEV_COLLECTOR_ANSWERS="LOGGING" \
CYCLOPS_OPENAEV_COMMAND_CONTRACT_ID="${CYCLOPS_OPENAEV_COMMAND_CONTRACT_ID:-a0000000-0000-4000-8000-000000000012}" \
CYCLOPS_AUTONOMOUS_ENABLED="${CYCLOPS_AUTONOMOUS_ENABLED:-true}" \
CYCLOPS_AUTONOMOUS_AUTO_APPROVE="${CYCLOPS_AUTONOMOUS_AUTO_APPROVE:-true}" \
CYCLOPS_AUTONOMOUS_MAX_GENERATED_INJECTS="${CYCLOPS_AUTONOMOUS_MAX_GENERATED_INJECTS:-5}" \
CYCLOPS_AUTONOMOUS_MAX_SCRIPT_BYTES="${CYCLOPS_AUTONOMOUS_MAX_SCRIPT_BYTES:-16384}" \
CYCLOPS_AUTONOMOUS_MAX_TIMEOUT_SECONDS="${CYCLOPS_AUTONOMOUS_MAX_TIMEOUT_SECONDS:-120}" \
./bin/cyclops > .lab/cyclops.log 2>&1 &
echo $! > .lab/cyclops.pid

for _ in $(seq 1 60); do
  if curl -fsS -m 1 "http://127.0.0.1:${LAB_PORT}/healthz" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done
if ! curl -fsS -m 1 "http://127.0.0.1:${LAB_PORT}/healthz" >/dev/null 2>&1; then
  echo "lab: CyclOps não respondeu; últimas linhas de .lab/cyclops.log:" >&2
  tail -20 .lab/cyclops.log >&2 || true
  exit 1
fi

cat <<EOF
lab: pronto.
  UI/API:        http://127.0.0.1:${LAB_PORT}
  Login:         ${ADMIN_USER} / ${ADMIN_PASS}
  OpenAEV sim:   http://127.0.0.1:${OAEV_PORT}  (estado: /__lab/state)
  FortiSIEM sim: http://127.0.0.1:${SIEM_PORT}
  Catálogo:      lab/injects.yaml
  Logs:          .lab/cyclops.log  .lab/simlab.log
  Demo:          python3 lab/demo.py
  Demo autônoma: python3 lab/demo.py --autonomous
  Parar:         ./lab/down.sh
EOF
