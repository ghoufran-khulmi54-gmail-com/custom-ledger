# Consuming گمرک آسان in web apps

Read `artifacts/gomrok-asaan/docs/AGENTS.md` first. If the app already has a
local theme or component library, also read `docs/migrating-web.md`.

## React + Tailwind v4 apps

Import the theme once from the app's main CSS:

```css
@import "@workspace/gomrok-asaan/styles.css";
```

`styles.css` imports Tailwind, its plugins, the token theme and the shared
primitive styles, and registers this package's component sources. Do not add a
separate Tailwind import.

Components (one module per family, under `components/<family>`):

```tsx
import { Button, ButtonLink } from "@workspace/gomrok-asaan/components/button";
import { Field, Label, Input, Select, Textarea, Checkbox } from "@workspace/gomrok-asaan/components/field";
import { MetricCard } from "@workspace/gomrok-asaan/components/card";
import { StageBadge, SyncBadge } from "@workspace/gomrok-asaan/components/badge";
import { Table } from "@workspace/gomrok-asaan/components/table";
import { Dialog } from "@workspace/gomrok-asaan/components/dialog";
import { WorkspaceNavigation } from "@workspace/gomrok-asaan/components/navigation";
import { ToastProvider, useToast } from "@workspace/gomrok-asaan/components/toast";
import { EmptyState } from "@workspace/gomrok-asaan/components/empty-state";
import { cn } from "@workspace/gomrok-asaan/lib/utils";
```

Check each module for its exact named exports before use. There is no
`components/ui/*` path and no `hooks/use-toast`; toasts use `ToastProvider`
plus `useToast()`, which returns `showToast(message, type)`.

Routes, auth, data, permissions and application state stay in the app:
pass `current`/`hidden` to navigation, `open`/`onOpenChange` to Dialog, and
own every submit handler.

## Native HTML / ES-module apps (no Tailwind)

Add the workspace dependency, then import the generated plain-CSS entry at the
start of the app's bundled stylesheet (Vite resolves and bundles the package):

```css
@import "@workspace/gomrok-asaan/native.css";
```

Do not link directly to a root `/node_modules/` URL: that escapes artifact base
paths and is not a published build asset.

`native.css` contains the token variables (light and `.dark`), base body
styles and every primitive rule. Each rule is generated for both the package
class and the desk's original semantic classes, so existing markup works
unchanged: `btn btn-primary|secondary|accent|destructive btn-sm btn-icon`,
`form-group form-label form-input form-select form-textarea select-filter
form-hint`, `kpi-card kpi-label kpi-value kpi-unit kpi-meta`, `sync-badge
stage-tag dot`, `table-container records-table`, `modal-overlay(.open)
modal-content modal-header modal-title modal-close modal-body modal-footer`,
`workspace-navigation` (with `aria-current="page"`), `toast-container toast
toast-info|success|error`, `empty-state empty-state-icon empty-state-title
empty-state-desc`. The full mapping is `NATIVE_CLASS_ALIASES` in
`scripts/build-tokens.mjs`.

Use `@workspace/gomrok-asaan/native-theme.css` instead when only the token
variables are wanted. Remove the app's duplicated rules for those classes
rather than copying package styles; keep DOM IDs and controllers.

## Verify

Render one Button (React) or one `.btn.btn-primary` (native) and confirm it
uses the package colors, then run the app's typecheck/dev server.
