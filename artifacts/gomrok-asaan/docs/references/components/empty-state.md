# EmptyState — implemented, chunk 2
- Source: `artifacts/gomrok-commission-desk/app.css:573–603,1023–1026`;
  `index.html:175–177,236–244` plus each ledger's empty state.
- Permission/license: owner-provided workspace code.
- Public export planned: `@workspace/gomrok-asaan/components/empty-state`.
- Dependency: Button (optional action).
- Importance: every ledger before its first entry and filtered empty results.

Read source markup/call sites before implementation. Preserve heading,
description and optional source action without creating fake records or
inventing backend state. App decides visibility. Demo covers no records and
no search matches, with clear wording and a real local demo action.

## Implemented (chunk 2)
- Export: `@workspace/gomrok-asaan/components/empty-state` -> `EmptyState`
  (`title`, `description`, `icon`, `action`, `headingLevel` default 3).
- Source fidelity: `.empty-state` with optional `.empty-state-icon` (64px,
  aria-hidden), `.empty-state-title` (h3) and `.empty-state-desc`, plus an
  optional source-style Button action. Visibility (`hidden`) remains app-owned.
- Story covers no records and no search matches with real local actions.
