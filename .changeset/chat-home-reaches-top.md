---
"@pstdio/ui": patch
"pstdio": patch
---

Pressing Home in a long conversation now goes to its first message, after clicking message text or with a control in the conversation focused. Before, it could stop partway down while earlier messages were still loading. Home inside a scrolled tool output still scrolls that output, and in a conversation with nothing to scroll it no longer stops following new messages.
