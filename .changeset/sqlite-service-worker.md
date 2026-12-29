---
"pstdio": minor
---

Prompt Studio uses SQLite in a dedicated database worker. Existing PGlite directories require an offline migration to a separate home. Prompt Studio refuses to overwrite an existing database or silently start over.
