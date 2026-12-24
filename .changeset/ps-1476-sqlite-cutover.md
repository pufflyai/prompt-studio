---
"pstdio": patch
"@pstdio/ui": patch
---

The app now runs on SQLite. The packaged host no longer includes the PGlite engine. Keep your previous build and a full backup until your existing home has been converted offline. Opening the app can finish a committed switch but cannot start a conversion.

Keep pending Markdown edits through panel switches and allow concurrent editors to finish saving the same workspace file.

Open the workbench without loading the chat panel or Markdown editor up front. Chat link handlers can now import the parser from `@pstdio/ui/chat-links`.
