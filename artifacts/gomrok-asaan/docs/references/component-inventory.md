# Source component inventory

Source: the user's existing `artifacts/gomrok-commission-desk`, inspected 2026-10-30.
Implementation-code-seeded: **native HTML and CSS**, not a React or shadcn
component library. Its native elements, semantic classes, attributes and event
contracts are preserved through thin React adapters. Financial logic is not a
component dependency. No code is imported from the running desk.

Usage evidence counts unique non-test HTML/JS consumer files, excluding CSS,
build output and the unused React scaffold. Ties use prominence in the main
workspace. Button appears in four consumer files; table, badge and card in two;
field controls in the shared HTML used by all views.

| Family | Build reference | Dependencies / blockers | Importance evidence | Chunk | Status |
|---|---|---|---|---|---|
| Button | [button](components/button.md) | native elements; none | 4 consumer files; all actions | 1, pilot | implemented |
| Table | [table](components/table.md) | native table; none | 2 consumer files; every ledger | 1, pilot | implemented |
| StatusBadge | [badge](components/badge.md) | native span; none | 2 consumer files; clearance and sync | 1, pilot | implemented |
| MetricCard | [card](components/card.md) | native div; none | 2 consumer files; overview and balances | 1, pilot | implemented |
| Field | [field](components/field.md) | native form controls; none | shared HTML, all create/edit forms | 1, pilot | implemented |
| Dialog | [dialog](components/dialog.md) | Button | record/settings dialogs | 2 | implemented |
| Navigation | [navigation](components/navigation.md) | ButtonLink | all eight workspace views | 2 | implemented |
| Toast | [toast](components/toast.md) | native live region | feedback for saves, imports and sync | 2 | implemented |
| EmptyState | [empty-state](components/empty-state.md) | Button | every empty ledger | 2 | implemented |

All nine families have modules, lazy stories, registry entries and public
exports. The pilot (chunk 1) was approved before chunk 2 was built; no family
is pending, so native-HTML migration may proceed. The documentation site's
own navigation is a preview-only composition, not an exported Navigation family.
Product-specific reports, calendars, accounting and forms remain in the app.
No source family has been replaced with an unrelated headless library.
