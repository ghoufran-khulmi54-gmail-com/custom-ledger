# Migrating web UI to گمرک آسان

Read `artifacts/gomrok-asaan/docs/AGENTS.md` and
`artifacts/gomrok-asaan/docs/consuming-web.md` first. Use this guide
when a web app, including a fresh scaffold, already has local theme or component
copies.

## Replace the local theme

Replace the app's Tailwind/theme setup with the package import from the web
consumption guide.

- Remove the app's own `@import "tailwindcss"`, plugin imports, and generated
  `:root` / `.dark` token definitions.
- Keep app-specific CSS that is not a theme or package-provided primitive.
- For consumers without Tailwind v4, use the plain native CSS entry instead.

## Rewrite imports

Rewrite local imports of families this package provides to
`@workspace/gomrok-asaan/components/<family>` (button, field, card, badge,
table, dialog, navigation, toast, empty-state) and `cn` to
`@workspace/gomrok-asaan/lib/utils`. Replace a local toast hook with the
package `ToastProvider`/`useToast`. App-specific compositions stay local but
compose package primitives.

## Delete superseded files

Delete local copies of package-provided components, `cn` and toast hooks once
every caller is rewritten, and dependencies used only by them.

## Native-HTML apps (the commission desk)

1. Add `@workspace/gomrok-asaan` as a `workspace:*` dependency.
2. Load `@workspace/gomrok-asaan/native.css` before the app's own CSS.
3. Delete the app's rules (and old `:root` palette) for the aliased classes
   listed in `consuming-web.md`; keep layout/product rules (header, grids,
   reports, calendars).
4. Keep markup, IDs, `showToast`, `setAppView`, modal controllers,
   permissions, Auth, Supabase and calculations unchanged. Optionally add the
   documented Dialog enhancements (Escape, backdrop, focus return) in the app's
   own controller.
5. Replace inline `--card-accent` hex values with token variables.

## Verify migration

Grep for remaining local component imports and duplicated token literals, then
run typecheck and the dev server.
