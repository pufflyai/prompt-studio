---
"pstdio": patch
---

Turn on Cloud sync for a project with a very large extension owner without freezing the app or losing the project. The first upload now reads records in short steps and no longer rewrites every record when Cloud accepts it, and a database statement that is too large fails on its own instead of hiding every project until restart.
