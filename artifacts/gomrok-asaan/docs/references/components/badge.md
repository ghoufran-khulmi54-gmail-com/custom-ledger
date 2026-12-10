# StatusBadge
- Source: `artifacts/gomrok-commission-desk/app.css:119–150,503–541,907–916,1015–1019`.
- Consumers: `index.html` sync indicator, `app.js` stage renderer.
- Permission/license: owner-provided workspace code.
- Public export: `@workspace/gomrok-asaan/components/badge`.
- Dependencies/runtime: native span and decorative dot; no behavior dependency.

Source `.stage-tag` is inline-flex with small padding and a border. Variants:
`stage-pre-entry`, `stage-border`, `stage-customs`, `stage-clearance`,
`stage-remittance`. `.sync-badge` has online/offline classes and a `.dot`.
The source's final warm theme replaces obsolete neon/dark declarations.

React StageBadge retains those five class names and receives a source stage
without calculating it. SyncBadge receives online/offline/syncing from its
consumer; it never asserts a real server connection. Children may supply the
consumer's actual status text. Other span attributes and classes pass through.
Decorative dots are aria-hidden; sync text uses role=status.
Styling adaptation: token-based tints and readable labels in both modes.
The story must show every stage and all sync states. Never infer successful
cloud sync from a local save.
