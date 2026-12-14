#!/usr/bin/env bash
# After run.sh: 10 sessions each try to issue 20 units from a stock of 100. Exactly 5 must succeed, final stock 0, never negative.
set -u
export PGHOST="${PGHOST:-localhost}" PGPORT="${PGPORT:-5432}" PGUSER="${PGUSER:-postgres}"; DB="${DB:-wms_test}"
P="psql -d $DB -q -t -A"
MAG=$($P -c "select id from auth.users where email='mag@t'")
$P -c "insert into products(sku,name,unit) values('CONC','Konkurentni','kom')" \
   -c "insert into stock_balances select p.id,l.id,100 from products p, storage_locations l where p.sku='CONC' and l.code='MAG1-A-01'"
PID=$($P -c "select id from products where sku='CONC'"); OUT=$(mktemp -d)
for i in $(seq 1 10); do
  ( psql -d $DB -q -t -A -c "select set_config('request.jwt.claim.sub','$MAG',false)" -c "set role authenticated" \
      -c "select issue_goods('t$i','test','[{\"product_id\":\"$PID\",\"qty\":20}]'::jsonb)" >/dev/null 2>&1; echo $? > $OUT/$i ) &
done; wait
OK=$(grep -l '^0$' $OUT/* | wc -l); LEFT=$($P -c "select coalesce(sum(quantity),0)::numeric(14,0) from stock_balances where product_id='$PID'")
echo "succeeded: $OK of 10, final stock: $LEFT"
[ "$OK" = "5" ] && [ "$LEFT" = "0" ] && echo "CONCURRENCY OK" || { echo "CONCURRENCY FAILED"; exit 1; }
