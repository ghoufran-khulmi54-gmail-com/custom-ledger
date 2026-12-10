# MetricCard
- Source: `artifacts/gomrok-commission-desk/app.css:216–279,938–949`.
- Consumers: `index.html:97–122`; `app.js` supplies dashboard values.
- Permission/license: owner-provided workspace code.
- Public export: `@workspace/gomrok-asaan/components/card`.
- Dependencies/runtime: native div structure; no behavior dependency.

Source:
```html
<div class="kpi-card">
  <div class="kpi-label">مجموع موترها</div>
  <div class="kpi-value"><span id="kpiTotalTrucks">0</span><span class="kpi-unit">دستگاه</span></div>
  <div class="kpi-meta">…</div>
</div>
```
The source card has a small top accent, rounded border, label, mono amount,
separate Persian unit and optional metadata. Financial calculations and DOM IDs
belong to the app, not the card. React adapter takes label, value, unit, note
and display tone; it does not sum, round, convert, or persist values.
Preserve source classes. Use bdi/LTR only for the supplied amount. Styling
changes improve legibility and spacing, using generated tokens.
Story covers default, income and expense tones, separate unit and metadata.
