# Field
- Source: `artifacts/gomrok-commission-desk/app.css:687–749,979–993`.
- Consumers: native controls throughout `index.html`, especially 685–735.
- Permission/license: owner-provided workspace code.
- Public export: `@workspace/gomrok-asaan/components/field`.
- Dependencies/runtime: native label/input/select/textarea/checkbox, React adapters;
  no Radix, form-state library or financial validation engine in the source.

Source:
```html
<div class="form-group">
  <label class="form-label" for="inpTruckCommission">کمیسیون موتر</label>
  <input type="number" id="inpTruckCommission" class="form-input num-calc"
         inputmode="decimal" step="any" value="0">
</div>
```
Source select/textarea share the form-input border, radius, inherited font and
focus ring. Labels are separate and permanently visible. Source checkboxes use
native checked state. Consumer IDs, options, values, number steps, validation
and listeners are application contracts, not replacements for design primitives.

Exports: Field (explicit id/htmlFor, optional hint/error), Label, Input,
Select, Textarea, Checkbox. Every native control forwards its ref and native
props, supporting controlled or uncontrolled use without changing values.
Field's caller supplies matching control ID and aria-describedby.
Adaptations: 17px control font prevents mobile auto-zoom, touch height 52px,
24px checkbox with a 48px label target, clearly labeled invalid/read-only/
disabled states. Native select and checkbox behavior are preserved.
Story exercises controlled text/select/checkbox, conditional textarea, native
required validation and submit, invalid numeric field, disabled/read-only and
search. No accounting or network code is included.
