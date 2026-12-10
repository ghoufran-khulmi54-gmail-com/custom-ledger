---
name: Supabase migration guardrails
description: Owner requirements for connecting and changing the existing Supabase database.
---

Inspect the existing database and propose migrations before applying them. Preserve existing tables, records, and relationships; do not delete, reset, or overwrite existing data.

**Why:** The user asked.

**How to apply:** During Supabase connection, schema, and data work, obtain the owner's approval before any destructive change.

Manual SQL Editor execution may change the live schema without adding an entry to `supabase_migrations.schema_migrations`.

**Why:** A current schema can include columns, policies, and triggers from manually run scripts while the migration ledger still ends at an earlier CLI migration.

**How to apply:** Compare live columns, constraints, functions, triggers, and RLS policies with local migration files before deciding a migration is missing. Do not rerun scripts solely because their names are absent from migration history.

Supabase is running PostgreSQL 17.11. Use PostgreSQL 17 or newer for `pg_dump` and `pg_restore`; PostgreSQL 16 cannot dump this server or inspect its archive format.

**Why:** The local PostgreSQL 16 client rejected the live server and could not validate a 17-format dump.

**How to apply:** Before future database backups or restores, check the server/client major versions, save custom-format dumps outside Git and deployment, and validate them with a compatible `pg_restore`.
