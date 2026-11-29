---
"pstdio": patch
"@pstdio/ui": patch
"@pstdio/workbench": patch
---

Avoid forcing layout while mounting overflow tooltips so newly opened views can start loading sooner.

Avoid reading unused inherited indentation while clearing zero indentation in the host Markdown editor.

Apply region focus requests before replacing mounted content while preserving keyboard mode, focused child editors and complete focus context.
