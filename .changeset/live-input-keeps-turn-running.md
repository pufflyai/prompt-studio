---
"pstdio": patch
"@pstdio/ui": patch
---

A message sent to a running agent no longer locks the composer while the agent finishes its current tool, and the running tool keeps its progress spinner above the message until the agent reads it.
