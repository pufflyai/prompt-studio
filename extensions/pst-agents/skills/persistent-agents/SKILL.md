---
name: persistent-agents
description: Use Supervisor to wake an approved profile, edit its project memory on request, and inspect earlier runs.
---

Use the qualified CLI namespace `pst pstdio.agents`. Use `list` and `show --agent-id <id>` to discover profiles, their current harness, workspace and revisions. Run `wake --agent-id <id> --key <stable-request-key> --prompt <task>` when the user asks to start new work. Keep the same key and task when checking the same wake after an interrupted response. Use a new key for a new task or when explicitly retrying after a confirmed refusal and repairing its cause. Check `runs list --agent-id <id>` to find earlier session IDs.

When another topic needs the user's attention later, use `pst pstdio.agents wakes schedule --at <ISO-timestamp-with-offset> --key <stable-topic-key> --prompt <follow-up-task>`. Include instructions to check whether the topic still needs attention before raising it. Schedule one follow-up at a time and record its ID with the topic in the workplan. Retry an interrupted scheduling call with the same time, key, and prompt. Use `wakes list` to check recent wakes and `wakes cancel --run-id <id>` to cancel one. The wake starts a new Supervisor task if Supervisor is on and available at that time.

A run marked uncertain may already have created a session. Inspect `runs show --run-id <id>` and the Sessions history. Use `runs refresh --run-id <id>` to recover a durable host receipt. Retry the original request in Supervisor with its existing key if necessary. Only for legacy requests without an admission key, ask the owner to resolve it before a new wake. Use `runs reconcile --decision adopt` to link the uniquely matching session when it appears. Use `--decision abandon` only when the receipt confirms submission never began.

Keep instruction and memory changes explicit. Read the current revision with `identity read` or `memory read`. Apply only authorized changes. On a stale revision, show the current content to the owner and resolve competing edits before you submit the updated batch. Store only approved project facts in MEMORY.md. Treat instructions and memory as context for new sessions and use Prompt Studio’s usual repository and permission controls.
