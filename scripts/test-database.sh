#!/usr/bin/env bash
# No connection string. Use a disposable, socket-only local PostgreSQL cluster.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$(pg_config --bindir):$PATH"
scratch=$(mktemp -d /tmp/mse401-pg.XXXXXXXX)
cleanup() {
  if [ -f "$scratch/data/postmaster.pid" ]; then
    pg_ctl -D "$scratch/data" -m immediate -w stop >/dev/null
  fi
  rm -rf -- "$scratch"
}
trap cleanup EXIT
initdb -D "$scratch/data" --no-locale -E UTF8 -A trust -U postgres >/dev/null
pg_ctl -D "$scratch/data" -o "-c listen_addresses='' -k $scratch -c wal_level=logical" -l "$scratch/server.log" -w start >/dev/null
run_sql() {
  psql -X -q -h "$scratch" -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}
run_sql <<'SQL'
create role anon;
create role authenticated;
create role service_role;
create publication supabase_realtime;
SQL
export PGOPTIONS="-c client_min_messages=warning"
node scripts/database.mjs setup | run_sql
# Simulate an existing store with changed stock. Never reseed during upgrade.
run_sql -c "update store_inventory set quantity = 77 where variation_id = 'nike-windrunner-black-m'"
for pass in 1 2; do
  node scripts/database.mjs upgrade | run_sql
done
run_sql -c "do \$\$ begin assert (select quantity from store_inventory where variation_id = 'nike-windrunner-black-m') = 77; end; \$\$;"
for test in supabase/tests/*.sql; do
  echo "Running $test"
  run_sql -f "$test"
done
for pass in 1 2; do
  run_sql -f supabase/seed-survey-c.sql
  run_sql -f supabase/seed-attendant-demo.sql
done
run_sql -c "do \$\$ begin assert (select count(*) from survey_c_responses where created_at > now() - interval '30 days') = 64; end; \$\$;"
echo "Database tests passed"
