/* GENERATED FROM tokens.json -- DO NOT EDIT. Run scripts/build-tokens.mjs. */
// Portable design tokens (colors as hex). Web consumes the theme via
// src/index.css; mobile (Expo) and any other platform import this object so the
// whole product shares one source of truth.
export const tokens = {
  "color": {
    "light": {
      "background": "#f8fafc",
      "foreground": "#0f172a",
      "border": "#cbd5e1",
      "card": "#ffffff",
      "cardForeground": "#0f172a",
      "popover": "#ffffff",
      "popoverForeground": "#0f172a",
      "primary": "#2563eb",
      "primaryForeground": "#ffffff",
      "secondary": "#e2e8f0",
      "secondaryForeground": "#0f172a",
      "muted": "#f1f5f9",
      "mutedForeground": "#475569",
      "accent": "#dbeafe",
      "accentForeground": "#1e3a8a",
      "destructive": "#dc2626",
      "destructiveForeground": "#ffffff",
      "input": "#cbd5e1",
      "ring": "#2563eb",
      "chart1": "#2563eb",
      "chart2": "#16a34a",
      "chart3": "#d97706",
      "chart4": "#7c3aed",
      "chart5": "#db2777",
      "sidebar": "#f1f5f9",
      "sidebarForeground": "#0f172a",
      "sidebarBorder": "#cbd5e1",
      "sidebarPrimary": "#2563eb",
      "sidebarPrimaryForeground": "#ffffff",
      "sidebarAccent": "#dbeafe",
      "sidebarAccentForeground": "#1e3a8a",
      "sidebarRing": "#2563eb"
    },
    "dark": {
      "background": "#0f172a",
      "foreground": "#ffffff",
      "border": "#334155",
      "card": "#1e293b",
      "cardForeground": "#ffffff",
      "popover": "#1e293b",
      "popoverForeground": "#ffffff",
      "primary": "#2563eb",
      "primaryForeground": "#ffffff",
      "secondary": "#334155",
      "secondaryForeground": "#ffffff",
      "muted": "#1e293b",
      "mutedForeground": "#94a3b8",
      "accent": "#1e3a8a",
      "accentForeground": "#dbeafe",
      "destructive": "#b91c1c",
      "destructiveForeground": "#ffffff",
      "input": "#334155",
      "ring": "#60a5fa",
      "chart1": "#2563eb",
      "chart2": "#22c55e",
      "chart3": "#f59e0b",
      "chart4": "#38bdf8",
      "chart5": "#a78bfa",
      "sidebar": "#0b1220",
      "sidebarForeground": "#ffffff",
      "sidebarBorder": "#334155",
      "sidebarPrimary": "#2563eb",
      "sidebarPrimaryForeground": "#ffffff",
      "sidebarAccent": "#1e293b",
      "sidebarAccentForeground": "#ffffff",
      "sidebarRing": "#60a5fa"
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
  "radius": "0.5rem",
  "spacing": "0.25rem"
} as const;

export type Tokens = typeof tokens;
export default tokens;
