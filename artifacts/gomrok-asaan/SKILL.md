# گمرک آسان

Read `docs/AGENTS.md` before consuming or changing this package.

This is a source-backed design system extracted from the existing native-HTML
commission desk. Native elements and events are retained; no alternate headless
library is substituted. The source has no written design-guideline document.
Its observable design rules are RTL layout, permanent form labels, separately
formatted LTR financial amounts, distinct clearance labels, explicit sync
states, and internally scrolling financial tables. See the exact source
locations in `docs/references/components/`.

The source light theme used warm paper, mineral teal and restrained ochre.
The user requested revisions to colors, sizing and layout; the current proposal
uses blue and white, with a compact account-first Overview rather than a large
promotional banner. Both light and dark palettes are derived, awaiting pilot
approval. Vazirmatn, JetBrains Mono and the checked original SVG mark remain.

For this requested redesign, target heights increase to 52px (small buttons
46px); controls use 17px text, visible keyboard focus and reduced-motion support.
These are intentional accessibility changes, not claims of exact source sizes.
Use primary for the main action, secondary for routine alternatives and
destructive only for destructive intent. Status text must remain understandable
without color. Do not hide financial columns on mobile.

The five-family pilot is implemented; four remaining source families await
approval. Do not migrate the application until the required inventory is complete.
Samples are synthetic and must never import the desk's Auth, financial state,
calculation or synchronization modules. This artifact is not deployable.
