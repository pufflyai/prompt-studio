---
"pstdio": patch
"@pstdio/sdk": patch
"harness-open-code": patch
---

Use current workspace hooks and harnesses when a long-running Slack worker starts a session. On macOS and Linux, the local CLI can verify an active OpenCode shell without an invocation token in its environment.
