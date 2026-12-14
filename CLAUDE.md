# Magacin (WMS) – project context

Warehouse Management System, Serbian UI. Stack: React 19 + TypeScript + Vite 6, Tailwind 4, Supabase (Postgres, Auth, RLS), TanStack Query v5, react-router-dom 7, Recharts 2, lucide-react, pdfmake (lazy-loaded). Roles: administrator, magacioner, majstor, vozac.

## Non-negotiable rules
- Correct inventory logic and data integrity come first.
- Stock and documents change ONLY through security definer RPC functions in supabase/migrations. Never write stock_balances / stock_movements from the client.
- apply_movement() is the only function that changes stock (revoked from clients). stock_movements is append-only (trigger). Corrections are done with reverse_movement (admin only, reason required), never by editing or deleting rows.
- Every RPC starts with require_staff()/require_admin() (or an explicit role check) and has execute revoked from public, anon and granted to authenticated.
- New DB work = a new numbered migration (next is 0021), re-runnable (create or replace, if not exists). Never edit migrations that are already applied; add a new one.
- All UI text is Serbian and lives in src/i18n/sr.ts. No hardcoded strings in components.
- Document numbers come from next_doc_number(prefix): PR receipts, IR outgoing, TR requisitions, OT delivery notes, PO stock counts.
- Delivery notes (otpremnice) never change stock; stock changes at issuing.

## Structure
- supabase/migrations/0001..0020 (core, outgoing, delivery notes, stock counts, reversals, requisitions, dashboard_stats, settings/audit, reports, driver-only delivery confirmation, stock count RPCs, magacioner may approve own requisitions, admin may confirm delivery, stock transfer, document-number prefixes, requisition drafts + receipt confirmation, warehouse map layout, racks with shelves + pallet slots). Order is in README.
- supabase/tests/{shim.sql,test.sql,run.sh,concurrency.sh}: 250 checks run on a throwaway local PostgreSQL (needs postgres installed; run.sh uses PGHOST/PGPORT/PGUSER). Extend test.sql for every new RPC (all roles, anon, edge cases).
- src/pages (Login, Dashboard, Products, Receipts, Issues, Transfers, Requisitions, Deliveries, Movements, StockCounts, WarehouseMap, Reports, Settings; UiTest/UiTestIssues = paused redesign preview), src/components, src/lib/{supabase,hooks,deliveryPdf,csv}.ts, src/i18n/sr.ts, src/App.tsx (role-based NAV + routes).
- Views with security_invoker: movement_history, audit_history.

## Definition of done
`npx tsc --noEmit` and `npm run build` pass; DB tests pass (`npm run test:db` if Postgres is available); UI checked in a browser; no changes to unrelated pages.

## Known gaps (not built yet)
All planned features are built. The planned UI libs shadcn/ui, TanStack Table and React Hook Form + Zod are not used.