---
"pstdio": patch
"@pstdio/sdk": patch
---

Remove the nightly-only session instruction API. Extensions can write AGENTS.md in their own workspace and submit the task with its workspace ID. Upgrades keep sessions and receipts but retire host instruction bindings.
