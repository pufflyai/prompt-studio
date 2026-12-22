---
"@pstdio/ui": patch
"@pstdio/sdk": patch
"pstdio": patch
---

Avoid repeated layout reads while streaming chat messages and reduce the cost of processing large transcript updates. Keep tree drag previews and chat outline styling local so terminal and editor updates do less work.
