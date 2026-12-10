#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
temp="$(mktemp -d /tmp/gomrok-accounting-sql.XXXXXX)"
cleanup() {
  pg_ctl -D "$temp/db" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$temp"
}
trap cleanup EXIT
initdb -D "$temp/db" -A trust -U postgres --no-locale --encoding=UTF8 >"$temp/init.log"
# Unix socket only; this disposable test never connects to the shared/remote DB.
pg_ctl -D "$temp/db" -l "$temp/postgres.log" -o "-k '$temp' -p 55489 -h ''" -w start >/dev/null
psql -X -q -h "$temp" -p 55489 -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'create database gomrok_accounting_test'
psql -X -q -h "$temp" -p 55489 -U postgres -d gomrok_accounting_test -v ON_ERROR_STOP=1 \
  -c 'set client_min_messages=warning' -f "$here/accounting-migration.test.sql"
