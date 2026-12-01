---
"@pstdio/workbench": patch
---

Open conversations keep updating after their live connection drops. The conversation reconnects by itself with backoff, whether its watch ended, failed or stalled, and any connection error clears as soon as updates arrive again. Nobody has to press Retry.
