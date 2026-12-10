# Migrating Expo UI to گمرک آسان

Read `docs/AGENTS.md` and `docs/consuming-expo.md` first. Only tokens are
shared with Expo.

- Replace local color constants with values read from
  `@workspace/gomrok-asaan/tokens` (light and dark). Delete the duplicated
  literals; do not leave compatibility copies of hex values.
- Keep fonts, hooks and components in the app until native equivalents are
  added to this package; derive their colors, radius and spacing from tokens.
- Do not import web components, `styles.css` or `native.css` into React Native.
- Grep the app for leftover hex values that match token colors, then run Expo
  typecheck and the dev workflow.
