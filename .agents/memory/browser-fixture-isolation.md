---
name: Browser fixture isolation
description: Prevent false financial data-loss reports from browser-only test setup.
---

Browser fixtures must initialize financial storage once per isolated context, not on every document navigation.

**Why:** A repeated initialization script restored an old snapshot after navigation and made a correctly saved vehicle disappear before Excel export. It initially looked like an importer defect, but the exported workbook was already missing the record.

**How to apply:** Guard fixture seeding across document loads and keep external Supabase traffic isolated. When rows should already be synced, make mocked server reads match local fixtures; otherwise mark local-only rows pending and stub writes to echo saved values. Empty remote results discard non-pending local rows, while empty write replies can normalize valid amounts to zero. For a suspected persistence or import failure, compare storage immediately after save, after navigation, before export and after import before changing product code.
