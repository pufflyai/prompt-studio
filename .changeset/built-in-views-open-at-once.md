---
"@pstdio/ui": patch
"pstdio": patch
---

Boards, lists, tables and controls open without showing the page loader first. Prompt Studio loads their code shortly after it starts, and a view opened before that shows its own skeleton. `@pstdio/ui/data-table-skeleton` and `@pstdio/ui/kanban-skeleton` provide these skeletons without the full components.
