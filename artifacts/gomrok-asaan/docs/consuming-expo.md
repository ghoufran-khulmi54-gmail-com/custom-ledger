# Consuming گمرک آسان in Expo apps

Read `artifacts/gomrok-asaan/docs/AGENTS.md` first. Expo support is
**tokens only**: this package ships no React Native components, native theme
module or font hook. Do not import `components/*`, `styles.css` or
`native.css` into React Native; they are DOM/CSS.

```tsx
import { tokens } from "@workspace/gomrok-asaan/tokens";

const colors = tokens.color.light; // hex strings; tokens.color.dark as well
const radius = tokens.radius.endsWith("rem")
  ? Number.parseFloat(tokens.radius) * 16
  : Number.parseFloat(tokens.radius);
```

`tokens.fontFamily` gives CSS family stacks (Vazirmatn, JetBrains Mono); load
the matching Expo Google Fonts packages in the app and map registered names
there. Build StyleSheets from token values in the app; never copy literals.
Set `app.json` `splash.backgroundColor` from `tokens.color.light.background`.

Add `@workspace/gomrok-asaan` to Expo `dependencies`. If shared native
components are needed later, add them to this package first (see AGENTS.md).
