---
name: Commission desk line endings
description: Preserving CRLF in the commission desk app while checking patches.
---

The commission desk `app.js` uses CRLF line endings. Keep that format when editing; normal diff checks may incorrectly flag added CRLF lines as trailing whitespace unless CRLF is explicitly recognized.

**Why:** Changing line endings across this large file creates a noisy diff unrelated to the code change.

**How to apply:** Use `git -c core.whitespace=cr-at-eol diff --check` when reviewing changes that add lines to `app.js`.
