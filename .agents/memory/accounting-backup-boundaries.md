---
name: Accounting backup boundaries
description: Distinguishes portable accounting data from browser-local sync state when testing backups.
---

Accounting backups contain the portable financial records and local audit history, not transient sync flags or browser-local pending-delete queues. Validate downloaded backups against their accounting contents rather than comparing raw local-storage objects.

**Why:** A valid backup intentionally omits device-specific synchronization state, so exact comparisons with browser storage can incorrectly report a backup as incomplete.

**How to apply:** For backup/export tests, assert the expected domain records and audit history, and separately verify pending deletion behavior where relevant.
