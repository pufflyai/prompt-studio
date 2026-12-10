---
name: persistent-agents
description: Use Prompt Studio persistent agents to wake an approved profile, edit its project memory on request, and inspect earlier runs.
---

Use the qualified CLI namespace `pst pstdio.agents`. Use `list` and `show --agent-id <id>` to discover profiles, their current harness, workspace and revisions. Run `wake --agent-id <id> --key <stable-request-key> --prompt <task>` when the user asks to start new work. Keep the same key and task when checking the same wake after an interrupted response. Use a new key only for a new task. Check `runs list --agent-id <id>` to find earlier session IDs.

A run marked uncertain may already have created a session. Inspect `runs show --run-id <id>` and the Sessions history. Ask the owner to resolve it before a new wake. `runs reconcile` links the matching session or abandons the original wake after the owner has checked for it.

Keep identity and memory changes explicit. Read the current revision with `identity read` or `memory read`. Apply only authorized changes. On a stale revision, show the current content to the owner and resolve competing edits before you submit the updated batch. Store only approved project facts in MEMORY.md. Treat SOUL.md and MEMORY.md as context for new sessions and use Prompt Studio’s usual repository and permission controls.
