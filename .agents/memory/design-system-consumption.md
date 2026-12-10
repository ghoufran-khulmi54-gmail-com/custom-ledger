---
name: Design-system consumer checks
description: Why a working style-guide preview does not prove that another artifact can import its public components.
---

Validate the public package boundary before adopting a design system in a
consumer; preview-relative imports alone are not sufficient.

**Why:** The design-system scaffold placed UI modules in a nested directory
while its public component export glob pointed one level above them. Relative
preview imports and a successful preview typecheck could conceal that mismatch.

**How to apply:** After scaffolding, compare public export targets with the
actual modules and resolve a representative public primitive before migrating
an app. Keep this separate from visual review of the component browser.
