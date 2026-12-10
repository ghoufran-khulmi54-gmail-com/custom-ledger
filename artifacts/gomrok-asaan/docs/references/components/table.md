# Table
- Source: `artifacts/gomrok-commission-desk/app.css:446–491,994–1012,1285–1286`.
- Consumers: `index.html:152–174,213–234`; `app.js` renders rows.
- Permission/license: owner-provided workspace code, reused within the project.
- Public export: `@workspace/gomrok-asaan/components/table`.
- Runtime/dependencies: native table, section, row and cell elements; none beyond React.

Source contract:
```html
<div class="table-container">
  <table class="records-table"><thead>…</thead><tbody>…</tbody></table>
</div>
```
Container uses `overflow-x:auto`, max-width 100%, containment of overscroll and
a focus outline. Source table uses full width, collapsed borders, right-aligned
text, nowrap cells and row hover. `.number-col` uses the mono font, LTR and
left alignment. Sticky table headers must remain legible.

React exports: Table (wrapper + table, forwarded table ref), TableHeader,
TableBody, TableRow, TableHead, TableCell, TableCaption. Native table attributes
and children pass through. Wrapper has a descriptive region label and keyboard
focus. TableHead defaults to `scope="col"`. Numeric TableCell preserves LTR and
tabular digits. No financial column may be hidden to fit a phone.
Styling changes only: more legible text/spacing and token-based surfaces.
Story covers headers, caption, all three sample rows, numeric values, status,
row actions and internal overflow. Actual row data and mutation handlers remain
in the consumer.
