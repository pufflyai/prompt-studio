---
"pstdio": patch
"@pstdio/sdk": patch
"@pstdio/ui": patch
---

Keep converted documents editable on SQLite, including fields that were saved before their first collaborative edit.

Switching panels keeps an open note ready for typing while the host is slow or disconnected. Pending edits stay in the open editor until they sync. Two editors saving the same workspace file can now finish without invalidating each other’s file checks.
