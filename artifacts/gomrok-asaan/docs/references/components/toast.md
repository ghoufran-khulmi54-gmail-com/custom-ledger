# Toast — implemented, chunk 2
- Source: `artifacts/gomrok-commission-desk/app.css:791–834,1043–1052,1301`;
  `app.js:2234–2244` (`showToast`) and toast-container in `index.html`.
- Permission/license: owner-provided workspace code.
- Public export planned: `@workspace/gomrok-asaan/components/toast`.
- Dependencies: native region, timer/cleanup; no source headless library.
- Importance: save/import/error/sync feedback across the app.

Read the complete function and source call sites before implementing.
Preserve info/success/error distinctions, message escaping and timed removal;
support reduced motion and accessible announcements. A local-save notification
must not imply cloud success. Never import the app's persistence functions.
Demo needs a trigger; no unsolicited notification should obscure the preview.

## Implemented (chunk 2)
- Export: `@workspace/gomrok-asaan/components/toast` -> `ToastProvider`
  (`duration`, default 4000ms as source) and `useToast()` returning the
  source-compatible `showToast(message, type = "info")`; type `ToastType`.
- Source fidelity: `.toast-container[role=status][aria-live=polite]`, children
  `.toast.toast-info|success|error`, text-only messages (React escaping equals
  `textContent`), removed after the timer. Timers are cleared on unmount.
- Enhancements: reduced-motion disables the slide-in; container width capped on
  phones. Nothing renders until called. Native consumers keep their own
  `showToast`; only styling is shared through `native.css`.
