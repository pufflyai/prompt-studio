---
"pstdio": minor
"@pstdio/sdk": patch
---

Remove Cloud folder copies, `.pstignore` and the `pst projects folder` commands. Cloud syncs project data and `.pstdio` files only, and leaves `node_modules`, `.git`, `.DS_Store` and `Thumbs.db` on each device. Opening a Cloud project on another computer now clones its git remote or starts an empty folder, which also works on Windows. If you relied on a folder copy, restore it with your current version before you update: this version can no longer read it and deletes its local cache. The SDK folder copy methods are deprecated and always reject.
