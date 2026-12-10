Gomrok Truck Commission Desk — group remittances

This is a static Persian / RTL web app with local-first storage, Supabase Auth,
group remittances, and Excel import/export.

Files
- index.html / app.css / app.js: dashboard, vehicle records, and UI flows.
- remittances.html: entry route for the remittance management view.
- saraf.html: entry route for the saraf advance and repayment account.
- remittance-domain.js: shared remittance calculations.
- excel-service.js: workbook import/export while preserving the legacy truck sheet.
- auth.js / login.html / supabase-client.js: Supabase Auth and authorized-user guard.
- supabase/migrations/: owner-run schema and RLS migrations, in the order below.
- customer-service.js / customer-domain.js: independent invoices and linked payments.
- admin-service.js / backup-domain.js / access-domain.js: backup merge, history and roles.
- sw.js / manifest.json / icon.svg: PWA assets.

Setup
1. Deploy all files together and serve them over HTTPS or localhost. ES modules do
   not work from file://.
2. Back up the Supabase project, then run supabase/migrations/remittances.sql in
   the Supabase SQL Editor. This creates public.remittances, adds and backfills
   truck_commissions.remittance_id and the current container/financial columns,
   and sets ON DELETE SET NULL.
3. Confirm all public app tables are exposed to the Supabase Data API. API exposure
   is separate from SQL grants and RLS. Keep RLS enabled.
4. Keep only the publishable key in supabase-client.js. Never put a secret or
   service_role key in browser code.
5. Create accounts in Supabase Auth; do not add public sign-up. Set the trusted
   app_metadata to {"authorized":true,"role":"admin"} for the owner and
   {"authorized":true,"role":"staff"} for staff. Never use user_metadata for roles.
   Users must sign out and back in after metadata changes so their JWT refreshes.
6. Run supabase/migrations/partners.sql, then
   supabase/migrations/saraf.sql after the remittance migration.
7. Run supabase/migrations/daily-transactions.sql after partners.sql. It
   references the partners table and creates the independent daily cashbook.
8. Run supabase/migrations/customer-accounts-access-audit.sql. It adds independent
   invoices, links customer payments, enforces roles, serializes payment/payout
   balance checks, and records server-side audit events.
9. Run supabase/migrations/20261102123000_sync_revision_conflicts.sql. It adds
   non-destructive row versions for safe concurrent edits. Do not skip it: until
   it is installed, the app intentionally pauses financial writes to Supabase
   while keeping queued entries on each device.
10. Run supabase/migrations/20261115090000_partner-settlement-vehicle-allocations.sql
   to support multi-vehicle attribution on one existing partner payout row.
11. Run supabase/migrations/20261115120000_partner-payout-groups.sql after the
   vehicle-allocation migration. It backfills partner payout group IDs and
   advances sync revisions so the concurrent-edit guard accepts the metadata update.
12. Open login.html and use the guide (راهنمای استفاده) for the basic training flow.
   Check the sync badge. A local-save toast does NOT mean Supabase has synced.

Data behavior
- Vehicles reference remittances by remittance_id. The old remittance_number
  column is left nullable for migration and older spreadsheet compatibility.
- Vehicle income uses truck_commission, license_fee, driver_balance, and
  loading_cost. Expenses use border_expense, staff_expense, and
  unloading_expense. Legacy financial columns remain in the database for
  migration safety but are no longer read or written by the app.
- Existing local and database rows are grouped by remittance number during
  migration. A deleted remittance leaves its vehicles unassigned.
- Excel import continues to read the legacy “موترها” sheet. Exports include that
  sheet plus separate sheets for حواله‌ها, daily ledger, and partner balances.
- Dashboard amounts roll up the income and expenses of vehicles linked to each
  remittance. On load, vehicle edits, and workbook imports, the app recalculates
  remittances.total_amount from the linked vehicle income fields and syncs it.
- Local changes are saved in the browser and queued for Supabase synchronization.
- Updates use an atomic revision check. If another device changed a row, both
  versions remain on the editing device until an authorized user chooses which
  version to keep; there is no automatic merge of financial entries. The
  database trigger rejects unversioned updates from stale app copies.
- Manual SQL corrections to these six tables must also increment
  `sync_revision`; the trigger rejects updates that do not advance it once.

Security
Client-side guards protect navigation only. RLS is the database security
boundary; the migrations also apply the authorized app_metadata check to all
public app tables.

Partner profit sharing
- Run supabase/migrations/partners.sql after supabase/migrations/remittances.sql.
- The partners table seeds the fixed shares: Ghoufran 52%, Partner 2 42%, and
  Partner 3 6%.
- partner_transactions stores Ghoufran's personal income and expense entries;
  these are separate from company profit shares and vehicle expenses.
- The dashboard reports weekly and monthly net profit and partner shares.
  The Ghoufran account page also accepts a custom date range and shows the
  personal transaction ledger.
- Excel export adds a partner report sheet and a Ghoufran personal ledger
  sheet. Partner transactions synchronize through authenticated, RLS-protected
  Supabase access and remain available locally while offline.

Daily cashbook and partner settlements
- daily_transactions stores independent daily income, operating expenses,
  border spending, and partner settlements. These entries do not change truck
  expenses or company profit.
- Daily cash net is income minus operating expenses minus partner settlements.
  Partner settlements reduce the recorded partner's unpaid share and are not
  counted as a second company expense.
- Partner share balances use all linked-remittance profit currently recorded
  in the app, less settlements in the daily ledger. Add historical partner
  payouts as settlement entries if they should reduce the displayed balance.
- Excel import/export includes daily transactions; exports also include the
  calculated partner settlement balances.

Saraf advances and repayments
- saraf_transactions stores advances received from the saraf against a vehicle
  and repayments deducted from a selected remittance. Local transactions queue
  for authenticated Supabase synchronization while offline.
- The vehicle expense fields remain the source of company profit expenses.
  Recording an advance does not add that expense a second time.
- Remittance summaries show gross remittance, saraf deduction, and the net
  amount left after deduction. Repayment settles debt and does not reduce
  company profit a second time.
- Ghoufran's personal ledger remains separate from partner settlements. The
  account page may show a display-only AFN total of all-time personal net AFN
  plus the 52% company share outstanding after recorded settlements; source
  entries remain in their own ledgers, and USD is not included in that total.
- Excel import/export include a separate “حساب صراف” transaction sheet.

Customer invoices and receipts
- Customer outstanding is independent invoices minus linked customer_payment rows.
  It is NOT derived from vehicle income or remittance totals.
- A customer_payment is stored once in daily_transactions and counted once as
  cash income. It does not change vehicle profit or partner profit shares.
- A vehicle link is optional. Paid invoices cannot be deleted. Invoice amount
  cannot be reduced below recorded receipts; overpayments are rejected locally
  and by database triggers using a locked invoice row.
- Exports include invoice/vehicle IDs and linked payment IDs for round-trip import.
  JSON backup is the complete recovery format; Excel is the editable workbook.

Roles and history
- Existing authorized accounts without a role retain admin access so the owner
  is not locked out. IMPORTANT: explicitly assign roles to ALL existing accounts
  before giving staff access. Unknown nonempty roles are denied.
- Staff can read and create/edit ordinary records. Delete, partner settlement,
  Excel import and JSON restore are admin-only in the UI; restrictive RLS also
  blocks deletes and partner settlements for staff. Imports/restores use ordinary
  table writes, so RLS validates every resulting row; the browser is not a
  trusted security boundary for the concept of "import".
- The partners table is read-only to browser clients to preserve 52/42/6 shares.
- Server audit_events are append-only, generated by triggers, and read-only to
  app users. They start when the migration is applied (no invented past events).
  Local events are explicitly labelled device-local and are not tamper-proof.
  Older server events can be loaded from the history page.

Backup, restore and deployment
- Settings -> backup downloads versioned JSON of financial data, local history,
  and deletion journals, without Auth sessions or credentials. Protect these
  files: they contain financial and customer information.
- Restore previews a NON-DESTRUCTIVE MERGE. Current rows win on ID conflicts;
  pending-deleted IDs are not revived, archived deletion journals are not replayed,
  and missing references, duplicate invoices and overpayments are rejected.
  A pre-restore backup is downloaded and browser storage is rolled back on failure.
- PDF uses the browser print dialog for the visible page. Choose Save as PDF,
  landscape; hidden views/forms/actions are excluded. Partner reports retain
  their weekly, Persian-calendar monthly and custom periods.
- The managed web artifact builds with pnpm --filter @workspace/gomrok-commission-desk
  run build and serves dist/public statically. Existing deployment settings supply
  PORT and BASE_PATH; no Supabase service-role key belongs in browser code.
- Publishing does NOT apply Supabase migrations. Apply SQL only with the owner's
  approval, through the SQL Editor or a project-scoped Management API connection.
  Keep administrative credentials out of browser code and VITE_* variables.
  Account role changes require separate owner approval; migrations do not
  automatically authorize other accounts.
- 20261104170000_partner_transaction_currency.sql adds AFN/USD support to the
  personal partner ledger. It preserves existing rows and defaults their currency
  to AFN; the migration was applied only after a verified server backup.

Local verification without remote access
- node --test artifacts/gomrok-commission-desk/*.test.js
- bash artifacts/gomrok-commission-desk/supabase/testing/run-local.sh
  The second command starts a disposable PostgreSQL instance using a Unix socket
  under /tmp, creates synthetic auth claims/tables, checks invoice and payout caps,
  staff restrictions and immutable audit records, reruns the migration, then
  destroys ONLY its temporary instance. It does not use Supabase credentials.
- A synthetic browser test can exercise local accounting and recovery with network
  fixtures. That is not a substitute for a real authorized Supabase sign-in.
- Synthetic browser verification completed on 2026-10-30: invoice/receipt
  balances, JSON download/restore, duplicate/corrupt-file protection, staff
  restrictions, ordinary staff editing, vehicle edits and negative-input
  rejection, actual XLSX download/reimport, visible guide/history, print
  financial columns and layouts at 360/390/768/1366/1440px. Cloud calls were
  deliberately blocked and Auth was a browser-only fixture. No production
  bypass or synthetic account was added.

Mobile and laptop
- Use the existing web application on both devices; a second native application
  is not required. Navigation and wide financial tables scroll sideways within
  their own areas on a phone. Do not hide financial columns to fit the screen.
- The in-app guide is at index.html?view=guide. It includes vehicle clearance,
  independent invoices/payments, daily and border spending, partner settlement,
  separate ledgers, reports, backup, staff access and the sync-status check.
- Financial vehicle edits reject invalid/negative input and stale records, keep
  original creation metadata and recompute profit from the current seven fields.

Live Supabase installation and verification (owner-approved, 2026-10-30)
- A project-scoped Management API connection verified that the five existing
  financial tables were present and the three new tables were missing.
- Server snapshots include all five pre-existing tables, their schema, policies,
  grants, indexes and triggers. Decimal values are stored as lossless strings.
  They exclude Auth accounts, sessions and credentials, are protected with
  restrictive filesystem permissions, and live under generated-artifacts/,
  excluded from both Git and deployment.
- These are technical SERVER snapshots, not the versioned JSON accepted by the
  app's Settings -> restore feature. Keep them private; they contain customer
  and financial information. Recover through an owner-approved server procedure.
- daily-transactions.sql and customer-accounts-access-audit.sql were installed
  together in one transaction after a fresh backup. Locks and before/after
  fingerprints confirmed that the installation did not alter pre-existing rows.
  Existing account metadata was not changed.
- All eight financial/audit tables have RLS enabled. The seven writable financial
  tables have the restrictive role policies. Public zero-row Data API requests
  to the three new tables now resolve to permission denial (42501), not a
  missing-schema error; anonymous access remains blocked.
- Live-server rollback-only tests passed for invoice receipts and overpayment,
  invoice reductions below payments, linked-record deletion protection, negative
  amounts, partner payout limits, normal staff editing, staff deletion and
  settlement restrictions, trusted audit actors, audit tampering, unknown and
  unauthorized roles, and compatibility with the existing authorized owner.
  All financial fixtures and their audit events were rolled back.
- Those SQL tests simulate JWT claims at the database boundary; they are not
  proof of a fresh browser sign-in. Separately, persisted audit events from the
  existing authorized account confirmed real authenticated writes in the Saraf
  ledger after installation.
- A fresh interactive sign-in and a full browser receipt-to-cloud journey were
  not exercised. Earlier signed-in UI checks used isolated local fixtures.
  Continue to inspect the real sync badge; a local-save toast alone is not proof
  of successful cloud synchronization. Publishing remains a separate action.

Live clearance tracking installation (owner-approved, 2026-11-04)
- Supabase Free does not include scheduled project backups. Before this
  installation, a full custom-format database dump was created and validated
  with PostgreSQL 17. It is private under generated-artifacts/ and excluded
  from Git and deployment.
- 20261104190000_clearance-tracking-shared-data.sql was installed in one
  transaction after confirming its prerequisites. Existing financial and audit
  row counts matched before and after; both new tracking tables are empty.
- Both tracking tables have RLS enabled. Anonymous users cannot select cases;
  the anonymous public RPC is limited to the tracking-status fields.
- The owner-run SQL is not automatically recorded in Supabase's migration
  ledger. Inspect the live schema before any rerun.
