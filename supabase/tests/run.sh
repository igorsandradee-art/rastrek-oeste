#!/usr/bin/env bash
# Executa migrações + testes de RLS em um Postgres local descartável.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
DB="${TEST_DB:-rastrek_test}"
PSQL="psql -v ON_ERROR_STOP=1 -q -X -t -A"
$PSQL -d postgres -c "drop database if exists $DB" -c "create database $DB"
$PSQL -d "$DB" -f "$DIR/tests/supabase_stubs.sql"
for f in "$DIR"/migrations/*.sql; do echo "→ $(basename "$f")"; $PSQL -d "$DB" -f "$f"; done
echo "→ reaplicando migrações (idempotência)"
for f in "$DIR"/migrations/*.sql; do $PSQL -d "$DB" -f "$f" >/dev/null; done
if [ -z "${SKIP_RLS:-}" ]; then
  echo "→ testes RLS/fluxo"
  $PSQL -d "$DB" -f "$DIR/tests/rls_test.sql"
fi
echo "OK: todos os testes de banco passaram"
