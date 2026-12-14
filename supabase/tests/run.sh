#!/usr/bin/env bash
# Runs every migration plus the tests on a THROWAWAY local PostgreSQL (>= 15), using a small Supabase stand-in (shim.sql).
# Usage: PGHOST=localhost PGPORT=5432 PGUSER=postgres bash supabase/tests/run.sh
# The database "wms_test" is dropped and recreated on every run. Do NOT point this at a real Supabase project.
set -u
cd "$(dirname "$0")"
export PGHOST="${PGHOST:-localhost}" PGPORT="${PGPORT:-5432}" PGUSER="${PGUSER:-postgres}"
DB="${DB:-wms_test}"
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1 || { echo "Cannot connect to PostgreSQL ($PGHOST:$PGPORT as $PGUSER)"; exit 2; }
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f shim.sql >/dev/null 2>&1 || { echo "shim.sql failed"; exit 2; }
for f in ../migrations/*.sql; do
  psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f" >/tmp/wms_mig.log 2>&1 || { echo "MIGRATION FAILED: $f"; grep ERROR /tmp/wms_mig.log; exit 1; }
done
echo "migrations: all applied"
psql -q -d "$DB" -f test.sql >/tmp/wms_test_out.txt 2>/tmp/wms_test_err.txt
sed -n '/RESULTS/,$p' /tmp/wms_test_out.txt | grep -v '^ *PASS' | sed '/^$/d'
if grep -q ERROR /tmp/wms_test_err.txt; then echo "TEST SCRIPT ERRORS:"; grep ERROR /tmp/wms_test_err.txt; exit 1; fi
grep 'TOTAL ' /tmp/wms_test_out.txt | grep -q ' failed 0$' && echo "ALL PASSED" || { echo "SOME TESTS FAILED"; exit 1; }
