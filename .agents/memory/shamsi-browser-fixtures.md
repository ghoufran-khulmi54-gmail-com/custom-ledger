---
name: Shamsi browser fixtures
description: Stable browser tests for forms that display dates through the Shamsi calendar widget.
---

For browser tests using seeded ledger rows, freeze the browser clock to the fixture date so the app's default day filter and form date match those rows. Avoid filling the custom Shamsi date controls with ISO dates; use the app's normal display value only when a test needs to change the date.

**Why:** An end-to-end quota test stalled when Playwright tried to fill a Shamsi date input directly, and hard-coded fixture dates otherwise stop matching the app's current-day filter over time.

**How to apply:** Install Playwright's page clock before navigation in tests with date-sensitive fixtures. Keep stored transaction dates in ISO format and only interact with the rendered Shamsi field when date entry is part of the behavior under test.

For live date filters, subscribe to the bridge's visible Shamsi field as well as the hidden ISO input. Render on valid input and on clear; the bridge's `input` event updates the canonical ISO value before a final blur/change event, so a change-only listener can leave totals stale while the user is typing.

**Why:** The Shamsi bridge updates ISO values during typing, but a hidden-input `change` listener alone did not refresh filtered ledger rows consistently.

**How to apply:** Use `getDateFieldController(input).visible` for typed edits and its `getISO()` value to avoid refreshing against incomplete invalid text; keep picker confirmations and programmatic clearing covered too.
