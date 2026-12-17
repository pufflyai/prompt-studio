# Supervisor

Supervisor keeps approved instructions and project memory as you start new Prompt Studio sessions. Use an installed, authenticated harness and a ready project folder on the assigned device. Supervisor can receive approved Slack messages there even when Cloud sync is unavailable. History cleanup and profile deletion still require a local project. The agent stays on the device where you create it.

Install the extension from the project directory with the path to this package.

```sh
pst extensions add /path/to/extensions/pst-agents
```

Expand **Supervisor** in the project navigation panel. Choose **Set up Supervisor** and select an installed agent and model. Choose **Instructions** to edit the instructions and **Save** in the header to apply changes. **Reset** restores the last saved instructions. The gear in the header opens **Supervisor configuration**. **Channels** lists saved destinations and lets you grant or revoke access individually. Editing Instructions, memory or configuration keeps existing channel access; new Slack threads use the current Instructions and memory. **Memories** and **Routines** each have their own section.

In **Activity**, type in **Leave a reply…** below the last message in a conversation. Each conversation keeps its own draft. Use the paperclip on the left to attach files. Send a message from the bottom composer to start a separate conversation. Choose the **Open in Sessions** icon in the top right of a conversation to open its full session. The feed lists the next three scheduled routines in local time above the composer. Choose **Cancel this run** beside a scheduled time and confirm to skip that occurrence and keep future runs scheduled.

Each new session starts in its own folder under `.pstdio/extension-storage/pstdio.agents/agent-workspaces/`. The extension writes the approved instructions and memory there and generates an AGENTS.md for that run. Agents load it through normal instruction discovery. A local `CLAUDE.md` imports the same file for Claude Code. The task is submitted verbatim, and the extension only writes inside its own folder.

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

Keep project facts in MEMORY.md and manage its individual entry cards in **Supervisor → Memories**. It fits up to 2,200 Unicode code points in NFC-normalized Markdown, including blank lines between entries, with up to 128 entries. An overflowing or stale batch leaves the approved document unchanged. Review the latest saved version before reapplying a stale draft. An entry deleted elsewhere cannot be overwritten by that draft; restoring its content requires explicitly adding a new entry. Typing during a pending save stays in the editor for the next save.

```sh
pst pstdio.agents memory read --agent-id <agent-id>
pst pstdio.agents memory apply --agent-id <agent-id> --expected-revision <revision> \
  --operations '[{"kind":"add","entryId":"tests","content":"Use Bun for focused tests.","provenance":[{"kind":"user-authored"}]}]'
pst pstdio.agents memory history --agent-id <agent-id>
pst pstdio.agents memory rollback --agent-id <agent-id> --expected-revision <revision> --from-revision <older-revision>
```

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

## Review learned memory

Learning starts off and requires a local project because reviews use private session excerpts. Open **Supervisor → Memories**, choose **Learning settings** beside **Review proposals**, and enable **Review completed tasks**. Reviews open a new session using Supervisor’s configured model and ordinary workspace permissions. The session receives excerpts from one completed request and the current project memory. If you change Supervisor’s configuration, enable learning again to authorize the new settings.

A successfully completed task can reserve one review. The daily limit is 1–10 reviews per Supervisor per UTC day (10 by default). Reviews may incur model costs. Supervisor checks for an answer for up to 10 minutes. A reply received after that deadline cannot become a proposal. It uses bounded saved history and accepts only a complete text answer from the exact review request.

Open a pending proposal to read its source message excerpts, reason and complete before/after memory. Choose **Approve** or **Reject** in the expanded row. Choose **All reviews** to see earlier decisions without leaving Memories. Approval publishes only the exact proposed MEMORY.md revision. A stale memory or learning policy leaves published memory unchanged; reject the stale proposal and request a new reflection.

Disabling learning prevents new submissions and discards results from unfinished reviews. An ordinary review session the host already accepted may continue, including one waiting in the queue. Use Sessions to manage that session. Pending proposals expire after 30 days; terminal review files and records are removed after 90 days. Cleanup only selects profiles assigned to the current device. Unapproved memory snapshots cannot be read, restored or listed as approved history and are removed after 30 days. Approved memory and its minimal source provenance follow the normal memory retention policy.

Only the project owner may configure learning or approve or reject memory proposals. Use the verified native owner dashboard for these actions. Ordinary CLI requests cannot perform these writes on the current host. The host must provide verified project-scoped invocation authority (PS-1497); a command source label or a known revision does not grant owner consent.

Read and reflection commands are also available to agents:

```sh
pst pstdio.agents learning policy --agent-id <agent>
pst pstdio.agents learning list --agent-id <agent>
pst pstdio.agents learning show --proposal-id <proposal>
pst pstdio.agents reflect --agent-id <agent> --run-id <completed-run> --key <reflection-key>
```

## Project checks every four hours

New Supervisors check the project every four hours, starting at midnight UTC. By default, Supervisor delegates implementation and repairs to other agents. If nobody is available, it records the blocker and checks again later. It tracks engineering work in your project's ticket manager and assigns available agents through linked sessions where supported. It investigates failed checks with the owner and checks for progress before intervening in supervised work. If no ticket is ready, it looks for one small improvement backed by evidence.

Updates explain what changed for the milestone, what a wait blocks and what comes next. They link to the sessions, tickets, pull requests and checks they name. Supervisor replies in plain English and covers one topic at a time. A decision reply opens with one bold question and follows with brief reasoning. Supervisor can schedule a separate wake for the next topic. Ask for a comprehensive summary when you need one. Activity keeps automation instructions in the underlying session.

Supervisor decides whether to include a separate message for an approved Channels destination. To enable delivery, [configure Supervisor alerts](../pst-channels/README.md#supervisor-alerts). Without approval the reply stays in Activity.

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

Open **Supervisor → Routines → Add routine**. Enter a title and a prompt. New routines run daily at 09:00 in your local time zone. Editing a routine keeps its schedule. Use the CLI to set a different schedule. The prompt is submitted verbatim with the agent’s separately frozen Instructions and approved memory.

Pause stops future scheduled tasks. Supervisor Off prevents new manual, scheduled and channel-triggered work while preserving accepted sessions, configuration and history. The host retains durable occurrence identities and receipt-first recovery across reloads. New routines skip an overlapping occurrence by default; the CLI also supports one coalesced continuation.

```sh
pst pstdio.agents routines create --agent-id <agent> \
  --time 09:00 --timezone Europe/Stockholm --prompt 'Review the changes.'
pst pstdio.agents routines list --agent-id <agent>
pst pstdio.agents routines history --routine-id <routine>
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

This revision requires public extension API 0.6.6, G1 conditional submission admission,
bounded saved-history reads, host-owned instruction snapshots and a supporting native harness.
Candidate source checks do not qualify an older installed host. Publish the
supporting host/SDK and pin a supporting public SDK dependency before releasing
this extension. USER.md and cross-device/shared private knowledge remain gated.

Turning Supervisor Off prevents new learning admission. Already accepted learning reviews remain recoverable and may finish for explicit approval; Off does not cancel them. New reviews check the observed Supervisor and review-record revisions together at admission.
Automatic learning covers tasks started under the current enabled learning policy and ignores sources older than 90 days. Choose **Reflect** on a completed task in Activity to request a review of that task, including one started before opt-in or under a previous review executor. CLI reflection uses an explicit request key.
The minute dispatcher catches up foreground receipts even when completion arrives before receipt persistence. Source, cancellation and pending-review work each use durable keyset positions and at most 50 records per page, so failed newest work cannot starve older work. Budget reservation and queued admission compare the current Agent and policy together. Approval also enforces the 30-day proposal expiry before publication, including after offline periods.
