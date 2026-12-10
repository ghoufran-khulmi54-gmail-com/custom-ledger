# Dialog — implemented, chunk 2
- Source: `artifacts/gomrok-commission-desk/app.css:605–685,1027–1036,1292–1296`;
  native record/settings overlays in `index.html` and their controller in `app.js`.
- Permission/license: owner-provided workspace code.
- Public export planned: `@workspace/gomrok-asaan/components/dialog`.
- Dependency: Button. No private dependencies.
- Importance: all create/edit/settings dialogs.

Before implementation, fetch full overlay markup and open/close controller
source. Preserve open/closed state, labelled title, close control, independently
scrollable body and reachable footer at small viewport heights. Keep business
submit handlers outside the primitive. Record focus return, Escape and backdrop
behavior from the real controller; enhance accessibility without importing the
application. Story starts closed with a working trigger.

## Implemented (chunk 2)
- Export: `@workspace/gomrok-asaan/components/dialog` -> `Dialog` (`open`,
  `onOpenChange`, `title`, `footer`, `closeLabel`, `closeOnBackdrop`, `maxWidth`).
- Source fidelity: stays mounted like `#recordModal`; toggles `.modal-overlay.open`;
  `.modal-content[role=dialog][aria-modal=true][aria-labelledby]`, `.modal-header`,
  `.modal-title` h3, `.modal-close` (`&times;`, aria-label "بستن"),
  `.modal-body` (flex 1, min-height 0, own scroll, overscroll contained) and
  `.modal-footer` (no shrink, wraps; two-column grid under 768px). 90dvh cap.
- Source controller (`app.js` open*/close*Modal) only toggled the class; it had no
  Escape, backdrop, focus or scroll-lock handling. Documented enhancements:
  Escape and backdrop (mouse-down on overlay) call `onOpenChange(false)`; focus
  moves to the close control, Tab is contained, focus returns to the opener;
  body scroll is locked while open; close target grows to 48px.
- Submit/save handlers are footer children owned by the app.
