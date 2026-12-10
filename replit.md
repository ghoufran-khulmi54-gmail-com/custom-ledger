# Gomrok Truck Commission Desk

A Persian, right-to-left customs commission desk for vehicle clearance, remittances, customer invoices, cashbooks and partner accounts.

## Run & Operate
- `pnpm --filter @workspace/gomrok-commission-desk run dev` — managed desk frontend
- `pnpm --filter @workspace/gomrok-commission-desk run build` — production desk build
- `node --test artifacts/gomrok-commission-desk/*.test.js` — accounting, vehicle edits, calendar reports, backup, spreadsheet and Auth guard checks
- `bash artifacts/gomrok-commission-desk/supabase/testing/run-local.sh` — disposable local PostgreSQL checks; never connects to Supabase

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- The API scaffold uses `DATABASE_URL`. The commission desk uses the existing external Supabase project instead; do not replace it with the scaffold database.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/gomrok-commission-desk/` — existing HTML/ES-module Vite application.
- `artifacts/gomrok-commission-desk/supabase/README.txt` — migration order, access setup, recovery behavior and publishing checklist.
- `artifacts/gomrok-commission-desk/supabase/migrations/` — owner-run SQL; publishing does not run these migrations.
- Other artifacts are the shared API scaffold and component-preview sandbox.

## Architecture decisions

- Preserve the existing application rather than migrating its rendering framework during feature work.
- Remote Supabase migrations and real account role changes require the owner's permission.
- Database-backed audit events are trusted server records; device-local history is labelled separately.
- The shared visual system is «گمرک آسان» (`artifacts/gomrok-asaan`). Its native-HTML compatibility must preserve the desk's existing DOM IDs, controllers, permissions and financial calculations; a visual migration is not a rendering-framework migration.
- The user approved the white-and-blue design with larger readable controls and a compact, account-first layout. Keep this direction when extending the interface.

## Product

Vehicles/containers and clearance stages, grouped remittances, Jan Mohd Sarraf and Ghofran ledgers, independent customer invoices, daily income/expenses, partner payouts, weekly/monthly reports, Excel, print/PDF, non-destructive JSON recovery and an in-app Persian guide.

The web app must remain usable on mobile and laptop. Preserve financial columns when adapting tables; horizontal scrolling inside a table is acceptable, clipping the whole page is not.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- A successful local-save message is not proof of cloud synchronization; inspect the sync badge and complete the separate authorized-login/live-sync verification.
- Never add a Supabase service-role key or Auth session to browser code, backups or change history.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
