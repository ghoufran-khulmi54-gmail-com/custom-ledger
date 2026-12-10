---
name: pnpm install link drift
description: Verify the installed workspace links after catalog or lockfile changes.
---

After workspace catalog or dependency changes, verify that installed package links resolve to the versions recorded in the lockfile. A normal install can leave stale workspace links even when the lockfile is correct; a forced install may be needed to rebuild the links.

**Why:** A Vite catalog update left some workspace symlinks on the previous patch release, causing duplicate Vite types and a TypeScript plugin mismatch.

**How to apply:** Compare resolved package versions and symlink targets after dependency updates. If the lockfile is correct but installed links are stale, run `pnpm install --force`, then typecheck, build, and restart affected workflows.
