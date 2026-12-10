/* GENERATED FROM tokens.json -- DO NOT EDIT. Run scripts/build-tokens.mjs. */
// Portable design tokens (colors as hex). Web consumes the theme via
// src/index.css; mobile (Expo) and any other platform import this object so the
// whole product shares one source of truth.
export const tokens = {
  "color": {
    "light": {
      "background": "#f4f7fb",
      "foreground": "#15243b",
      "card": "#ffffff",
      "cardForeground": "#15243b",
      "popover": "#ffffff",
      "popoverForeground": "#15243b",
      "primary": "#1d4ed8",
      "primaryForeground": "#ffffff",
      "secondary": "#eaf0ff",
      "secondaryForeground": "#24427a",
      "muted": "#f0f3f8",
      "mutedForeground": "#536277",
      "accent": "#f5be57",
      "accentForeground": "#442c07",
      "destructive": "#b52b3b",
      "destructiveForeground": "#ffffff",
      "border": "#d9e2ef",
      "input": "#8291a7",
      "ring": "#1d4ed8",
      "chart1": "#1d4ed8",
      "chart2": "#116c50",
      "chart3": "#b56d10",
      "chart4": "#b52b3b",
      "chart5": "#7854b5",
      "sidebar": "#ffffff",
      "sidebarForeground": "#33445e",
      "sidebarBorder": "#d9e2ef",
      "sidebarPrimary": "#1d4ed8",
      "sidebarPrimaryForeground": "#ffffff",
      "sidebarAccent": "#edf3ff",
      "sidebarAccentForeground": "#2345a3",
      "sidebarRing": "#1d4ed8"
    },
    "dark": {
      "background": "#101827",
      "foreground": "#edf2fa",
      "card": "#192438",
      "cardForeground": "#edf2fa",
      "popover": "#192438",
      "popoverForeground": "#edf2fa",
      "primary": "#91b5ff",
      "primaryForeground": "#12264e",
      "secondary": "#263858",
      "secondaryForeground": "#e5edff",
      "muted": "#223047",
      "mutedForeground": "#b7c5dc",
      "accent": "#f0c36a",
      "accentForeground": "#322100",
      "destructive": "#ffabb2",
      "destructiveForeground": "#47121b",
      "border": "#35465f",
      "input": "#778ba8",
      "ring": "#91b5ff",
      "chart1": "#91b5ff",
      "chart2": "#7bd7b3",
      "chart3": "#f0c36a",
      "chart4": "#ffabb2",
      "chart5": "#c0abf7",
      "sidebar": "#192438",
      "sidebarForeground": "#dbe7fa",
      "sidebarBorder": "#35465f",
      "sidebarPrimary": "#91b5ff",
      "sidebarPrimaryForeground": "#12264e",
      "sidebarAccent": "#263858",
      "sidebarAccentForeground": "#dbe7fa",
      "sidebarRing": "#91b5ff"
    }
  },
  "fontFamily": {
    "sans": [
      "Vazirmatn",
      "sans-serif"
    ],
    "serif": [
      "Georgia",
      "serif"
    ],
    "mono": [
      "JetBrains Mono",
      "monospace"
    ]
  },
  "radius": "0.625rem",
  "spacing": "0.25rem"
} as const;

export type Tokens = typeof tokens;
export default tokens;
