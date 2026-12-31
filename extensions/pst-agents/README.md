# Supervisor

Supervisor keeps approved instructions and project memory as you start new Prompt Studio sessions. Use an installed, authenticated harness and a ready project folder on the assigned device. Supervisor can receive messages from saved Slack sources there even when Cloud sync is unavailable. History cleanup and profile deletion still require a local project. The agent stays on the device where you create it.

Install the extension from the project directory with the path to this package.

```sh
pst extensions add /path/to/extensions/pst-agents
```

Expand **Supervisor** in the project navigation panel. Open **Activity** to start with the project’s default agent and model. Existing Supervisors keep their saved configuration. Choose **Instructions** to edit the instructions and **Save** in the header to apply changes. **Reset** restores the last saved instructions. The gear in the header opens **Supervisor configuration**. Manage [Slack sources](../pst-channels/README.md#use-supervisor) in Channels. **Memories** and **Routines** each have their own section.

**Activity** shows messages you send here, follow-ups in linked Supervisor sessions, and messages from Slack through Channels. Slack messages and replies show the sender’s Slack display name when available. Older messages and messages without a resolved name show **Slack**. Planner changes appear between conversations, placed by when each conversation started. Each conversation lists its linked resources below the first message: tickets whose status, tags or relations it changed, and any ticket, session, preview or other resource linked to its session. Choose one to open it beside Activity. Resources that can no longer open are hidden. A conversation with more than six messages shows the first two and last two. The full-width button shows how many messages are hidden. Choose it to expand the conversation in place. Choose **Collapse messages** in the header to return to the first two and last two messages. Choose **Show full message** below a long message to read all of it in place. Open a conversation in Sessions to see the full history, including progress and tool calls.

In **Activity**, type in **Leave a reply…** below the last message in a conversation. Conversations stay in the order they started, and each one keeps its own draft. Use the paperclip on the left to attach files. It stays level with the send button as you type more lines. Send a message from the bottom composer to start a separate conversation. You can start a conversation or reply to another one while Supervisor is still working: each conversation runs in its own session, and replies to a busy conversation wait in its queue. Your message appears as soon as you send it. If it cannot be sent, it stays in its conversation with the reason. Choose **Retry** to send it again or **Edit** to change it first. Choose the **Open in Sessions** icon in the top right of a conversation to open its full session. Above the composer, Activity shows the next three routine runs and the next three queued one-time wakes in local time, earliest first. Choose **Cancel wake** to cancel a one-time task, or **Cancel this run** to skip one routine occurrence and keep future runs scheduled.

Each new session starts in its own folder under `.pstdio/extension-storage/pstdio.agents/agent-workspaces/`. The extension writes the approved instructions and memory there and generates an AGENTS.md for that run. Agents load it through normal instruction discovery. A local `CLAUDE.md` imports the same file for Claude Code. Supervisor asks the agent to describe its plan before using tools, then includes the saved task unchanged. The extension only writes inside its own folder.

Use the switch below the Activity composer to turn Supervisor on or off. Existing agents default On.
Off prevents new manual, scheduled and channel admissions without deleting settings,
instructions, memory, run history or sessions. Accepted requests and
reviews may finish and their receipts remain readable. Turn the Supervisor On to resume
new work; missed routine times are skipped. The switch changes only operational
state, preserving the saved configuration and document revisions.

Each project can create one Supervisor. Earlier profiles and their data remain in storage. The UI opens the canonical Supervisor when it exists. In older projects it opens the first saved profile in name order and keeps the remaining profiles in storage.

## Commands

Use the qualified namespace so the existing `pst agents` harness commands remain available.

```sh
pst pstdio.agents create --harness '{"harnessId":"<supported-harness-id>"}' --identity 'Review changes for correctness and maintainability.'
pst pstdio.agents list
pst pstdio.agents show --agent-id <agent-id>
pst pstdio.agents wake --agent-id <agent-id> --key review-2026-12-10 --prompt 'Summarize the current worktree changes.'
pst pstdio.agents runs list --agent-id <agent-id>
```

Supervisor uses the default project folder. Saving Supervisor configuration moves a legacy profile to the default project folder. Read the profile for `configRevision` before using `configure`, or read the current instructions with `identity read` before using `identity update`.

## Project memory

**Supervisor → Memories** groups entries by category and then by the local day they were added. Open **Display settings** to switch the two levels, turn off either grouping level, or show the oldest entries first. Choose **None** under **Group by** for a flat list. **Reset** restores the original view. Your display choices stay on this device for this project and leave the order in MEMORY.md unchanged.

Choose **Add memory** or the pencil on a memory to open a dialog. Select the category and edit the text, then choose **Save entry**. **Cancel** discards your draft.

Choose **Edit categories** to add or rename a group, choose its color and icon, or drag it to change the order. Save the categories, then edit a memory to move it. Empty categories stay available in the editor. Move all memories out before deleting a category. General is the fallback for older entries and can be renamed.

Each card shows when the memory was added and when its text or category was last edited, in your local time. Older entries show only the times recorded since this feature was introduced. Restoring a revision restores its saved timestamps. These dates stay out of MEMORY.md.

Keep project facts in MEMORY.md and manage its individual entry cards in **Supervisor → Memories**. It holds up to 128 entries of NFC-normalized Markdown, with no limit on the total length. A stale batch leaves the approved document unchanged. Review the latest saved version before reapplying a stale draft. An entry deleted elsewhere cannot be overwritten by that draft; restoring its content requires explicitly adding a new entry. Typing during a pending save stays in the editor for the next save.

```sh
pst pstdio.agents memory read --agent-id <agent-id>
pst pstdio.agents memory apply --agent-id <agent-id> --expected-revision <revision> \
  --operations '[{"kind":"add","entryId":"tests","content":"Use Bun for focused tests.","provenance":[{"kind":"user-authored"}]}]'
pst pstdio.agents memory history --agent-id <agent-id>
pst pstdio.agents memory rollback --agent-id <agent-id> --expected-revision <revision> --from-revision <older-revision>
```

To edit categories as an agent, use `memory read` and keep its revision and ordered `categories` array. Send one `{"kind":"set-categories","categories":[...]}` operation with the complete updated array. For example, append `{"id":"delivery","name":"Delivery","color":"teal","icon":"rocket"}`. Keep existing IDs when renaming. Use up to 64 distinct names of at most 64 characters. The same batch can include `{"kind":"categorize","entryId":"tests","category":"delivery"}`. Keep the `general` ID and all IDs still in use. Changing category definitions preserves entry timestamps and the order of the session Markdown. Restoring memory also restores its category definitions.

Use a stable entry ID to replace or remove an entry. Restoring memory creates a new revision and preserves the earlier source references. Run `history cleanup` periodically to remove identity and project-memory revision records outside the newest 50 revisions or older than 90 days. Cleanup always preserves current approved content and every version pinned by a retained run, including uncertain runs. The result reports the older pinned versions. Run receipts stay indefinitely because removing a wake key could execute an earlier request again. Cleanup uses bounded indexed pages and guarded batches; repeat it if another editor or wake changed the agent while it ran.

```sh
pst pstdio.agents history cleanup --agent-id <agent-id>
pst pstdio.agents delete --agent-id <agent-id> --expected-revision <configRevision>
```

Deletion requires the owning device and the current configuration revision. Resolve uncertain submissions first. It removes the agent from the available list and atomically fences further wakes or edits, then removes unpinned revision records in bounded batches. Every submitted run and its frozen knowledge remain pinned for the entire lifetime of its exact host session, including completed sessions: a host follow-up can resume them at any time. The result reports `deleted: false` and `retainedRuns` while those sessions remain. Repeat the command after removing those exact sessions in Sessions to finish the erase.

Sessions applies the host's deletion rules, including refusing to delete a session with active or queued work. Receipts and snapshots remain pinned until the host confirms the exact session is absent. Workspace files and native harness history follow the host's deletion policy. The host collector below reclaims the physical bytes when they are unreachable.

**Storage qualification:** the supported host collector removes immutable asset bytes only when it can prove that current content, retained sessions, pending saves and recovery no longer reference them. Cleanup and deletion request one page of up to 50 candidates. `assetsCollected` reports a completed sweep and `assetCollection.nextCursor` lets you continue independently of the agent's deletion.

```sh
pst pstdio.agents history collect-assets --cursor <nextCursor>
```

Omit the cursor to start a new sweep. Older hosts have no collection result. If the owner has active transfers or an unverified sync root, the host keeps the bytes and returns the reason.

**Private owner memory:** USER.md remains disabled, including on local single-owner projects. The host's private storage and conversion guard protect files written through the private storage API. Enabling USER.md also requires an owner editing flow and a way to include its contents in a run without copying them into shared session or recovery data. Store project knowledge suitable for project storage.

## Uncertain wakes

Prompt Studio can lose the response after accepting a task. Open its Activity entry to recover the exact host receipt and session, including while Off. While a response remains uncertain, retrying the unchanged task in its existing composer keeps the same admission key. Do not send another task to bypass an unresolved receipt. A confirmed refusal includes its reason: repair the configuration, then explicitly send the preserved draft again with a fresh key.

Earlier wakes without durable host receipts retain their legacy reconciliation flow. Only those legacy records use the commands below to link a uniquely matching session or abandon a wake proven never submitted.

```sh
pst pstdio.agents runs show --run-id <run-id>
pst pstdio.agents runs reconcile --run-id <run-id> --decision adopt
pst pstdio.agents runs reconcile --run-id <run-id> --decision abandon
```

## Validation

```sh
bun run --cwd extensions/pst-agents test
bun run --cwd extensions/pst-agents typecheck
pst extensions check ./extensions/pst-agents
```

## Weekly memory and instruction review

New Supervisors include **Review memories and instructions** every Monday at 09:20 in the time zone of the device that creates the profile. Setup through Activity leaves both default routines paused. CLI setup enables both. In **Supervisor → Routines**, you can edit the prompt, pause the review or run it now.

The prompt asks Supervisor to check the last seven days of conversations against project memory and instructions, identify stale or conflicting guidance and suggest consolidations in Activity for your approval. It asks for no edits or channel messages. This is an ordinary routine with the Supervisor’s existing permissions.

Updates preserve existing profiles. To add a Monday review to one of them, substitute your time zone and agent ID if needed.

```sh
pst pstdio.agents routines create --agent-id project-agent --name 'Review memories and instructions' \
  --cadence weekly --time 09:20 --timezone Europe/Berlin \
  --prompt 'Compare the last seven days of Supervisor conversations with project memory and instructions. Propose corrections and consolidations in Activity for owner approval. Do not edit anything or send channel messages.'
```

## Project checks every four hours

Activity creates the project check paused. Enable it in **Routines** to check the project every four hours, starting at midnight UTC. The CLI create command starts this check automatically. By default, Supervisor delegates implementation and repairs to other agents. If nobody is available, it records the blocker and checks again later. It tracks engineering work in your project's ticket manager and assigns available agents through linked sessions where supported. It investigates failed checks with the owner and checks for progress before intervening in supervised work. If no ticket is ready, it looks for one small improvement backed by evidence.

Each check keeps work moving without waiting to be asked. Supervisor starts ready tickets while session capacity is free. It picks up sessions that stopped with an open question, review findings, failing checks or an unowned draft PR. It merges what project rules or your standing authorization allow. It does not poll inside a run; it schedules a wake for results that arrive later. It holds only the pull requests, releases or tickets you name. When you give a standing rule, such as which PRs it may merge, it saves the rule to project memory. Each check also confirms that the previous update reached you.

Updates explain what changed for the milestone, what a wait blocks and what comes next. They link to the sessions, tickets, pull requests and checks they name. Supervisor replies in plain English and covers one topic at a time. A decision reply opens with one bold question and follows with brief reasoning. Supervisor can schedule a separate wake for the next topic. Ask for a comprehensive summary when you need one. Activity keeps automation instructions in the underlying session.

Activity shows the opening before the first tool call, any posts, then the final reply. A single reply appears once. During a run, use `pst pstdio.agents activity post --message "Started the review"` to add an update. Use `pst pstdio.channels post --message "Can I proceed?"` for questions and alerts on an [approved Slack source](../pst-channels/README.md#supervisor-alerts). Activity shows the channel once Slack delivery is confirmed. Use the same `--key` to retry a post.

Supervisor writes updates directly in Markdown. When the session browser is available, Supervisor renames its own session to describe the task, for example `supervisor: Review release checks`.

In a local project, use the trash icon and choose **Delete routine** to remove a schedule and its occurrence history. Wait for any active run to finish first. Past tasks remain in Activity. If cleanup is interrupted, the scheduler resumes it while the project remains local. Supervisor checks that the project is local before submitting each batch of up to 99 occurrences. A batch already submitted can finish after sync starts. You can also choose **Finish deletion** in Routines or retry the delete command with the original routine ID and revision.

Choose **Pause** under **Routines** to stop future checks, or cancel the next check in **Activity**. Off prevents new work. Missed checks and overlapping runs are skipped. Existing Supervisors keep their saved instructions and schedules when the extension updates. You can ask an existing Supervisor to schedule a wake in Activity, or add that guidance to its instructions and routine prompt.

## One-time wakes

Supervisor can schedule a one-time follow-up from a running task. You can also schedule one through the CLI:

```sh
pst pstdio.agents wakes schedule --at '<ISO timestamp with time zone>' \
  --key review-follow-up --prompt 'Check whether the review still needs a decision.'
pst pstdio.agents wakes list
pst pstdio.agents wakes retry --wake-id <wake-id>
pst pstdio.agents wakes cancel --wake-id <wake-id>
```

Queued wakes survive a host restart. Supervisor needs to be on and available at the time of the wake. If scheduling reports that your host lacks support, update Prompt Studio before trying again. Cancel a wake using the `wakeId` shown by scheduling or by `wakes list`, before it starts a Supervisor task. After it starts, open its session to stop the active request.

If scheduling or dispatch is interrupted, look up the wake by its key in `wakes list` and retry using its wake ID. The wake retains its original time, task, and Supervisor profile across attempts. If the task was refused, resolve the reason and schedule a new wake with a new key. If a submission was interrupted and Prompt Studio cannot confirm its receipt, check Sessions for the original task. In Activity, open **Review task** and choose **Stop tracking this wake** when you have verified its outcome. This clears the unresolved wake without starting a second submission.

## Routine sessions and schedules

Each routine uses one session for up to eight runs, including the first. The ninth starts a new session. Replies to new Slack alerts on a matching Supervisor source continue that session, even after later runs start a new one. Several alert threads can share the same session. Changes to the routine, instructions, memory or agent configuration start a fresh session. Supervisor also starts fresh after a failed or cancelled run or if the previous session is unavailable. Skipped checks do not count.

Use `--cadence every-four-hours` with `routines create` or `routines configure` for checks at 00:00, 04:00, 08:00, 12:00, 16:00 and 20:00 UTC. Keep the saved time and time zone when editing an interval routine.

Open **Supervisor → Routines → Add routine**. Enter a title and a prompt. New routines run daily at 09:00 in your local time zone. Editing a routine keeps its schedule. Use the CLI to set a different schedule. Supervisor adds a short opening instruction before the saved prompt and uses the agent’s separately frozen Instructions and approved memory.

Pause stops future scheduled tasks. Supervisor Off prevents new manual, scheduled and channel-triggered work while preserving accepted sessions, configuration and history. The host retains durable occurrence identities and receipt-first recovery across reloads. New routines skip an overlapping occurrence by default; the CLI also supports one coalesced continuation.

```sh
pst pstdio.agents routines create --agent-id <agent> \
  --time 09:00 --timezone Europe/Stockholm --prompt 'Review the changes.'
pst pstdio.agents routines list --agent-id <agent>
pst pstdio.agents routines history --routine-id <routine>
pst pstdio.agents routines delete --routine-id <routine> --expected-revision <revision>
```

Earlier saved prompts, configuration revisions and occurrence payloads remain readable. Legacy executable checks are no longer invoked. Already accepted work still recovers from its original receipt and frozen prompt.
An earlier unaccepted routine intent without a verifiable frozen routine revision is refused; the next eligible occurrence can run. Pausing or changing a routine before admission also refuses its pending intent.

## Browse previous Supervisor sessions

Ask Supervisor to find an earlier decision or pick up unfinished work. New sessions include instructions for looking up previous conversations, including Slack threads and archived sessions. Existing profiles keep their saved instructions.

```sh
pst sessions list --anchor-type persistent-agent --anchor-id project-agent --archived --json
pst pstdio.agents recall --agent-id project-agent --query "release decision"
```

For an older profile, use its ID from `pst pstdio.agents list`.

## Recall and release qualification

`recall --agent-id <agent> --query <text>` searches bounded host-owned saved history,
with optional `--created-from`, `--created-to`, and terminal `--outcome` filters.
Each call resolves at most 50 associated sessions and scans at most 256 KiB of
checkpoint bytes; output is at most 200 hits and 64 KiB of excerpt text. Original
session/message IDs and source session links are retained. Continue with the same
filters and returned `--cursor`. Restart after a stale cursor or host restart.

Coverage is explicit for each selection. Remote/native-only or missing checkpoints
are unavailable; oversized messages are omitted with partial coverage. Request IDs
are included only when the historical source proves them. Supervisor keeps no transcript
database or copy. Recall remains available while the agent is Off. This capability
requires the separately released PS-1509 host/SDK prerequisite.

This revision requires extension API 0.6.8 for conditional steering, G1 conditional submission admission,
bounded saved-history reads, host-owned instruction snapshots and a supporting native harness.
Candidate source checks do not qualify an older installed host. Publish the
supporting host/SDK and pin a supporting public SDK dependency before releasing
this extension. USER.md and cross-device/shared private knowledge remain gated.
