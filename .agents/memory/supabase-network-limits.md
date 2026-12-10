---
name: Supabase network limits
description: Distinguish direct database networking failures from credential failures.
---

Do not interpret a failed direct Supabase connection as proof that a database password is invalid. On 2026-10-30 this workspace could not create an IPv6 socket (OS error 97), while Supabase direct endpoints may be IPv6-only.

**Why:** A direct connection cannot validate credentials when the runtime cannot reach that endpoint. Repeated password requests or resets do not resolve that network limitation.

**How to apply:** While direct networking is unavailable, prefer the project-scoped Supabase Management API for owner-approved administration, with Database permissions limited to the existing app's project and initial checks read-only. A verified IPv4-compatible pooler is another option. Recheck network support when relevant, keep authentication retries bounded and do not reset credentials automatically.

The shared Supabase pooler's certificate chain may not be trusted by the system CA bundle. Obtain the Supabase CA through the official dashboard or its published Studio configuration, and verify both the chain and hostname.

**Why:** A TLS trust failure occurs before database authentication and must not be worked around by disabling certificate verification or sending credentials to an unverified endpoint.

**How to apply:** Use the official CA with `sslmode=verify-full` for pooler connections. Only interpret an authentication rejection after the certificate and target project/user have been verified.

For PostgreSQL dumps, use the Supabase session pooler rather than the transaction pooler, and use a `pg_dump` version matching or newer than the server major version. If a connection URI embeds a password, `PGPASSWORD` will not override that URI value.

**Why:** Transaction-pooler connections and stale URI credentials can make a valid password appear wrong, while an older dump client refuses to read a newer server.

**How to apply:** Use the session pooler with the official CA and `sslmode=verify-full`; remove embedded credentials from the in-memory URI and pass the configured password through the process environment without logging it.

A Supabase Management API token and SQL Editor access do not establish that the database role password is correct.

**Why:** Dashboard and Management API access use credentials separate from PostgreSQL authentication.

**How to apply:** Distinguish management access from database backup connectivity; verify the project and role, and never include database passwords in SQL queries or logs.

An anonymous REST denial does not establish that the signed-in app session is blocked.

**Why:** The `anon` role and authenticated JWT use different grants and RLS policy inputs; strict policies may correctly reject anonymous requests.

**How to apply:** Check grants and policies read-only, but diagnose app access from the signed-in session's table and error code. Do not relax RLS based only on an anonymous 401 or 42501 response.
