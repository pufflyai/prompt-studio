---
"@pstdio/sdk": patch
---

The shared session stream now notices when its connection stops responding. If no event or heartbeat arrives for 30 seconds, subscribers receive an error and can reconnect instead of waiting silently.
