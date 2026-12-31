---
name: persistent-agents
description: Use Supervisor to wake an approved profile, edit its project memory on request, and inspect earlier runs.
---

Use the qualified CLI namespace `pst pstdio.agents`. Use `list` and `show --agent-id <id>` to discover profiles, their current harness, workspace and revisions. Run `wake --agent-id <id> --key <stable-request-key> --prompt <task>` when the user asks to start new work. Keep the same key and task when checking the same wake after an interrupted response. Use a new key for a new task or when explicitly retrying after a confirmed refusal and repairing its cause. Check `runs list --agent-id <id>` to find earlier session IDs.

Write one or two sentences about the task before using tools and finish in plain text. During the run, use `pst pstdio.agents activity post --message '…'` for extra updates and `pst pstdio.channels post --message '…'` for decisions or urgent alerts on an approved Slack source. Keep private details out of Slack. Reuse the same `--key` for a retry.

Browse earlier sessions for this Supervisor with `pst sessions list --anchor-type persistent-agent --anchor-id <id> --archived --json`. This includes Slack threads and routine sessions. Search their saved messages with `pst pstdio.agents recall --agent-id <id> --query "search terms"`. Follow `nextCursor` with `--cursor` and the same filters. Check coverage and verify the source session before relying on an old decision. Keep private details out of shared replies.

When another topic needs the user's attention later, use `pst pstdio.agents wakes schedule --at <ISO-timestamp-with-offset> --key <stable-topic-key> --prompt <follow-up-task>`. Include instructions to check whether the topic still needs attention before raising it. Schedule one follow-up at a time and record its ID with the topic in the workplan. If scheduling or dispatch is interrupted, find the wake by its key in `wakes list` and run `wakes retry --wake-id <wakeId>`. When the project has more than one profile, pass your current profile's ID with `--agent-id`. Use `wakes list` to check recent wakes and `wakes cancel --wake-id <wakeId>` to cancel one before it starts. The wake starts a new Supervisor task if Supervisor is on and available at that time.

An uncertain run may already have created a session. Inspect `runs show --run-id <id>` and Sessions. Use `runs refresh --run-id <id>` to check for the original receipt.

For an uncertain one-time wake, use `wakes retry --wake-id <wakeId>` to recover its receipt. If Prompt Studio still cannot confirm the session, ask the owner to check Sessions for the original task. Once its outcome is verified and no matching session is active, they can choose **Review task** and **Stop tracking this wake** in Activity. Keep the original key while checking the wake. Use a new key after a confirmed refusal or for a different task.

For a legacy run without an admission key, use `runs reconcile --decision adopt` to link the uniquely matching session if it appears. Use `--decision abandon` when the saved run confirms submission never began.

Keep instruction and memory changes explicit. Read the current revision with `identity read` or `memory read`. Apply only authorized changes. On a stale revision, show the current content to the owner and resolve competing edits before you submit the updated batch. Store only approved project facts in MEMORY.md. Treat instructions and memory as context for new sessions and use Prompt Studio’s usual repository and permission controls.

To group memories, use `pst pstdio.agents memory read --agent-id <id>` and pass its revision to `pst pstdio.agents memory apply --agent-id <id> --expected-revision <revision> --operations '<JSON array>'`. Create, rename or reorder categories in one `{"kind":"set-categories","categories":[...]}` operation with the full updated list. Keep existing IDs, including `general`. For a new category append an object such as `{"id":"delivery","name":"Delivery","color":"teal","icon":"rocket"}`. Move entries with `{"kind":"categorize","entryId":"tests","category":"delivery"}` in the same batch. Remove only empty categories.
