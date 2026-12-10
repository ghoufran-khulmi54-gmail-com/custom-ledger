# Navigation — implemented, chunk 2
- Source: `artifacts/gomrok-commission-desk/index.html:85–94`;
  `app.css:1175–1193,1317` and view selection in `app.js`/`admin-service.js`.
- Permission/license: owner-provided workspace code.
- Public export planned: `@workspace/gomrok-asaan/components/navigation`.
- Dependency: ButtonLink. Native navigation anchors, not a headless library.
- Importance: all workspace views.

Read actual view-switching code before implementation. Keep hrefs, routes,
active/aria-current state and permission-controlled availability consumer-owned.
Keep all links reachable on a phone; source uses horizontal scrolling.
Any simpler mobile presentation must still expose every view. No real
application routes or financial state are wired into the component demo.
The documentation browser's own sidebar is not this exported component.

## Implemented (chunk 2)
- Export: `@workspace/gomrok-asaan/components/navigation` -> `WorkspaceNavigation`
  (`items: {href,label,current?,hidden?}[]`, `label`) and type `NavigationItem`.
- Source fidelity: `<nav class="workspace-navigation" aria-label="بخش‌های برنامه">`
  of `ButtonLink` (`.btn.btn-secondary.btn-sm`) anchors; current item gets
  `aria-current="page"` (source `setAppView` sets the same attribute; `.active`
  also styled). Under 768px it scrolls horizontally with snap; all links stay.
- The app computes `current` and `hidden` (permissions); the component never
  reads location or switches views. Links are 46px tall (source 36/40px).
