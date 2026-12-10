---
name: Broken-link repair after sync
description: Preserve approved broken-link repairs when an active sync finishes first.
---

After an approved broken-link repair waits for the app-wide sync, recheck current references and server parent IDs before changing local data. The sync can mark an old broken reference as synced, so repair candidates must include non-conflicted ledger rows regardless of their pending-sync marker.

Snapshot the approved ledger references before waiting for sync, preserving row, field, and allocation identity while treating valid UUID parent IDs as case-insensitive. A new entry can join an already-approved broken-link group while sync is running; restrict the repair to references that were present at confirmation.

**Why:** Syncing the stale reference can clear `_pending_sync` before the approved repair runs; filtering candidates to pending rows would then silently drop the user-approved repair. UUID casing can also change during sync without changing the referenced parent, while accepting a new row or allocation would exceed the user's approval.

**How to apply:** When changing broken-link repair or sync ordering, serialize the repair after active sync, rebuild candidates from current state, verify the parent IDs again, and repair only previously approved row/field/allocation references that remain broken. Normalize valid UUID parent IDs for comparison; preserve exact matching for non-UUID IDs.

For browser tests that need to prove a sync has finished, wait for the app's sync-status update rather than Playwright's `networkidle`.

**Why:** Background requests can keep the page from becoming network-idle even after the delayed sync response has completed.

**How to apply:** Set a test-only status sentinel before starting the sync, then wait for the app to replace it before checking persisted ledger values.
