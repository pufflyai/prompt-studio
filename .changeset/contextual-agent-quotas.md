---
"agent-quotas": minor
"session-browser": minor
"@pstdio/sdk": patch
"@pstdio/workbench": patch
"pstdio": patch
---

Move quota readings and history from Sessions into an expandable Agent Quotas status-bar popover and let status-bar widgets follow the active workbench view. Keep the quota readout stable as harnesses switch. The popover opens on the current harness and can show all harnesses with the current one first or chart one harness at a time.
