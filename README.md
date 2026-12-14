# WMS (Serbian UI, React + Supabase)
## Status
- DONE: `supabase/migrations/0001_core.sql` — schema, RLS, append-only ledger, safe doc numbers,
  atomic RPCs: confirm_goods_receipt, approve_requisition, issue_requisition, transfer_stock.
- NEXT: delivery notes, stock counts, outgoing transactions, seed data, Vite/React app, SVG map, PDF, reports, tests.
## Setup
1. Create a Supabase project, run the migration (SQL editor or `supabase db push`).
2. Copy `.env.example` to `.env` and fill in URL + anon key.
3. Create first user in Supabase Auth, then set `profiles.role = 'administrator'` for it.
## Run the app
`cp .env.example .env` (fill in URL + anon key), then `npm install && npm run dev`.
Migrations run in order: 0001 → 0002 → 0003 → 0004 → 0005 → 0006 → 0007 → 0008 → 0009 → 0010 → 0011 → 0012 → 0013 → 0014 → 0015 → 0016 → 0017 → 0018 → 0019 → 0020 (each file once, except 0002–0004 and 0011–0020 which are re-runnable).

## Database tests
`npm run test:db` (needs a local PostgreSQL ≥ 15 and `psql`; set `PGHOST/PGPORT/PGUSER` if not the defaults).
It builds a throwaway database `wms_test` with a small Supabase stand-in, applies every migration, then runs ~115 checks as
different roles (administrator, magacioner, majstor, vozač, anonymous, deactivated): RLS, atomic stock changes, all-or-nothing
issuing, requisition approval rules, delivery-note transitions, reversals, and "balances always equal the ledger".
`bash supabase/tests/concurrency.sh` afterwards fires 10 simultaneous issues against 100 units (exactly 5 must succeed).
