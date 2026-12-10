---
name: Offline Excel loading
description: Keep Excel import/export available offline without blocking the app's initial load.
---

Keep the spreadsheet library bundled locally, but dynamically import it only when a user requests Excel import or export. Do not static-import it into the main entry, preload it automatically, or depend on a CDN.

**Why:** The user chose to minimize startup downloads and accepted that Excel must first be loaded online before it is available offline. A remote CDN would not support the app's offline use.

**How to apply:** Keep Excel import/export asynchronous. Let the service worker cache the local chunk after first use so later offline sessions can reuse it, and ensure tests await the async operations.

Give each service-worker shell a new cache name on upgrades. During activation, remove stale caches best-effort, report deletion failures, and still claim clients; when serving offline navigation, read the current shell cache before any older cache can shadow it.

**Why:** If stale-cache cleanup rejects, activation must not leave the new worker waiting, and a global cache lookup can otherwise serve an outdated page before the newly installed shell.

**How to apply:** Bump the shell cache name with each update, use settled cleanup results so one old-cache error does not block `clients.claim()`, and resolve navigation fallbacks from the active cache.
