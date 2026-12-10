# Button
- Source: `artifacts/gomrok-commission-desk/app.css:152–214,917–937,1242,1288–1292`.
- Consumers: `index.html:47–94,685–697`; `app.js`, `customer-service.js`, `admin-service.js` render `.btn` actions.
- Permission/license: owner-provided workspace code, reused within the same project. No third-party component implementation copied.
- Runtime: native `<button>` / `<a>`; CSS only. App action handlers are application boundaries and stay out of this package.
- Public export: `@workspace/gomrok-asaan/components/button`.
- Dependencies: React adapter only; no headless behavior library in the source.

Source contract:
```html
<button id="btnNewRecord" class="btn btn-primary">…</button>
<button type="button" class="btn btn-secondary btn-sm">ایجاد حواله جدید</button>
<a class="btn btn-secondary btn-sm" href="./partners.html">حساب شخصی غفران</a>
```
`.btn` is inline-flex with a gap, inherited font, border and pointer cursor.
Source variants are primary teal, bordered secondary, ochre accent, small and
icon. Source table delete actions provide the danger treatment. Native disabled
and aria-disabled styling is in the final source block; buttons keep actual
disabled behavior, native form submission and ref/event attributes.

Adaptations: React `Button` and `ButtonLink` preserve native props and source
class names; default Button type is explicitly button to avoid accidental form
submission. `type="submit"` remains supported. Touch height increases from
40 to 52px (small 46px); no loss of accessible names or keyboard behavior.
Styling uses generated tokens, visible focus and reduced-motion handling.
Story must cover all four color variants, all three sizes, disabled, click,
submit and link behavior.
