---
name: Saraf currency policy
description: Currency handling for the Saraf ledger and partner ledgers.
---

**Rule:** The Saraf ledger is AFN-only. USD support belongs to partner ledgers, and currency must never be converted implicitly.

**Why:** The user chose AFN-only for Saraf after the live schema check showed no currency column. Legacy local USD entries must not be misclassified as AFN on another device.

**How to apply:** Keep new Saraf entries AFN-only. Preserve unsupported legacy currency rows locally and block their sync unless the user approves explicit database and product changes.
