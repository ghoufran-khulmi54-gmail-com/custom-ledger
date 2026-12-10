---
name: Figma Make imports
description: Safe revision workflow for populated Figma Make files through the connected Figma MCP.
---

Do not replace an already populated Figma Make project with `send_code_to_figma`. For a revised version, create a separate blank Make file, import the complete source there, and leave the original intact. Follow the returned archive, upload, and continuation arguments exactly; the upload URL is temporary.

**Why:** The Figma import flow treats successful imports as non-replaceable, and reusing the populated destination risks losing the existing version.

**How to apply:** When revising an existing Make file, preserve it and use a new Make destination for the revised project.
