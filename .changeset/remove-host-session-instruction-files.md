---
"pstdio": patch
"@pstdio/sdk": patch
---

Remove the session instruction API from nightly and preview builds. Extensions can write AGENTS.md in their own workspace and submit tasks with its workspace ID. Upgrades keep session history and receipts. Pending work that depends on retired host instructions fails so it cannot run without them.
