---
name: Sync conflict resolution ordering
description: Avoid races between app-wide sync and a user's clearance-conflict choice.
---

Wait for the app-wide sync to finish before applying a clearance-tracking conflict choice.

**Why:** The app-wide sync includes multiple clearance sync passes; a local choice made during one can be overwritten by its later merge or upload result.

**How to apply:** When changing clearance conflict resolution, check whether the shared app sync is active and serialize the choice after it. Test with a conflict created from differing local and server revisions, then reload before resolving.
